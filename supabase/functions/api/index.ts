// MESATI Smart HR — Supabase Edge Function: Central API (`/functions/v1/api`)
// Drop-in compatible with the existing frontend (`?action=...` GET & `{ action }` POST).

import {
  calcNetPay,
  calcThaiSso2026,
  calculateDistanceMeters,
  calculateTenure,
  corsHeaders,
  countWorkingDays,
  evaluateCheckinMetrics,
  evaluateCheckoutMetrics,
  formatEmpDisplayName,
  formatThaiFullDate,
  getAnnualQuotaByTenure,
  getBangkokParts,
  getBusinessDateInfo,
  getSupabaseAdmin,
  hashSecret,
  isActiveStatus,
  isHybridHolidayType,
  jsonResponse,
  resolveRoleTier,
  signAdminToken,
  verifySecret,
  verifySignedAdminToken
} from "../_shared/supabase.ts";
import { buildEmployeeReceiptCard, sendLineMulticast, sendLinePush } from "../_shared/line.ts";

async function getSettingMap() {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("settings").select("key, value");
  const map: Record<string, Record<string, unknown>> = {};
  for (const row of data || []) map[row.key] = (row.value || {}) as Record<string, unknown>;
  return map;
}

async function getHolidayMaps() {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("holidays").select("holiday_id, holiday_date, name, type").order("holiday_date");
  const dayOffMap: Record<string, string> = {};
  const hybridMap: Record<string, string> = {};
  const list = (data || []).map((h) => {
    const rec = { holidayId: h.holiday_id, date: h.holiday_date, name: h.name, type: h.type };
    if (isHybridHolidayType(h.type)) hybridMap[h.holiday_date] = h.name || "Hybrid (WFH)";
    else dayOffMap[h.holiday_date] = h.name;
    return rec;
  });
  return { list, dayOffMap, hybridMap, dayOffSet: new Set(Object.keys(dayOffMap)) };
}

async function verifyAdminAuth(params: Record<string, unknown>) {
  const adminToken = String(params.adminToken || "").trim();
  if (adminToken) {
    const exec = await verifySignedAdminToken(adminToken);
    if (exec) {
      return {
        authorized: true,
        displayName: String(exec.displayName || exec.username || "Executive"),
        role: String(exec.role || "Super Admin"),
        roleTier: resolveRoleTier(String(exec.role || "Super Admin"))
      };
    }
  }
  const uid = String(params.userId || params.lineUserId || "").trim();
  if (uid) {
    const sb = getSupabaseAdmin();
    const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
    if (emp && isActiveStatus(emp.status)) {
      const tier = resolveRoleTier(emp.role);
      if (tier === "SUPER_ADMIN" || tier === "HR") {
        return {
          authorized: true,
          displayName: formatEmpDisplayName(emp.name, emp.nickname),
          role: emp.role,
          roleTier: tier
        };
      }
    }
  }
  return { authorized: false, displayName: "", role: "", roleTier: "EMPLOYEE" as const };
}

async function appendAudit(auth: { displayName: string; role: string }, action: string, target: string, beforeVal: unknown, afterVal: unknown, reason = "") {
  try {
    const sb = getSupabaseAdmin();
    await sb.from("audit_logs").insert({
      actor: auth.displayName || "System",
      actor_role: auth.role || "",
      action,
      target,
      before_val: beforeVal ?? null,
      after_val: afterVal ?? null,
      reason
    });
  } catch { /* non-blocking */ }
}

