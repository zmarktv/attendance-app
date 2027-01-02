// MESATI Smart HR — Supabase Edge Function: Central API (`/functions/v1/api`)
// 100% parity with GAS backend/Code.js (all 54 frontend actions + Supabase Storage + parallel queries)

import {
  appendAudit,
  calculateDistanceMeters,
  computeEmployeeLeaveQuota,
  corsHeaders,
  evaluateCheckinMetrics,
  evaluateCheckoutMetrics,
  formatEmpDisplayName,
  formatThaiFullDate,
  getAdminLineUserIds,
  getBangkokParts,
  getBusinessDateInfo,
  getHolidayMaps,
  getSettingMap,
  getSupabaseAdmin,
  hashSecret,
  isActiveStatus,
  jsonResponse,
  resolveRoleTier,
  signAdminToken,
  uploadAttachmentToStorage,
  verifyAdminAuth,
  verifySecret,
  verifySignedAdminToken
} from "../_shared/supabase.ts";
import {
  buildApprovalFlexCard,
  buildCorrectionSmartCard,
  buildEmployeeReceiptCard,
  buildLeaveRequestSmartCard,
  buildWfhSmartCard,
  sendLineMulticast,
  sendLinePush
} from "../_shared/line.ts";
import { handleQrAction } from "./handlers_qr.ts";
import { handleAdminAction } from "./handlers_admin.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const body: Record<string, unknown> = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const params: Record<string, unknown> = {};
    url.searchParams.forEach((v, k) => { params[k] = v; });
    const p = { ...params, ...body };
    const action = String(p.action || "").trim();

    if (action === "ping") {
      return jsonResponse({ status: "ok", ts: Date.now(), version: "supabase-dev-2.0", backend: "supabase" });
    }

    const sb = getSupabaseAdmin();

    // 1. Public & QR / On Location endpoints
    if (action === "getHolidays") {
      const { list } = await getHolidayMaps();
      return jsonResponse({ status: "success", holidays: list });
    }

    const qrRes = await handleQrAction(action, p);
    if (qrRes) return qrRes;

    // 2. Parallelized getUserInfo (~250–400ms warm)
    if (action === "getUserInfo") {
      const uid = String(p.userId || "").trim();
      const [settings, holInfo, empRes] = await Promise.all([
        getSettingMap(),
        getHolidayMaps(),
        uid ? sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle() : Promise.resolve({ data: null })
      ]);

      const geo = settings.geofence_office || { branch: "Office", enabled: false, lat: null, lng: null, radiusMeters: 100 };
      const geofence = { branch: geo.branch || "Office", enabled: Boolean(geo.enabled), lat: geo.lat ?? null, lng: geo.lng ?? null, radius: Number(geo.radiusMeters || 100) };
      const emp = empRes.data;
      if (!uid || !emp) return jsonResponse({ status: "unregistered", geofence });
      if (!isActiveStatus(emp.status)) {
        return jsonResponse({ status: "inactive", message: `บัญชีพนักงาน ${emp.emp_id} ถูกระงับหรือพ้นสภาพการทำงานแล้ว`, geofence });
      }

      const biz = getBusinessDateInfo();
      const hybridDayName = holInfo.hybridMap[biz.businessDateIso] || "";
      const wfhRequireApproval = (settings.security || {}).wfhRequireApproval !== false;

      const [{ data: wfhReq }, { data: todayLog }, { data: monthSummary }, quotaInfo] = await Promise.all([
        sb.from("requests").select("req_id").eq("emp_id", emp.emp_id).eq("request_category", "WFH").eq("start_date", biz.businessDateIso).in("status", ["Approved", "อนุมัติ"]).limit(1),
        sb.from("attendance_logs").select("*").eq("emp_id", emp.emp_id).eq("business_date", biz.businessDateIso).maybeSingle(),
        sb.from("monthly_summary").select("*").eq("emp_id", emp.emp_id).eq("year_month", biz.yearMonth).maybeSingle(),
        computeEmployeeLeaveQuota(emp, parseInt(biz.yearMonth.slice(0, 4), 10), holInfo.dayOffSet, settings.leave_rules || {})
      ]);

      const tier = resolveRoleTier(emp.role);
      const wfhApprovedToday = tier === "SUPER_ADMIN" || tier === "HR" || Boolean(hybridDayName) || Boolean(wfhReq && wfhReq.length > 0);

      return jsonResponse({
        status: "success",
        businessDate: biz.businessDateIso,
        isHybridDay: Boolean(hybridDayName),
        hybridDayName,
        wfhRequireApproval,
        wfhApprovedToday,
        todayAttendance: todayLog ? {
          hasCheckIn: Boolean(todayLog.check_in),
          hasCheckOut: Boolean(todayLog.check_out),
          checkInTime: todayLog.check_in || "",
          checkOutTime: todayLog.check_out || "",
          workType: todayLog.work_type
        } : null,
        emp: {
          empId: emp.emp_id, name: emp.name, nickname: emp.nickname || "",
          displayName: formatEmpDisplayName(emp.name, emp.nickname),
          role: emp.role, department: emp.department, startDate: emp.start_date || "",
          empStatus: emp.status, tenure: quotaInfo.tenure
        },
        leaveBalance: {
          personal: quotaInfo.quota["ลากิจ"], sick: quotaInfo.quota["ลาป่วย"], annual: quotaInfo.quota["ลาพักร้อน"],
          personalBase: quotaInfo.baseQuota["ลากิจ"], sickBase: quotaInfo.baseQuota["ลาป่วย"], annualBase: quotaInfo.baseQuota["ลาพักร้อน"],
          quota: quotaInfo.quota, baseQuota: quotaInfo.baseQuota
        },
        stats: {
          totalDays: Number(monthSummary?.working_days || 0),
          earlyBirdCount: Number(monthSummary?.early_bird_count || 0),
          lateCount: Number(monthSummary?.late_count || 0),
          lateMinutes: Number(monthSummary?.total_late_mins || 0),
          extraEffortCount: Number(monthSummary?.extra_effort_count || 0)
        },
        geofence
      });
    }

    if (action === "getLeaves") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered" });
      const [settings, holInfo, { data: rows }] = await Promise.all([
        getSettingMap(),
        getHolidayMaps(),
        sb.from("requests").select("*").eq("emp_id", emp.emp_id).eq("request_category", "LEAVE").order("created_at", { ascending: false })
      ]);
      const now = getBangkokParts();
      const { tenure, baseQuota, quota } = await computeEmployeeLeaveQuota(emp, now.yyyy, holInfo.dayOffSet, settings.leave_rules || {});
      return jsonResponse({
        status: "success",
        emp: { empId: emp.emp_id, name: emp.name, nickname: emp.nickname, displayName: formatEmpDisplayName(emp.name, emp.nickname), department: emp.department },
        tenure, baseQuota, quota,
        leaveRules: settings.leave_rules || { personalQuota: 7, sickQuota: 30, annualQuota: 6, annualMinAdvanceDays: 21 },
        leaves: (rows || []).map((r) => ({
          leaveId: r.req_id, leaveType: r.req_type, startDate: r.start_date, endDate: r.end_date, status: r.status,
          reason: r.attachment_url ? `${r.reason} [เอกสารแนบ: ${r.attachment_url}]` : r.reason,
          rejectReason: r.reject_reason || "", approvedBy: r.approved_by || ""
        }))
      });
    }

    if (action === "getCorrections") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered" });
      const { data: rows } = await sb.from("requests").select("*").eq("emp_id", emp.emp_id).in("request_category", ["CORRECTION", "WFH"]).order("created_at", { ascending: false });
      return jsonResponse({
        status: "success",
        corrections: (rows || []).map((r) => ({
          reqId: r.req_id, reqType: r.req_type, targetDate: r.start_date, targetTime: r.target_time || "",
          workType: r.work_type || "Office",
          reason: r.attachment_url ? `${r.reason} [เอกสารแนบ: ${r.attachment_url}]` : r.reason,
          rejectReason: r.reject_reason || "", status: r.status, approvedBy: r.approved_by || ""
        }))
      });
    }

    if (action === "getMyAttendanceHistory") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered" });
      const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
      const [{ data: logs }, { data: summary }, { data: monthsRaw }] = await Promise.all([
        sb.from("attendance_logs").select("*").eq("emp_id", emp.emp_id).gte("business_date", `${ym}-01`).lte("business_date", `${ym}-31`).order("business_date", { ascending: false }),
        sb.from("monthly_summary").select("*").eq("emp_id", emp.emp_id).eq("year_month", ym).maybeSingle(),
        sb.from("monthly_summary").select("year_month").eq("emp_id", emp.emp_id).order("year_month", { ascending: false }).limit(36)
      ]);
      const availableMonths = Array.from(new Set([ym, ...(monthsRaw || []).map((m) => String(m.year_month))])).sort().reverse();
      return jsonResponse({
        status: "success", yearMonth: ym, availableMonths,
        stats: {
          totalDays: Number(summary?.working_days || 0), earlyBirdCount: Number(summary?.early_bird_count || 0),
          lateCount: Number(summary?.late_count || 0), lateMinutes: Number(summary?.total_late_mins || 0),
          extraEffortCount: Number(summary?.extra_effort_count || 0), missingCheckoutCount: Number(summary?.missing_out_count || 0)
        },
        logs: logs || []
      });
    }

    // 3. Employee Self-Service LINE Message actions
    if (action === "sendLeaveBalanceMessage" || action === "sendMyAttendanceMessage" || action === "sendRichMenuCard") {
      const uid = String(p.userId || "").trim();
      if (!uid) return jsonResponse({ status: "error", message: "missing userId" });
      if (action === "sendRichMenuCard") {
        const key = String(p.card || p.menu || "").toLowerCase();
        const card = key === "wfh" ? buildWfhSmartCard() : key === "leave" ? buildLeaveRequestSmartCard() : buildCorrectionSmartCard();
        await sendLinePush(uid, [card]);
        return jsonResponse({ status: "success" });
      }
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "error", message: "unregistered" });
      if (action === "sendLeaveBalanceMessage") {
        const [settings, holInfo] = await Promise.all([getSettingMap(), getHolidayMaps()]);
        const now = getBangkokParts();
        const { quota, baseQuota } = await computeEmployeeLeaveQuota(emp, now.yyyy, holInfo.dayOffSet, settings.leave_rules || {});
        await sendLinePush(uid, [{
          type: "text",
          text: `📊 วันลาคงเหลือปี ${now.yyyy + 543} (${formatEmpDisplayName(emp.name, emp.nickname)})\n• ลากิจ: ${quota["ลากิจ"]} / ${baseQuota["ลากิจ"]} วัน\n• ลาป่วย: ${quota["ลาป่วย"]} / ${baseQuota["ลาป่วย"]} วัน\n• ลาพักร้อน: ${quota["ลาพักร้อน"]} / ${baseQuota["ลาพักร้อน"]} วัน`
        }]);
      } else {
        const ym = getBangkokParts().yearMonth;
        const { data: s } = await sb.from("monthly_summary").select("*").eq("emp_id", emp.emp_id).eq("year_month", ym).maybeSingle();
        await sendLinePush(uid, [{
          type: "text",
          text: `📅 สถิติการทำงานเดือน ${ym} (${formatEmpDisplayName(emp.name, emp.nickname)})\n• วันทำงาน: ${s?.working_days || 0} วัน\n• Early Bird: ${s?.early_bird_count || 0} ครั้ง\n• มาสาย: ${s?.late_count || 0} ครั้ง (${s?.total_late_mins || 0} นาที)\n• Extra Effort: ${s?.extra_effort_count || 0} ครั้ง`
        }]);
      }
      return jsonResponse({ status: "success" });
    }

    // 4. Employee POSTs: bind, checkin, submitLeave, submitCorrection, cancelRequest, verifyPin, changeEmployeePin
    if (action === "bind") {
      const uid = String(p.userId || "").trim();
      const empId = String(p.empId || "").trim().toUpperCase();
      const pin = String(p.pin || "").trim();
      const newPin = String(p.newPin || "").trim();
      if (!uid || !empId || !pin) return jsonResponse({ status: "error", message: "กรุณากรอกรหัสพนักงานและรหัส PIN ให้ครบถ้วน" });
      if (newPin && !/^\d{4,6}$/.test(newPin)) return jsonResponse({ status: "error", message: "รหัส PIN ใหม่ต้องเป็นตัวเลข 4–6 หลักเท่านั้น" });

      const { data: emp } = await sb.from("employees").select("*").eq("emp_id", empId).maybeSingle();
      if (!emp) return jsonResponse({ status: "error", message: "ไม่พบรหัสพนักงานหรือรหัส PIN ไม่ถูกต้อง" });
      if (emp.line_user_id && emp.line_user_id !== uid) return jsonResponse({ status: "error", message: "รหัสพนักงานนี้ถูกผูกกับบัญชี LINE อื่นไปแล้ว" });
      const check = await verifySecret(pin, emp.pin || "1234");
      if (!check.valid) return jsonResponse({ status: "error", message: "ไม่พบรหัสพนักงานหรือรหัส PIN ไม่ถูกต้อง" });

      const nextPin = newPin ? await hashSecret(newPin) : check.needsUpgrade ? await hashSecret(pin) : emp.pin;
      await sb.from("employees").update({ line_user_id: uid, pin: nextPin, status: "Active", updated_at: new Date().toISOString() }).eq("emp_id", empId);
      await appendAudit({ displayName: emp.name, role: "Employee" }, "BIND_LINE", empId, null, { bound: true, customPinSet: Boolean(newPin) });
      return jsonResponse({
        status: "success", customPinSet: Boolean(newPin),
        message: newPin ? "ผูกบัญชีพนักงานและตั้งรหัส PIN ส่วนตัวใหม่เรียบร้อยแล้ว" : "ผูกบัญชีพนักงานสำเร็จ"
      });
    }

    if (action === "checkin") {
      const uid = String(p.userId || "").trim();
      const type = String(p.type || "เข้างาน").trim() === "ออกงาน" ? "ออกงาน" : "เข้างาน";
      let workType = String(p.workType || "Office").trim();
      let branch = String(p.branch || "Office").trim();
      const token = String(p.token || "").trim();
      const lat = Number(p.lat);
      const lng = Number(p.lng);

      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp || !isActiveStatus(emp.status)) return jsonResponse({ status: "error", message: "ไม่พบข้อมูลพนักงานหรือบัญชีถูกระงับ" });

      let projStart = "";
      if (token) {
        const { data: tk } = await sb.from("qr_tokens").select("*").eq("token", token).maybeSingle();
        if (!tk || new Date(tk.expire_at).getTime() < Date.now()) {
          return jsonResponse({ status: "error", message: "รหัส QR Code หมดอายุแล้ว กรุณาสแกนใหม่อีกครั้ง" });
        }
        if (tk.work_type === "On Location") {
          workType = "On Location";
          if (tk.project_name) branch = tk.project_name;
          if (tk.project_start_time) projStart = tk.project_start_time;
          if (tk.gps && !isNaN(lat) && !isNaN(lng)) {
            const [llat, llng] = String(tk.gps).split(",").map(Number);
            if (!isNaN(llat) && !isNaN(llng)) {
              const dist = calculateDistanceMeters(lat, lng, llat, llng);
              if (dist > 100) return jsonResponse({ status: "error", message: `อยู่นอกรัศมีกองถ่าย (${dist} ม. / กำหนดไม่เกิน 100 ม.)` });
            }
          }
        }
      }

      const biz = getBusinessDateInfo();
      const [settings, holInfo] = await Promise.all([getSettingMap(), getHolidayMaps()]);
      if (workType === "Office" && !isNaN(lat) && !isNaN(lng)) {
        const geo = settings.geofence_office || {};
        if (geo.enabled && geo.lat && geo.lng) {
          const dist = calculateDistanceMeters(lat, lng, Number(geo.lat), Number(geo.lng));
          const rad = Number(geo.radiusMeters || 100);
          if (dist > rad) return jsonResponse({ status: "error", message: `ไม่อนุญาตให้${type}นอกพื้นที่! คุณอยู่ห่างจากจุดเช็กอิน ${dist} เมตร (กำหนดไม่เกิน ${rad} เมตร)` });
        }
      }
      if (workType === "WFH" && type === "เข้างาน") {
        const isHybridToday = Boolean(holInfo.hybridMap[biz.businessDateIso]);
        const reqApproval = (settings.security || {}).wfhRequireApproval !== false;
        const tier = resolveRoleTier(emp.role);
        if (reqApproval && !isHybridToday && tier !== "SUPER_ADMIN" && tier !== "HR") {
          const { data: wfhOk } = await sb.from("requests").select("req_id").eq("emp_id", emp.emp_id).eq("request_category", "WFH").eq("start_date", biz.businessDateIso).in("status", ["Approved", "อนุมัติ"]).limit(1);
          if (!wfhOk || wfhOk.length === 0) return jsonResponse({ status: "error", code: "WFH_NOT_APPROVED", message: "คุณยังไม่มีคำขอ WFH ที่ได้รับอนุมัติสำหรับวันนี้" });
        }
      }

      const { data: existing } = await sb.from("attendance_logs").select("*").eq("business_date", biz.businessDateIso).eq("emp_id", emp.emp_id).maybeSingle();
      const gpsNote = !isNaN(lat) && !isNaN(lng) ? `${lat.toFixed(6)},${lng.toFixed(6)}` : "";
      if (type === "เข้างาน") {
        if (existing?.check_in) return jsonResponse({ status: "error", message: `วันนี้คุณเช็กอินไปแล้วเวลา ${existing.check_in}` });
        const m = evaluateCheckinMetrics(biz.timeStr, projStart || "10:00");
        await sb.from("attendance_logs").upsert({
          business_date: biz.businessDateIso, emp_id: emp.emp_id, name: emp.name, work_type: workType,
          project_name: branch, check_in: biz.timeStr, status: m.status, late_minutes: m.lateMinutes,
          is_early_bird: m.isEarlyBird, location_note: gpsNote, updated_at: new Date().toISOString()
        }, { onConflict: "business_date,emp_id" });
        return jsonResponse({ status: "success", type, time: biz.timeStr, checkinStatus: m.status, lateMinutes: m.lateMinutes, message: `เช็กอินสำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น.` });
      } else {
        if (existing?.check_out) return jsonResponse({ status: "error", message: `วันนี้คุณเช็กเอาต์ไปแล้วเวลา ${existing.check_out}` });
        const out = evaluateCheckoutMetrics(biz.timeStr);
        await sb.from("attendance_logs").upsert({
          business_date: biz.businessDateIso, emp_id: emp.emp_id, name: emp.name,
          work_type: existing?.work_type || workType, project_name: existing?.project_name || branch,
          check_in: existing?.check_in || null, check_out: biz.timeStr,
          status: existing?.status || (existing?.check_in ? out.checkoutStatus : "Missing Check-in"),
          late_minutes: existing?.late_minutes || 0, is_early_bird: existing?.is_early_bird || false,
          is_extra_effort: out.isExtraEffort, location_note: [existing?.location_note, gpsNote].filter(Boolean).join(" | "),
          updated_at: new Date().toISOString()
        }, { onConflict: "business_date,emp_id" });
        return jsonResponse({ status: "success", type, time: biz.timeStr, checkoutStatus: out.checkoutStatus, isExtraEffort: out.isExtraEffort, message: `เช็กเอาต์สำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น.` });
      }
    }

    if (action === "submitLeave" || action === "submitCorrection") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp || !isActiveStatus(emp.status)) return jsonResponse({ status: "error", message: "กรุณาลงทะเบียนพนักงานก่อนส่งคำร้อง" });

      const isLeave = action === "submitLeave";
      const reqType = String(isLeave ? p.leaveType : p.reqType || "").trim();
      const category = isLeave ? "LEAVE" : reqType.includes("WFH") ? "WFH" : "CORRECTION";
      const prefix = isLeave ? "LV" : "CR";
      const reqId = `${prefix}-${emp.emp_id}-${Date.now().toString().slice(-6)}`;
      const startDate = String(isLeave ? p.startDate : p.targetDate || "").trim();
      const endDate = String(isLeave ? p.endDate : startDate).trim();
      const reason = String(p.reason || "").trim();

      let attachmentUrl = "";
      if (p.attachment && typeof p.attachment === "object" && (p.attachment as { base64?: string }).base64) {
        try {
          const uploaded = await uploadAttachmentToStorage(emp.emp_id, prefix, p.attachment as { fileName?: string; mimeType?: string; base64?: string });
          if (uploaded) attachmentUrl = uploaded.url;
        } catch (attErr) {
          return jsonResponse({ status: "error", message: attErr instanceof Error ? attErr.message : "อัปโหลดไฟล์แนบไม่สำเร็จ" });
        }
      }

      await sb.from("requests").insert({
        req_id: reqId, request_category: category, emp_id: emp.emp_id, line_user_id: uid, emp_name: emp.name,
        req_type: reqType, start_date: startDate, end_date: endDate,
        target_time: isLeave ? null : String(p.targetTime || ""),
        work_type: isLeave ? null : String(p.workType || "Office"),
        days: isLeave ? Number(p.days || 1) : null,
        is_half_day: isLeave && reason.includes("ครึ่งวัน"),
        reason, attachment_url: attachmentUrl, status: "Pending"
      });

      const empDisp = formatEmpDisplayName(emp.name, emp.nickname);
      const adminCard = buildApprovalFlexCard({
        title: isLeave ? "New Leave Request" : category === "WFH" ? "New WFH Request" : "Attendance Correction",
        status: "Pending",
        rows: [
          { label: "เลขที่คำขอ", value: `#${reqId}` },
          { label: "พนักงาน", value: `${empDisp} [${emp.emp_id}]` },
          { label: "แผนก", value: emp.department || "Production" },
          { label: "ประเภท", value: reqType },
          { label: "วันที่", value: formatThaiFullDate(startDate, endDate) },
          ...(isLeave ? [{ label: "จำนวน", value: `${Number(p.days || 1)} วัน` }] : [{ label: "เวลา", value: `${String(p.targetTime || "-")} น.` }]),
          { label: "เหตุผล", value: reason || "-" },
          ...(attachmentUrl ? [{ label: "เอกสารแนบ", value: "📎 มีไฟล์แนบ (เปิดดูในหน้า Admin)" }] : [])
        ],
        approveData: isLeave ? `action=admin_approve_leave&leaveId=${encodeURIComponent(reqId)}` : `action=admin_approve_corr&reqId=${encodeURIComponent(reqId)}`,
        rejectData: isLeave ? `action=admin_reject_leave&leaveId=${encodeURIComponent(reqId)}` : `action=admin_reject_corr&reqId=${encodeURIComponent(reqId)}`
      });

      const adminIds = await getAdminLineUserIds();
      const notifiedAdmins = await sendLineMulticast(adminIds, [adminCard]);

      const receiptCard = buildEmployeeReceiptCard({
        title: isLeave ? "ส่งคำขอลาเรียบร้อยแล้ว" : "ส่งคำร้องเรียบร้อยแล้ว",
        reqId, reqType, dateText: formatThaiFullDate(startDate, endDate),
        reason: reason + (attachmentUrl ? " (📎 มีไฟล์แนบ)" : ""),
        liffPage: isLeave ? "leave" : category === "WFH" ? "wfh" : "correction"
      });

      return jsonResponse({
        status: "success", leaveId: isLeave ? reqId : undefined, reqId, attachmentUrl, notifiedAdmins,
        flexMessage: adminCard, employeeFlexMessage: receiptCard,
        message: `ส่งคำร้อง ${reqType} (#${reqId}) เรียบร้อยแล้ว`
      });
    }

    if (action === "cancelRequest") {
      const uid = String(p.userId || "").trim();
      const reqId = String(p.reqId || p.leaveId || "").trim();
      const { data: emp } = await sb.from("employees").select("emp_id").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "error", message: "ไม่พบข้อมูลพนักงาน" });
      const { data: reqRow } = await sb.from("requests").select("*").eq("req_id", reqId).maybeSingle();
      if (!reqRow || reqRow.emp_id !== emp.emp_id) return jsonResponse({ status: "error", message: "ไม่พบคำร้องของคุณ" });
      if (reqRow.status !== "Pending" && reqRow.status !== "รออนุมัติ") {
        return jsonResponse({ status: "error", message: "ไม่สามารถยกเลิกได้ เนื่องจากคำร้องถูกดำเนินการแล้ว" });
      }
      await sb.from("requests").update({ status: "Cancelled", approved_by: "Cancelled by Employee", updated_at: new Date().toISOString() }).eq("req_id", reqId);
      return jsonResponse({ status: "success", message: `ยกเลิกคำร้อง #${reqId} เรียบร้อยแล้ว` });
    }

    if (action === "verifyPin") {
      const uid = String(p.userId || "").trim();
      const pin = String(p.pin || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp || !isActiveStatus(emp.status)) return jsonResponse({ status: "error", message: "ไม่พบข้อมูลพนักงาน" });
      const check = await verifySecret(pin, emp.pin || "1234");
      if (!check.valid) return jsonResponse({ status: "error", message: "รหัส PIN ไม่ถูกต้อง กรุณาลองอีกครั้ง" });
      if (check.needsUpgrade) await sb.from("employees").update({ pin: await hashSecret(pin) }).eq("emp_id", emp.emp_id);
      const { data: slips } = await sb.from("payroll_monthly").select("*").eq("emp_id", emp.emp_id).eq("status", "Published").order("year_month", { ascending: false });
      return jsonResponse({
        status: "success",
        emp: { empId: emp.emp_id, name: emp.name, nickname: emp.nickname, displayName: formatEmpDisplayName(emp.name, emp.nickname), department: emp.department, role: emp.role },
        slips: slips || []
      });
    }

    if (action === "changeEmployeePin") {
      const uid = String(p.userId || "").trim();
      const curPin = String(p.currentPin || "").trim();
      const newPin = String(p.newPin || "").trim();
      if (!/^\d{4,6}$/.test(newPin)) return jsonResponse({ status: "error", message: "รหัส PIN ใหม่ต้องเป็นตัวเลข 4–6 หลัก" });
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "error", message: "ไม่พบข้อมูลพนักงาน" });
      const check = await verifySecret(curPin, emp.pin || "1234");
      if (!check.valid) return jsonResponse({ status: "error", message: "รหัส PIN ปัจจุบันไม่ถูกต้อง" });
      await sb.from("employees").update({ pin: await hashSecret(newPin), updated_at: new Date().toISOString() }).eq("emp_id", emp.emp_id);
      return jsonResponse({ status: "success", message: "เปลี่ยนรหัส PIN เรียบร้อยแล้ว" });
    }

    // 5. Executive Login / Logout
    if (action === "adminLogin") {
      const username = String(p.username || "").trim();
      const password = String(p.password || "").trim();
      const { data: admin } = await sb.from("admin_users").select("*").ilike("username", username).maybeSingle();
      if (!admin || admin.status !== "Active") return jsonResponse({ success: false, status: "error", message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
      const check = await verifySecret(password, admin.password_hash);
      if (!check.valid) return jsonResponse({ success: false, status: "error", message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
      if (check.needsUpgrade) await sb.from("admin_users").update({ password_hash: await hashSecret(password) }).eq("id", admin.id);
      const roleTier = resolveRoleTier(admin.role);
      const user = { username: admin.username, displayName: admin.display_name, role: admin.role, roleTier, isExecutive: true };
      const token = await signAdminToken(user);
      return jsonResponse({ success: true, status: "success", token, user });
    }

    if (action === "verifyAdminToken") {
      const exec = await verifySignedAdminToken(String(p.adminToken || ""));
      return jsonResponse(exec ? { valid: true, user: exec } : { valid: false });
    }

    if (action === "adminLogout") {
      return jsonResponse({ status: "success", message: "ออกจากระบบเรียบร้อยแล้ว" });
    }

    // 6. Employee self-requested leave cancellation (CancelRequested)
    if (action === "updateLeaveStatus" && String(p.status || "") === "CancelRequested" && p.userId && !p.adminToken) {
      const uid = String(p.userId).trim();
      const leaveId = String(p.leaveId || "").trim();
      const { data: emp } = await sb.from("employees").select("emp_id, name").eq("line_user_id", uid).maybeSingle();
      const { data: lv } = await sb.from("requests").select("*").eq("req_id", leaveId).maybeSingle();
      if (!emp || !lv || lv.emp_id !== emp.emp_id) return jsonResponse({ status: "error", message: "ไม่มีสิทธิ์ขอยกเลิกใบลานี้" }, 403);
      await sb.from("requests").update({ status: "CancelRequested", updated_at: new Date().toISOString() }).eq("req_id", leaveId);
      const adminIds = await getAdminLineUserIds();
      const card = buildApprovalFlexCard({
        title: "Leave Cancel Request", status: "CancelRequested",
        rows: [
          { label: "เลขที่คำขอ", value: `#${leaveId}` },
          { label: "พนักงาน", value: `${lv.emp_name} [${lv.emp_id}]` },
          { label: "ประเภท", value: `ขอยกเลิก ${lv.req_type}` },
          { label: "วันที่ลา", value: formatThaiFullDate(lv.start_date, lv.end_date) }
        ],
        approveData: `action=admin_cancel_leave&leaveId=${encodeURIComponent(leaveId)}`,
        rejectData: `action=admin_deny_cancel_leave&leaveId=${encodeURIComponent(leaveId)}`
      });
      await sendLineMulticast(adminIds, [card]);
      return jsonResponse({ status: "success", message: `ส่งคำขอยกเลิกใบลา #${leaveId} ให้หัวหน้าอนุมัติเรียบร้อยแล้ว` });
    }

    // 7. Admin Protected Endpoints
    const auth = await verifyAdminAuth(p);
    if (!auth.authorized) {
      return jsonResponse({ authorized: false, success: false, status: "error", code: "UNAUTHORIZED", authError: true, message: "ไม่มีสิทธิ์เข้าถึง กรุณาเข้าสู่ระบบผู้บริหารหรือบัญชีผู้ดูแลระบบ" }, 401);
    }

    const adminRes = await handleAdminAction(action, p, auth);
    if (adminRes) return adminRes;

    return jsonResponse({ status: "error", message: `ไม่รองรับ action: ${action}` }, 400);
  } catch (err) {
    console.error("Edge Function api error:", err);
    return jsonResponse({ status: "error", message: err instanceof Error ? err.message : "Internal Server Error" }, 500);
  }
});