async function computeEmployeeLeaveQuota(emp: Record<string, unknown>, year: number, dayOffSet: Set<string>, leaveRules: Record<string, unknown>) {
  const sb = getSupabaseAdmin();
  const empId = String(emp.emp_id || "");
  const tenure = calculateTenure((emp.start_date as string) || null);
  const annualBase = getAnnualQuotaByTenure(tenure.months);

  const { data: adjRow } = await sb
    .from("leave_balance_adjustments")
    .select("personal_delta, sick_delta, annual_delta")
    .eq("year", year)
    .eq("emp_id", empId)
    .maybeSingle();

  const baseQuota: Record<string, number> = {
    "ลากิจ": Math.max(0, Number(leaveRules.personalQuota ?? 7) + Number(adjRow?.personal_delta || 0)),
    "ลาป่วย": Math.max(0, Number(leaveRules.sickQuota ?? 30) + Number(adjRow?.sick_delta || 0)),
    "ลาพักร้อน": Math.max(0, annualBase + Number(adjRow?.annual_delta || 0))
  };
  const quota: Record<string, number> = { ...baseQuota };

  const { data: leaves } = await sb
    .from("requests")
    .select("req_type, start_date, end_date, is_half_day, status")
    .eq("emp_id", empId)
    .eq("request_category", "LEAVE")
    .in("status", ["Approved", "อนุมัติ"]);

  const yrStart = `${year}-01-01`;
  const yrEnd = `${year}-12-31`;
  for (const l of leaves || []) {
    const s = String(l.start_date || "");
    const e = String(l.end_date || s);
    if (!s || e < yrStart || s > yrEnd) continue;
    const cs = s < yrStart ? yrStart : s;
    const ce = e > yrEnd ? yrEnd : e;
    const wd = countWorkingDays(cs, ce, dayOffSet);
    const used = l.is_half_day ? (wd > 0 ? 0.5 : 0) : wd;
    if (quota[l.req_type] !== undefined) {
      quota[l.req_type] = Math.max(0, quota[l.req_type] - used);
    }
  }
  return { tenure, baseQuota, quota };
}

// ============================================================================
// Main Request Handler
// ============================================================================
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const isPost = req.method === "POST";
    const body: Record<string, unknown> = isPost ? await req.json().catch(() => ({})) : {};
    const params: Record<string, unknown> = {};
    url.searchParams.forEach((v, k) => { params[k] = v; });
    const p = { ...params, ...body };
    const action = String(p.action || "").trim();

    if (action === "ping") {
      return jsonResponse({ status: "ok", ts: Date.now(), version: "supabase-dev-1.0", backend: "supabase" });
    }

    const sb = getSupabaseAdmin();

    // ---- Public / Employee GETs ----
    if (action === "getHolidays") {
      const { list } = await getHolidayMaps();
      return jsonResponse({ status: "success", holidays: list });
    }

    if (action === "getUserInfo") {
      const uid = String(p.userId || "").trim();
      const settings = await getSettingMap();
      const geofence = settings.geofence_office || { enabled: false, lat: null, lng: null, radiusMeters: 100 };
      if (!uid) return jsonResponse({ status: "unregistered", geofence });

      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered", geofence });
      if (!isActiveStatus(emp.status)) {
        return jsonResponse({ status: "inactive", message: `บัญชีพนักงาน ${emp.emp_id} ถูกระงับหรือพ้นสภาพการทำงานแล้ว`, geofence });
      }

      const biz = getBusinessDateInfo();
      const { hybridMap, dayOffSet } = await getHolidayMaps();
      const hybridDayName = hybridMap[biz.businessDateIso] || "";
      const secCfg = settings.security || {};
      const wfhRequireApproval = secCfg.wfhRequireApproval !== false;

      const { data: wfhReq } = await sb
        .from("requests")
        .select("req_id")
        .eq("emp_id", emp.emp_id)
        .eq("request_category", "WFH")
        .eq("start_date", biz.businessDateIso)
        .in("status", ["Approved", "อนุมัติ"])
        .limit(1);

      const tier = resolveRoleTier(emp.role);
      const wfhApprovedToday = tier === "SUPER_ADMIN" || tier === "HR" || Boolean(hybridDayName) || (wfhReq && wfhReq.length > 0);

      const { data: todayLog } = await sb
        .from("attendance_logs")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .eq("business_date", biz.businessDateIso)
        .maybeSingle();

      const { data: monthSummary } = await sb
        .from("monthly_summary")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .eq("year_month", biz.yearMonth)
        .maybeSingle();

      const { tenure, baseQuota, quota } = await computeEmployeeLeaveQuota(
        emp,
        parseInt(biz.yearMonth.slice(0, 4), 10),
        dayOffSet,
        settings.leave_rules || {}
      );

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
          empId: emp.emp_id,
          name: emp.name,
          nickname: emp.nickname || "",
          displayName: formatEmpDisplayName(emp.name, emp.nickname),
          role: emp.role,
          department: emp.department,
          startDate: emp.start_date || "",
          empStatus: emp.status,
          tenure
        },
        leaveBalance: {
          personal: quota["ลากิจ"],
          sick: quota["ลาป่วย"],
          annual: quota["ลาพักร้อน"],
          personalBase: baseQuota["ลากิจ"],
          sickBase: baseQuota["ลาป่วย"],
          annualBase: baseQuota["ลาพักร้อน"],
          quota,
          baseQuota
        },
        stats: {
          totalDays: Number(monthSummary?.working_days || 0),
          earlyBirdCount: Number(monthSummary?.early_bird_count || 0),
          lateCount: Number(monthSummary?.late_count || 0),
          lateMinutes: Number(monthSummary?.total_late_mins || 0),
          extraEffortCount: Number(monthSummary?.extra_effort_count || 0)
        },
        geofence: {
          branch: geofence.branch || "Office",
          enabled: Boolean(geofence.enabled),
          lat: geofence.lat ?? null,
          lng: geofence.lng ?? null,
          radius: Number(geofence.radiusMeters || 100)
        }
      });
    }

    if (action === "getLeaves") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered" });
      const settings = await getSettingMap();
      const { dayOffSet } = await getHolidayMaps();
      const now = getBangkokParts();
      const { tenure, baseQuota, quota } = await computeEmployeeLeaveQuota(emp, now.yyyy, dayOffSet, settings.leave_rules || {});
      const { data: rows } = await sb
        .from("requests")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .eq("request_category", "LEAVE")
        .order("created_at", { ascending: false });

      return jsonResponse({
        status: "success",
        emp: { empId: emp.emp_id, name: emp.name, nickname: emp.nickname, displayName: formatEmpDisplayName(emp.name, emp.nickname), department: emp.department },
        tenure,
        baseQuota,
        quota,
        leaves: (rows || []).map((r) => ({
          leaveId: r.req_id,
          leaveType: r.req_type,
          startDate: r.start_date,
          endDate: r.end_date,
          status: r.status,
          reason: r.attachment_url ? `${r.reason} [เอกสารแนบ: ${r.attachment_url}]` : r.reason,
          rejectReason: r.reject_reason || "",
          approvedBy: r.approved_by || ""
        }))
      });
    }

    if (action === "getCorrections") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered" });
      const { data: rows } = await sb
        .from("requests")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .in("request_category", ["CORRECTION", "WFH"])
        .order("created_at", { ascending: false });

      return jsonResponse({
        status: "success",
        corrections: (rows || []).map((r) => ({
          reqId: r.req_id,
          reqType: r.req_type,
          targetDate: r.start_date,
          targetTime: r.target_time || "",
          workType: r.work_type || "Office",
          reason: r.attachment_url ? `${r.reason} [เอกสารแนบ: ${r.attachment_url}]` : r.reason,
          rejectReason: r.reject_reason || "",
          status: r.status,
          approvedBy: r.approved_by || ""
        }))
      });
    }

    if (action === "getMyAttendanceHistory") {
      const uid = String(p.userId || "").trim();
      const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
      if (!emp) return jsonResponse({ status: "unregistered" });
      const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
      const { data: logs } = await sb
        .from("attendance_logs")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .gte("business_date", `${ym}-01`)
        .lte("business_date", `${ym}-31`)
        .order("business_date", { ascending: false });
      const { data: summary } = await sb
        .from("monthly_summary")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .eq("year_month", ym)
        .maybeSingle();

      return jsonResponse({
        status: "success",
        yearMonth: ym,
        stats: {
          totalDays: Number(summary?.working_days || 0),
          earlyBirdCount: Number(summary?.early_bird_count || 0),
          lateCount: Number(summary?.late_count || 0),
          lateMinutes: Number(summary?.total_late_mins || 0),
          extraEffortCount: Number(summary?.extra_effort_count || 0),
          missingCheckoutCount: Number(summary?.missing_out_count || 0)
        },
        logs: logs || []
      });
    }

    if (action === "getDynamicQR") {
      const branch = String(p.branch || "Office").trim();
      const token = `QR-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
      const expireAt = new Date(Date.now() + 30 * 1000).toISOString();
      await sb.from("qr_tokens").insert({ token, expire_at: expireAt, branch, work_type: "Office" });
      return jsonResponse({ status: "success", token, branch, expiresIn: 30 });
    }

    // ---- Employee POSTs ----
    if (action === "bind") {
      const uid = String(p.userId || "").trim();
      const empId = String(p.empId || "").trim().toUpperCase();
      const pin = String(p.pin || "").trim();
      const newPin = String(p.newPin || "").trim();
      if (!uid || !empId || !pin) return jsonResponse({ status: "error", message: "กรุณากรอกรหัสพนักงานและรหัส PIN ให้ครบถ้วน" });
      if (newPin && !/^\d{4,6}$/.test(newPin)) return jsonResponse({ status: "error", message: "รหัส PIN ใหม่ต้องเป็นตัวเลข 4–6 หลักเท่านั้น" });

      const { data: emp } = await sb.from("employees").select("*").eq("emp_id", empId).maybeSingle();
      if (!emp) return jsonResponse({ status: "error", message: "ไม่พบรหัสพนักงานหรือรหัส PIN ไม่ถูกต้อง" });
      if (emp.line_user_id && emp.line_user_id !== uid) {
        return jsonResponse({ status: "error", message: "รหัสพนักงานนี้ถูกผูกกับบัญชี LINE อื่นไปแล้ว" });
      }
      const check = await verifySecret(pin, emp.pin || "1234");
      if (!check.valid) return jsonResponse({ status: "error", message: "ไม่พบรหัสพนักงานหรือรหัส PIN ไม่ถูกต้อง" });

      const nextPin = newPin ? await hashSecret(newPin) : check.needsUpgrade ? await hashSecret(pin) : emp.pin;
      await sb.from("employees").update({ line_user_id: uid, pin: nextPin, status: "Active", updated_at: new Date().toISOString() }).eq("emp_id", empId);
      await appendAudit({ displayName: emp.name, role: "Employee" }, "BIND_LINE", empId, null, { bound: true, customPinSet: Boolean(newPin) });
      return jsonResponse({
        status: "success",
        customPinSet: Boolean(newPin),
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
              if (dist > 100) {
                return jsonResponse({ status: "error", message: `อยู่นอกรัศมีกองถ่าย (${dist} ม. / กำหนดไม่เกิน 100 ม.)` });
              }
            }
          }
        }
      }

      const biz = getBusinessDateInfo();
      const settings = await getSettingMap();
      if (workType === "WFH" && type === "เข้างาน") {
        const { hybridMap } = await getHolidayMaps();
        const isHybridToday = Boolean(hybridMap[biz.businessDateIso]);
        const reqApproval = (settings.security || {}).wfhRequireApproval !== false;
        const tier = resolveRoleTier(emp.role);
        if (reqApproval && !isHybridToday && tier !== "SUPER_ADMIN" && tier !== "HR") {
          const { data: wfhOk } = await sb
            .from("requests")
            .select("req_id")
            .eq("emp_id", emp.emp_id)
            .eq("request_category", "WFH")
            .eq("start_date", biz.businessDateIso)
            .in("status", ["Approved", "อนุมัติ"])
            .limit(1);
          if (!wfhOk || wfhOk.length === 0) {
            return jsonResponse({ status: "error", code: "WFH_NOT_APPROVED", message: "คุณยังไม่มีคำขอ WFH ที่ได้รับอนุมัติสำหรับวันนี้" });
          }
        }
      }

      const { data: existing } = await sb
        .from("attendance_logs")
        .select("*")
        .eq("business_date", biz.businessDateIso)
        .eq("emp_id", emp.emp_id)
        .maybeSingle();

      const gpsNote = !isNaN(lat) && !isNaN(lng) ? `${lat.toFixed(6)},${lng.toFixed(6)}` : "";
      if (type === "เข้างาน") {
        if (existing?.check_in) return jsonResponse({ status: "error", message: `วันนี้คุณเช็กอินไปแล้วเวลา ${existing.check_in}` });
        const m = evaluateCheckinMetrics(biz.timeStr, projStart || "10:00");
        await sb.from("attendance_logs").upsert({
          business_date: biz.businessDateIso,
          emp_id: emp.emp_id,
          name: emp.name,
          work_type: workType,
          project_name: branch,
          check_in: biz.timeStr,
          status: m.status,
          late_minutes: m.lateMinutes,
          is_early_bird: m.isEarlyBird,
          location_note: gpsNote,
          updated_at: new Date().toISOString()
        }, { onConflict: "business_date,emp_id" });
        return jsonResponse({ status: "success", type, time: biz.timeStr, checkinStatus: m.status, lateMinutes: m.lateMinutes, message: `เช็กอินสำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น.` });
      } else {
        if (existing?.check_out) return jsonResponse({ status: "error", message: `วันนี้คุณเช็กเอาต์ไปแล้วเวลา ${existing.check_out}` });
        const out = evaluateCheckoutMetrics(biz.timeStr);
        // Preserve existing On Location work_type/project_name on checkout
        await sb.from("attendance_logs").upsert({
          business_date: biz.businessDateIso,
          emp_id: emp.emp_id,
          name: emp.name,
          work_type: existing?.work_type || workType,
          project_name: existing?.project_name || branch,
          check_in: existing?.check_in || null,
          check_out: biz.timeStr,
          status: existing?.status || (existing?.check_in ? out.checkoutStatus : "Missing Check-in"),
          late_minutes: existing?.late_minutes || 0,
          is_early_bird: existing?.is_early_bird || false,
          is_extra_effort: out.isExtraEffort,
          location_note: [existing?.location_note, gpsNote].filter(Boolean).join(" | "),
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

      await sb.from("requests").insert({
        req_id: reqId,
        request_category: category,
        emp_id: emp.emp_id,
        line_user_id: uid,
        emp_name: emp.name,
        req_type: reqType,
        start_date: startDate,
        end_date: endDate,
        target_time: isLeave ? null : String(p.targetTime || ""),
        work_type: isLeave ? null : String(p.workType || "Office"),
        days: isLeave ? Number(p.days || 1) : null,
        is_half_day: isLeave && reason.includes("ครึ่งวัน"),
        reason,
        status: "Pending"
      });

      const receiptCard = buildEmployeeReceiptCard({
        title: isLeave ? "ส่งคำขอลาเรียบร้อยแล้ว" : "ส่งคำร้องเรียบร้อยแล้ว",
        reqId,
        reqType,
        dateText: formatThaiFullDate(startDate, endDate),
        reason,
        liffPage: isLeave ? "leave" : category === "WFH" ? "wfh" : "correction"
      });

      return jsonResponse({
        status: "success",
        leaveId: isLeave ? reqId : undefined,
        reqId,
        employeeFlexMessage: receiptCard,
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
      if (check.needsUpgrade) {
        await sb.from("employees").update({ pin: await hashSecret(pin) }).eq("emp_id", emp.emp_id);
      }
      const { data: slips } = await sb
        .from("payroll_monthly")
        .select("*")
        .eq("emp_id", emp.emp_id)
        .eq("status", "Published")
        .order("year_month", { ascending: false });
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

    // ---- Executive Login ----
    if (action === "adminLogin") {
      const username = String(p.username || "").trim();
      const password = String(p.password || "").trim();
      const { data: admin } = await sb.from("admin_users").select("*").ilike("username", username).maybeSingle();
      if (!admin || admin.status !== "Active") return jsonResponse({ success: false, status: "error", message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
      const check = await verifySecret(password, admin.password_hash);
      if (!check.valid) return jsonResponse({ success: false, status: "error", message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
      if (check.needsUpgrade) {
        await sb.from("admin_users").update({ password_hash: await hashSecret(password) }).eq("id", admin.id);
      }
      const roleTier = resolveRoleTier(admin.role);
      const user = { username: admin.username, displayName: admin.display_name, role: admin.role, roleTier, isExecutive: true };
      const token = await signAdminToken(user);
      return jsonResponse({ success: true, status: "success", token, user });
    }

    if (action === "verifyAdminToken") {
      const exec = await verifySignedAdminToken(String(p.adminToken || ""));
      return jsonResponse(exec ? { valid: true, user: exec } : { valid: false });
    }

    // ---- Admin Protected Endpoints ----
    const auth = await verifyAdminAuth(p);
    if (!auth.authorized) {
      return jsonResponse({ authorized: false, success: false, status: "error", code: "UNAUTHORIZED", authError: true, message: "ไม่มีสิทธิ์เข้าถึง กรุณาเข้าสู่ระบบผู้บริหารหรือบัญชีผู้ดูแลระบบ" }, 401);
    }

    if (action === "getAdminData") {
      const [{ data: emps }, { data: reqs }, { data: projs }, holInfo, settings] = await Promise.all([
        sb.from("employees").select("emp_id, line_user_id, name, nickname, role, salary, allowance, department, start_date, status, personal_leave_bal, sick_leave_bal, annual_leave_bal").order("emp_id"),
        sb.from("requests").select("*").order("created_at", { ascending: false }).limit(300),
        sb.from("projects").select("*").order("project_date", { ascending: false }).limit(100),
        getHolidayMaps(),
        getSettingMap()
      ]);
      return jsonResponse({
        status: "success",
        employees: (emps || []).map((e) => ({
          bound: Boolean(e.line_user_id),
          userId: e.line_user_id || "",
          empId: e.emp_id,
          name: e.name,
          nickname: e.nickname,
          displayName: formatEmpDisplayName(e.name, e.nickname),
          role: e.role,
          baseSalary: Number(e.salary || 0),
          allowance: Number(e.allowance || 0),
          department: e.department,
          startDate: e.start_date || "",
          empStatus: e.status
        })),
        leaves: (reqs || []).filter((r) => r.request_category === "LEAVE"),
        corrections: (reqs || []).filter((r) => r.request_category !== "LEAVE"),
        projects: projs || [],
        holidays: holInfo.list,
        settings
      });
    }

    if (action === "getDailyOverview") {
      const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")) ? String(p.date) : getBusinessDateInfo().businessDateIso;
      const { dayOffMap, hybridMap } = await getHolidayMaps();
      const dow = getBangkokParts(new Date(`${dateIso}T12:00:00+07:00`)).dayOfWeek;
      const holidayName = dayOffMap[dateIso] || "";
      const hybridName = hybridMap[dateIso] || "";
      const dayInfo = {
        isWeekend: dow === 0 || dow === 6,
        isHoliday: Boolean(holidayName),
        holidayName,
        isHybrid: Boolean(hybridName),
        hybridName,
        dayOfWeek: dow,
        isWorkingDay: dow !== 0 && dow !== 6 && !holidayName
      };
      const [{ data: emps }, { data: logs }] = await Promise.all([
        sb.from("employees").select("emp_id, name, nickname, department, status").order("emp_id"),
        sb.from("attendance_logs").select("*").eq("business_date", dateIso)
      ]);
      const logByEmp: Record<string, Record<string, unknown>> = {};
      for (const l of logs || []) logByEmp[String(l.emp_id).toUpperCase()] = l;
      const rows = (emps || []).filter((e) => isActiveStatus(e.status)).map((e) => {
        const l = logByEmp[String(e.emp_id).toUpperCase()] || null;
        return {
          empId: e.emp_id,
          name: e.name,
          displayName: formatEmpDisplayName(e.name, e.nickname),
          department: e.department,
          workType: l?.work_type || "",
          checkIn: l?.check_in || "",
          checkOut: l?.check_out || "",
          logStatus: l?.status || (dayInfo.isWorkingDay ? "Absent" : "Day Off"),
          lateMinutes: Number(l?.late_minutes || 0),
          isEarlyBird: Boolean(l?.is_early_bird),
          isExtraEffort: Boolean(l?.is_extra_effort),
          state: l ? (l.status === "Leave" ? "leave" : "present") : (dayInfo.isWorkingDay ? "absent" : "dayoff")
        };
      });
      return jsonResponse({ status: "success", date: dateIso, dayInfo, rows });
    }

    if (action === "getPayrollMonth") {
      const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
      const { data: rows } = await sb.from("payroll_monthly").select("*").eq("year_month", ym).order("emp_id");
      return jsonResponse({ status: "success", yearMonth: ym, rows: rows || [] });
    }

    if (action === "generatePayrollMonth") {
      const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
      const { data: emps } = await sb.from("employees").select("*").order("emp_id");
      const toUpsert = (emps || []).filter((e) => isActiveStatus(e.status)).map((e) => {
        const base_salary = Number(e.salary || 0);
        const allowance = Number(e.allowance || 0);
        const sso = calcThaiSso2026(base_salary);
        const net_pay = calcNetPay({ base_salary, allowance, sso });
        return { year_month: ym, emp_id: e.emp_id, name: e.name, department: e.department, base_salary, allowance, sso, net_pay, status: "Draft", updated_by: auth.displayName };
      });
      if (toUpsert.length > 0) {
        await sb.from("payroll_monthly").upsert(toUpsert, { onConflict: "year_month,emp_id", ignoreDuplicates: true });
      }
      return jsonResponse({ status: "success", yearMonth: ym, count: toUpsert.length });
    }

    if (action === "publishPayrollMonth") {
      const ym = String(p.yearMonth || "").trim();
      const { data: rows } = await sb.from("payroll_monthly").select("*").eq("year_month", ym);
      await sb.from("payroll_monthly").update({ status: "Published", published_at: new Date().toISOString(), updated_by: auth.displayName }).eq("year_month", ym);
      const { data: emps } = await sb.from("employees").select("emp_id, line_user_id");
      const uidMap: Record<string, string> = {};
      for (const e of emps || []) if (e.line_user_id) uidMap[e.emp_id] = e.line_user_id;
      const uids = (rows || []).map((r) => uidMap[r.emp_id]).filter(Boolean);
      const notified = await sendLineMulticast(uids, [{ type: "text", text: `💸 สลิปเงินเดือนงวด ${ym} พร้อมเปิดดูแล้วในเมนู e-Slip (ใช้รหัส PIN ส่วนตัว)` }]);
      await appendAudit(auth, "PUBLISH_PAYROLL", ym, null, { count: (rows || []).length, notified });
      return jsonResponse({ status: "success", yearMonth: ym, notified });
    }

    if (action === "getAuditLogs") {
      if (auth.roleTier !== "SUPER_ADMIN") return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้น" }, 403);
      const { data: logs } = await sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200);
      return jsonResponse({ status: "success", total: (logs || []).length, logs: logs || [] });
    }

    if (action === "updateLeaveStatus" || action === "updateCorrectionStatus") {
      const reqId = String(p.leaveId || p.reqId || "").trim();
      const newStatus = String(p.status || "").trim();
      const rejectReason = String(p.rejectReason || "").trim();
      const { data: reqRow } = await sb.from("requests").select("*").eq("req_id", reqId).maybeSingle();
      if (!reqRow) return jsonResponse({ status: "error", message: `ไม่พบรหัสคำร้อง ${reqId}` });
      await sb.from("requests").update({
        status: newStatus,
        reject_reason: rejectReason,
        approved_by: auth.displayName,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }).eq("req_id", reqId);

      if (reqRow.line_user_id) {
        await sendLinePush(reqRow.line_user_id, [{
          type: "text",
          text: `📢 แจ้งผลคำร้อง #${reqId} (${reqRow.req_type})\nสถานะ: ${newStatus}\nผู้พิจารณา: ${auth.displayName}${rejectReason ? `\nเหตุผล: ${rejectReason}` : ""}`
        }]);
      }
      return jsonResponse({ status: "success", message: `อัปเดตสถานะ #${reqId} เป็น ${newStatus} เรียบร้อยแล้ว` });
    }

    return jsonResponse({ status: "error", message: `ไม่รองรับ action: ${action}` }, 400);
  } catch (err) {
    console.error("Edge Function api error:", err);
    return jsonResponse({ status: "error", message: err instanceof Error ? err.message : "Internal Server Error" }, 500);
  }
});
