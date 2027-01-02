// Admin, HR, Payroll, Projects, Holidays, Reports & Settings Handlers (3-Tier RBAC)
import {
  appendAudit,
  calcNetPay,
  calcThaiSso2026,
  calculateTenure,
  countWorkingDays,
  evaluateCheckinMetrics,
  evaluateCheckoutMetrics,
  formatEmpDisplayName,
  getAnnualQuotaByTenure,
  getBangkokParts,
  getBusinessDateInfo,
  getHolidayMaps,
  getSettingMap,
  getSupabaseAdmin,
  hashSecret,
  isActiveStatus,
  isHybridHolidayType,
  jsonResponse
} from "../_shared/supabase.ts";
import { buildMissingCheckinSmartCard, buildMissingCheckoutSmartCard, sendLineMulticast, sendLinePush } from "../_shared/line.ts";

export type AdminAuth = {
  authorized: boolean;
  displayName: string;
  role: string;
  roleTier: "SUPER_ADMIN" | "HR" | "LEADER" | "EMPLOYEE";
};

export async function handleAdminAction(action: string, p: Record<string, unknown>, auth: AdminAuth): Promise<Response | null> {
  const sb = getSupabaseAdmin();
  const isSuper = auth.roleTier === "SUPER_ADMIN";

  if (action === "getAdminData") {
    const [{ data: emps }, { data: reqs }, { data: projs }, holInfo, settings] = await Promise.all([
      sb.from("employees").select("emp_id, line_user_id, name, nickname, role, pin, salary, allowance, department, start_date, status, personal_leave_bal, sick_leave_bal, annual_leave_bal").order("emp_id"),
      sb.from("requests").select("*").order("created_at", { ascending: false }).limit(400),
      sb.from("projects").select("*").order("project_date", { ascending: false }).limit(150),
      getHolidayMaps(),
      getSettingMap()
    ]);

    const sec = settings.security || {};
    const geo = settings.geofence_office || { branch: "Office", enabled: false, lat: null, lng: null, radiusMeters: 100 };
    const lr = settings.leave_rules || { personalQuota: 7, sickQuota: 30, annualQuota: 6, annualMinAdvanceDays: 21 };

    return jsonResponse({
      status: "success",
      roleTier: auth.roleTier,
      wfhRequireApproval: sec.wfhRequireApproval !== false,
      strictLiffToken: Boolean(sec.strictLiffToken),
      webhookSecretConfigured: Boolean(Deno.env.get("LINE_CHANNEL_SECRET")),
      kioskApiKeyConfigured: Boolean(Deno.env.get("KIOSK_API_KEY")),
      lineTokenConfigured: Boolean(Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN")),
      geofence: { branch: geo.branch || "Office", enabled: Boolean(geo.enabled), lat: geo.lat ?? null, lng: geo.lng ?? null, radius: Number(geo.radiusMeters || 100) },
      leaveRules: lr,
      employees: (emps || []).map((e) => {
        const storedPin = String(e.pin || "").trim();
        const isHashed = storedPin.startsWith("sha256$");
        return {
          bound: Boolean(e.line_user_id),
          userId: e.line_user_id || "",
          empId: e.emp_id,
          name: e.name,
          nickname: e.nickname || "",
          displayName: formatEmpDisplayName(e.name, e.nickname),
          role: e.role,
          hasCustomPin: isHashed || (storedPin !== "" && storedPin !== "1234"),
          pinIsHashed: isHashed,
          baseSalary: Number(e.salary || 0),
          allowance: Number(e.allowance || 0),
          department: e.department,
          startDate: e.start_date || "",
          empStatus: e.status,
          personalBal: Number(e.personal_leave_bal ?? 7),
          sickBal: Number(e.sick_leave_bal ?? 30),
          annualBal: Number(e.annual_leave_bal ?? 6)
        };
      }),
      leaves: (reqs || []).filter((r) => r.request_category === "LEAVE").map((r) => ({
        leaveId: r.req_id, empId: r.emp_id, name: r.emp_name, leaveType: r.req_type,
        startDate: r.start_date, endDate: r.end_date, status: r.status,
        reason: r.attachment_url ? `${r.reason} [เอกสารแนบ: ${r.attachment_url}]` : r.reason,
        approvedBy: r.approved_by, createdAt: r.created_at
      })),
      corrections: (reqs || []).filter((r) => r.request_category !== "LEAVE").map((r) => ({
        reqId: r.req_id, empId: r.emp_id, name: r.emp_name, reqType: r.req_type,
        targetDate: r.start_date, targetTime: r.target_time || "", workType: r.work_type || "Office",
        reason: r.attachment_url ? `${r.reason} [เอกสารแนบ: ${r.attachment_url}]` : r.reason,
        status: r.status, approvedBy: r.approved_by, createdAt: r.created_at
      })),
      projects: (projs || []).map((pr) => ({
        projectId: pr.project_id, projectDate: pr.project_date, projectName: pr.project_name,
        callTime: pr.call_time, leaderEmpId: pr.leader_emp_id, status: pr.status
      })),
      holidays: holInfo.list
    });
  }

  if (action === "getDailyOverview") {
    const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")) ? String(p.date) : getBusinessDateInfo().businessDateIso;
    const [holInfo, { data: emps }, { data: logs }, { data: projs }, { data: leaves }] = await Promise.all([
      getHolidayMaps(),
      sb.from("employees").select("emp_id, name, nickname, department, status").order("emp_id"),
      sb.from("attendance_logs").select("*").eq("business_date", dateIso),
      sb.from("projects").select("*").eq("project_date", dateIso).eq("status", "Active"),
      sb.from("requests").select("emp_id, req_type").eq("request_category", "LEAVE").in("status", ["Approved", "อนุมัติ"]).lte("start_date", dateIso).gte("end_date", dateIso)
    ]);

    const dow = getBangkokParts(new Date(`${dateIso}T12:00:00+07:00`)).dayOfWeek;
    const holidayName = holInfo.dayOffMap[dateIso] || "";
    const hybridName = holInfo.hybridMap[dateIso] || "";
    const dayInfo = {
      isWeekend: dow === 0 || dow === 6,
      isHoliday: Boolean(holidayName),
      holidayName,
      isHybrid: Boolean(hybridName),
      hybridName,
      dayOfWeek: dow,
      isWorkingDay: dow !== 0 && dow !== 6 && !holidayName
    };

    const logByEmp: Record<string, Record<string, unknown>> = {};
    for (const l of logs || []) logByEmp[String(l.emp_id).toUpperCase()] = l;
    const leaveByEmp: Record<string, string> = {};
    for (const lv of leaves || []) leaveByEmp[String(lv.emp_id).toUpperCase()] = lv.req_type;

    const kpi = { totalStaff: 0, present: 0, office: 0, wfh: 0, onLocation: 0, earlyBird: 0, late: 0, extraEffort: 0, leave: 0, missingCheckout: 0, missingCheckin: 0, absent: 0 };
    const rows = (emps || []).filter((e) => isActiveStatus(e.status)).map((e) => {
      kpi.totalStaff++;
      const key = String(e.emp_id).toUpperCase();
      const l = logByEmp[key] || null;
      const lvType = leaveByEmp[key] || "";
      const hasIn = Boolean(l?.check_in);
      const hasOut = Boolean(l?.check_out);
      let state = dayInfo.isWorkingDay ? "absent" : "dayoff";
      if (lvType || l?.status === "Leave") { state = "leave"; kpi.leave++; }
      else if (hasIn || hasOut) {
        state = "present"; kpi.present++;
        const wt = String(l?.work_type || "Office");
        if (wt === "WFH") kpi.wfh++;
        else if (wt === "On Location") kpi.onLocation++;
        else kpi.office++;
        if (l?.is_early_bird) kpi.earlyBird++;
        if (Number(l?.late_minutes || 0) > 0 || l?.status === "Late Check-in") kpi.late++;
        if (l?.is_extra_effort) kpi.extraEffort++;
        if (!hasIn && hasOut) kpi.missingCheckin++;
        if (hasIn && !hasOut && dateIso < getBusinessDateInfo().businessDateIso) kpi.missingCheckout++;
      } else if (dayInfo.isWorkingDay) { kpi.absent++; }

      return {
        empId: e.emp_id, name: e.name, displayName: formatEmpDisplayName(e.name, e.nickname), department: e.department,
        workType: l?.work_type || "", projectName: l?.project_name || "", checkIn: l?.check_in || "", checkOut: l?.check_out || "",
        logStatus: l?.status || (lvType ? "Leave" : (dayInfo.isWorkingDay ? "Absent" : "Day Off")),
        leaveType: lvType, lateMinutes: Number(l?.late_minutes || 0), isEarlyBird: Boolean(l?.is_early_bird), isExtraEffort: Boolean(l?.is_extra_effort), state
      };
    });

    return jsonResponse({
      status: "success",
      date: dateIso,
      dayInfo,
      kpi,
      projects: (projs || []).map((pr) => ({ projectId: pr.project_id, projectName: pr.project_name, callTime: pr.call_time, leaderEmpId: pr.leader_emp_id, status: pr.status })),
      rows
    });
  }

  if (action === "getAttendanceLogs") {
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(p.startDate || "")) ? String(p.startDate) : `${getBangkokParts().yearMonth}-01`;
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(p.endDate || "")) ? String(p.endDate) : getBangkokParts().isoDate;
    const workType = String(p.workType || "").trim();
    const status = String(p.status || "").trim();
    const search = String(p.search || "").trim().toLowerCase();
    const page = Math.max(1, Number(p.page || 1));
    const pageSize = Math.min(200, Math.max(10, Number(p.pageSize || 50)));

    let q = sb.from("attendance_logs").select("*").gte("business_date", startDate).lte("business_date", endDate).order("business_date", { ascending: false });
    if (workType && workType !== "ALL") q = q.eq("work_type", workType);
    if (status && status !== "ALL") q = q.eq("status", status);
    const { data } = await q.limit(2000);

    let list = (data || []).map((l) => ({
      businessDate: l.business_date, empId: l.emp_id, name: l.name, workType: l.work_type, projectName: l.project_name,
      checkIn: l.check_in || "", checkOut: l.check_out || "", status: l.status, lateMinutes: l.late_minutes,
      isEarlyBird: l.is_early_bird, isExtraEffort: l.is_extra_effort, locationNote: l.location_note
    }));
    if (search) {
      list = list.filter((l) => `${l.empId} ${l.name} ${l.projectName} ${l.locationNote}`.toLowerCase().includes(search));
    }
    const total = list.length;
    const paged = list.slice((page - 1) * pageSize, page * pageSize);
    return jsonResponse({ status: "success", total, page, pageSize, logs: paged });
  }

  if (action === "getMonthlyReport") {
    const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
    const yr = parseInt(ym.slice(0, 4), 10);
    const mStart = `${ym}-01`;
    const mEnd = `${ym}-31`;

    const [holInfo, settings, { data: emps }, { data: sums }, { data: leaves }, { data: adjs }] = await Promise.all([
      getHolidayMaps(),
      getSettingMap(),
      sb.from("employees").select("*").order("emp_id"),
      sb.from("monthly_summary").select("*").eq("year_month", ym),
      sb.from("requests").select("*").eq("request_category", "LEAVE").in("status", ["Approved", "อนุมัติ"]),
      sb.from("leave_balance_adjustments").select("*").eq("year", yr)
    ]);

    const sumMap: Record<string, Record<string, unknown>> = {};
    for (const s of sums || []) sumMap[String(s.emp_id).toUpperCase()] = s;
    const adjMap: Record<string, Record<string, number>> = {};
    for (const a of adjs || []) adjMap[String(a.emp_id).toUpperCase()] = a;
    const lr = settings.leave_rules || {};

    const rows = (emps || []).map((e) => {
      const key = String(e.emp_id).toUpperCase();
      const s = sumMap[key] || {};
      const adj = adjMap[key] || {};
      const tenure = calculateTenure(e.start_date || null);
      const empLeaves = (leaves || []).filter((l) => String(l.emp_id).toUpperCase() === key);
      let leaveMonthDays = 0;
      const usedYr: Record<string, number> = { "ลากิจ": 0, "ลาป่วย": 0, "ลาพักร้อน": 0 };
      for (const l of empLeaves) {
        const ls = String(l.start_date || "");
        const le = String(l.end_date || ls);
        if (le >= mStart && ls <= mEnd) {
          const wd = countWorkingDays(ls < mStart ? mStart : ls, le > mEnd ? mEnd : le, holInfo.dayOffSet);
          leaveMonthDays += l.is_half_day ? (wd > 0 ? 0.5 : 0) : wd;
        }
        if (le >= `${yr}-01-01` && ls <= `${yr}-12-31`) {
          const wd = countWorkingDays(ls < `${yr}-01-01` ? `${yr}-01-01` : ls, le > `${yr}-12-31` ? `${yr}-12-31` : le, holInfo.dayOffSet);
          if (usedYr[l.req_type] !== undefined) usedYr[l.req_type] += l.is_half_day ? (wd > 0 ? 0.5 : 0) : wd;
        }
      }
      return {
        empId: e.emp_id, name: e.name, displayName: formatEmpDisplayName(e.name, e.nickname), department: e.department, empStatus: e.status,
        workingDays: Number(s.working_days || 0), earlyBirdCount: Number(s.early_bird_count || 0),
        lateCount: Number(s.late_count || 0), totalLateMins: Number(s.total_late_mins || 0),
        extraEffortCount: Number(s.extra_effort_count || 0), missingInCount: Number(s.missing_in_count || 0), missingOutCount: Number(s.missing_out_count || 0),
        leaveDays: leaveMonthDays,
        personalBal: Math.max(0, Number(lr.personalQuota ?? 7) + Number(adj.personal_delta || 0) - usedYr["ลากิจ"]),
        sickBal: Math.max(0, Number(lr.sickQuota ?? 30) + Number(adj.sick_delta || 0) - usedYr["ลาป่วย"]),
        annualBal: Math.max(0, getAnnualQuotaByTenure(tenure.months) + Number(adj.annual_delta || 0) - usedYr["ลาพักร้อน"])
      };
    });
    return jsonResponse({ status: "success", yearMonth: ym, rows });
  }

  if (action === "adjustAttendanceLog") {
    const empId = String(p.empId || "").trim().toUpperCase();
    const businessDate = String(p.businessDate || p.date || "").trim();
    const reason = String(p.reason || "").trim();
    if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(businessDate) || !reason) {
      return jsonResponse({ status: "error", message: "กรุณาระบุรหัสพนักงาน วันที่ และเหตุผลการปรับเวลา" });
    }
    const { data: emp } = await sb.from("employees").select("emp_id, name").eq("emp_id", empId).maybeSingle();
    if (!emp) return jsonResponse({ status: "error", message: `ไม่พบพนักงาน ${empId}` });

    const { data: before } = await sb.from("attendance_logs").select("*").eq("business_date", businessDate).eq("emp_id", empId).maybeSingle();
    const checkIn = p.checkIn ? String(p.checkIn).trim() : null;
    const checkOut = p.checkOut ? String(p.checkOut).trim() : null;
    const workType = String(p.workType || before?.work_type || "Office").trim();
    const mIn = checkIn ? evaluateCheckinMetrics(checkIn) : { status: before?.status || "Adjusted", lateMinutes: 0, isEarlyBird: false };
    const mOut = checkOut ? evaluateCheckoutMetrics(checkOut) : { isExtraEffort: false };

    const after = {
      business_date: businessDate, emp_id: empId, name: emp.name, work_type: workType,
      project_name: String(p.projectName || before?.project_name || workType),
      check_in: checkIn, check_out: checkOut,
      status: String(p.status || mIn.status),
      late_minutes: mIn.lateMinutes, is_early_bird: mIn.isEarlyBird, is_extra_effort: mOut.isExtraEffort,
      location_note: `HR Adjust: ${reason}`, updated_at: new Date().toISOString()
    };
    await sb.from("attendance_logs").upsert(after, { onConflict: "business_date,emp_id" });
    await appendAudit(auth, "ADJUST_ATTENDANCE", `${empId}@${businessDate}`, before, after, reason);
    return jsonResponse({ status: "success", message: `ปรับเวลาของ ${empId} วันที่ ${businessDate} เรียบร้อยแล้ว` });
  }

  if (action === "adjustLeaveBalance") {
    const empId = String(p.empId || "").trim().toUpperCase();
    const year = Number(p.year || getBangkokParts().yyyy);
    const reason = String(p.reason || "").trim();
    if (!empId || !reason) return jsonResponse({ status: "error", message: "กรุณาระบุรหัสพนักงานและเหตุผลการปรับวันลา" });
    const { data: before } = await sb.from("leave_balance_adjustments").select("*").eq("year", year).eq("emp_id", empId).maybeSingle();
    const next = {
      year, emp_id: empId,
      personal_delta: Number(before?.personal_delta || 0) + Number(p.personalDelta || 0),
      sick_delta: Number(before?.sick_delta || 0) + Number(p.sickDelta || 0),
      annual_delta: Number(before?.annual_delta || 0) + Number(p.annualDelta || 0),
      updated_by: auth.displayName, updated_at: new Date().toISOString()
    };
    await sb.from("leave_balance_adjustments").upsert(next, { onConflict: "year,emp_id" });
    await appendAudit(auth, "ADJUST_LEAVE_BALANCE", `${empId}@${year}`, before, next, reason);
    return jsonResponse({ status: "success", message: `ปรับยอดวันลาคงเหลือของ ${empId} ปี ${year} เรียบร้อยแล้ว` });
  }

  if (action === "saveEmployee") {
    const empId = String(p.empId || "").trim().toUpperCase();
    if (!empId) return jsonResponse({ status: "error", message: "กรุณาระบุรหัสพนักงาน" });
    const { data: existing } = await sb.from("employees").select("*").eq("emp_id", empId).maybeSingle();
    const row: Record<string, unknown> = {
      emp_id: empId,
      name: String(p.name ?? existing?.name ?? empId).trim(),
      nickname: String(p.nickname ?? existing?.nickname ?? "").trim(),
      role: String(p.role ?? existing?.role ?? "Employee").trim(),
      salary: Number(p.baseSalary ?? p.salary ?? existing?.salary ?? 0),
      allowance: Number(p.allowance ?? existing?.allowance ?? 0),
      department: String(p.department ?? existing?.department ?? "General").trim(),
      start_date: p.startDate ? String(p.startDate).trim() : (existing?.start_date || null),
      status: String(p.empStatus ?? p.status ?? existing?.status ?? "Active").trim(),
      updated_at: new Date().toISOString()
    };
    if (p.pin && String(p.pin).trim()) row.pin = await hashSecret(String(p.pin).trim());
    else if (!existing) row.pin = await hashSecret("1234");
    await sb.from("employees").upsert(row, { onConflict: "emp_id" });
    await appendAudit(auth, existing ? "UPDATE_EMPLOYEE" : "CREATE_EMPLOYEE", empId, existing, row);
    return jsonResponse({ status: "success", message: `บันทึกข้อมูลพนักงาน ${empId} เรียบร้อยแล้ว` });
  }

  if (action === "deleteEmployee") {
    if (!isSuper) return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้นที่ลบพนักงานได้" }, 403);
    const empId = String(p.empId || "").trim().toUpperCase();
    await sb.from("employees").delete().eq("emp_id", empId);
    await appendAudit(auth, "DELETE_EMPLOYEE", empId, null, { deleted: true });
    return jsonResponse({ status: "success", message: `ลบพนักงาน ${empId} เรียบร้อยแล้ว` });
  }

  if (action === "unbindEmployee") {
    const empId = String(p.empId || "").trim().toUpperCase();
    await sb.from("employees").update({ line_user_id: null, updated_at: new Date().toISOString() }).eq("emp_id", empId);
    await appendAudit(auth, "UNBIND_EMPLOYEE", empId, null, { line_user_id: null });
    return jsonResponse({ status: "success", message: `ปลดการผูก LINE ของ ${empId} เรียบร้อยแล้ว` });
  }

  if (action === "resetEmployeePin") {
    const empId = String(p.empId || "").trim().toUpperCase();
    const newPin = String(p.newPin || "1234").trim();
    if (!/^\d{4,6}$/.test(newPin)) return jsonResponse({ status: "error", message: "PIN ต้องเป็นตัวเลข 4–6 หลัก" });
    await sb.from("employees").update({ pin: await hashSecret(newPin), updated_at: new Date().toISOString() }).eq("emp_id", empId);
    await appendAudit(auth, "RESET_PIN", empId, null, { reset: true });
    return jsonResponse({ status: "success", message: `รีเซ็ต PIN ของ ${empId} เรียบร้อยแล้ว` });
  }

  if (action === "getProjects") {
    const { data } = await sb.from("projects").select("*").order("project_date", { ascending: false }).limit(200);
    return jsonResponse({ status: "success", projects: (data || []).map((pr) => ({ projectId: pr.project_id, projectDate: pr.project_date, projectName: pr.project_name, callTime: pr.call_time, leaderEmpId: pr.leader_emp_id, status: pr.status })) });
  }

  if (action === "saveProject") {
    const projectId = String(p.projectId || `PRJ-${Date.now().toString().slice(-6)}`).trim();
    const projectDate = String(p.projectDate || "").trim();
    const projectName = String(p.projectName || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(projectDate) || !projectName) return jsonResponse({ status: "error", message: "กรุณาระบุวันที่และชื่อโปรเจกต์ให้ครบถ้วน" });
    await sb.from("projects").upsert({
      project_id: projectId, project_date: projectDate, project_name: projectName,
      call_time: String(p.callTime || "10:00").trim(),
      leader_emp_id: p.leaderEmpId ? String(p.leaderEmpId).trim().toUpperCase() : null,
      status: String(p.status || "Active").trim(), updated_at: new Date().toISOString()
    }, { onConflict: "project_id" });
    return jsonResponse({ status: "success", projectId, message: `บันทึกตารางออกกอง "${projectName}" เรียบร้อยแล้ว` });
  }

  if (action === "cancelProject") {
    const projectId = String(p.projectId || "").trim();
    await sb.from("projects").update({ status: "Cancelled", updated_at: new Date().toISOString() }).eq("project_id", projectId);
    return jsonResponse({ status: "success", message: `ยกเลิกโปรเจกต์ ${projectId} เรียบร้อยแล้ว` });
  }

  if (action === "saveHoliday") {
    const dateIso = String(p.date || "").trim();
    const name = String(p.name || "").trim();
    const type = String(p.type || "วันหยุดบริษัท").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !name) return jsonResponse({ status: "error", message: "กรุณาระบุวันที่และชื่อวันหยุด" });
    const holidayId = `${isHybridHolidayType(type) ? "HYB-" : "HOL-"}${dateIso.replace(/-/g, "")}`;
    await sb.from("holidays").upsert({ holiday_id: holidayId, holiday_date: dateIso, name, type }, { onConflict: "holiday_date" });
    return jsonResponse({ status: "success", holidayId, message: `บันทึกรายการ ${name} (${dateIso}) เรียบร้อยแล้ว` });
  }

  if (action === "deleteHoliday") {
    const holidayId = String(p.holidayId || "").trim();
    const dateIso = String(p.date || "").trim();
    if (holidayId) await sb.from("holidays").delete().eq("holiday_id", holidayId);
    else if (dateIso) await sb.from("holidays").delete().eq("holiday_date", dateIso);
    return jsonResponse({ status: "success", message: "ลบวันหยุดเรียบร้อยแล้ว" });
  }

  if (action === "seedThaiHolidays") {
    const yr = Number(p.year || getBangkokParts().yyyy);
    const rows = yr === 2027
      ? [
          ["01-01", "วันขึ้นปีใหม่", "วันหยุดบริษัท"], ["02-22", "ชดเชยวันมาฆบูชา", "วันหยุดบริษัท"],
          ["04-06", "วันจักรี", "วันหยุดบริษัท"], ["04-13", "วันสงกรานต์", "วันหยุดบริษัท"],
          ["04-14", "วันสงกรานต์", "วันหยุดบริษัท"], ["04-15", "วันสงกรานต์", "วันหยุดบริษัท"],
          ["05-03", "ชดเชยวันแรงงานแห่งชาติ", "วันหยุดบริษัท"], ["05-04", "วันฉัตรมงคล", "วันหยุดบริษัท"],
          ["05-20", "วันวิสาขบูชา", "วันหยุดบริษัท"], ["06-03", "วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี", "วันหยุดบริษัท"],
          ["07-19", "วันเข้าพรรษา", "วันหยุดบริษัท"], ["07-20", "ชดเชยวันอาสาฬหบูชา", "วันหยุดบริษัท"],
          ["07-28", "วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว", "วันหยุดบริษัท"], ["08-12", "วันแม่แห่งชาติ", "วันหยุดบริษัท"],
          ["10-13", "วันนวมินทรมหาราช", "วันหยุดบริษัท"], ["10-25", "ชดเชยวันปิยมหาราช", "วันหยุดบริษัท"],
          ["12-06", "ชดเชยวันพ่อแห่งชาติ", "วันหยุดบริษัท"], ["12-31", "วันสิ้นปี", "วันหยุดบริษัท"],
          ["04-12", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"], ["04-16", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"],
          ["05-21", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"], ["06-04", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"],
          ["08-13", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"], ["12-27", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"],
          ["12-28", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"], ["12-29", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"],
          ["12-30", "วันทำงาน Hybrid (WFH)", "Hybrid (WFH)"]
        ]
      : [["01-01", "วันขึ้นปีใหม่", "วันหยุดนักขัตฤกษ์"], ["04-06", "วันจักรี", "วันหยุดนักขัตฤกษ์"], ["04-13", "วันสงกรานต์", "วันหยุดนักขัตฤกษ์"], ["04-14", "วันสงกรานต์", "วันหยุดนักขัตฤกษ์"], ["04-15", "วันสงกรานต์", "วันหยุดนักขัตฤกษ์"], ["05-01", "วันแรงงานแห่งชาติ", "วันหยุดนักขัตฤกษ์"], ["05-04", "วันฉัตรมงคล", "วันหยุดนักขัตฤกษ์"], ["06-03", "วันเฉลิมพระชนมพรรษาพระราชินี", "วันหยุดนักขัตฤกษ์"], ["07-28", "วันเฉลิมพระชนมพรรษา ร.10", "วันหยุดนักขัตฤกษ์"], ["08-12", "วันแม่แห่งชาติ", "วันหยุดนักขัตฤกษ์"], ["10-13", "วันนวมินทรมหาราช", "วันหยุดนักขัตฤกษ์"], ["10-23", "วันปิยมหาราช", "วันหยุดนักขัตฤกษ์"], ["12-05", "วันพ่อแห่งชาติ", "วันหยุดนักขัตฤกษ์"], ["12-10", "วันรัฐธรรมนูญ", "วันหยุดนักขัตฤกษ์"], ["12-31", "วันสิ้นปี", "วันหยุดนักขัตฤกษ์"]];

    const payload = rows.map(([md, name, type]) => ({
      holiday_id: `${isHybridHolidayType(type) ? "HYB-" : "HOL-"}${yr}${md.replace("-", "")}`,
      holiday_date: `${yr}-${md}`, name, type
    }));
    await sb.from("holidays").upsert(payload, { onConflict: "holiday_date", ignoreDuplicates: true });
    return jsonResponse({ status: "success", addedCount: payload.length, message: `นำเข้าวันหยุด/Hybrid ปี ${yr + 543} เรียบร้อยแล้ว` });
  }

  if (action === "getPayrollMonth") {
    const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
    const { data } = await sb.from("payroll_monthly").select("*").eq("year_month", ym).order("emp_id");
    return jsonResponse({ status: "success", yearMonth: ym, rows: data || [] });
  }

  if (action === "generatePayrollMonth") {
    const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || "")) ? String(p.yearMonth) : getBangkokParts().yearMonth;
    const [{ data: emps }, { data: sums }] = await Promise.all([
      sb.from("employees").select("*").order("emp_id"),
      sb.from("monthly_summary").select("emp_id, total_late_mins").eq("year_month", ym)
    ]);
    const lateMap: Record<string, number> = {};
    for (const s of sums || []) lateMap[String(s.emp_id).toUpperCase()] = Number(s.total_late_mins || 0);
    const toUpsert = (emps || []).filter((e) => isActiveStatus(e.status)).map((e) => {
      const base_salary = Number(e.salary || 0);
      const allowance = Number(e.allowance || 0);
      const sso = calcThaiSso2026(base_salary);
      const net_pay = calcNetPay({ base_salary, allowance, sso });
      return {
        year_month: ym, emp_id: e.emp_id, name: e.name, department: e.department,
        base_salary, allowance, late_minutes: lateMap[String(e.emp_id).toUpperCase()] || 0,
        sso, net_pay, status: "Draft", updated_by: auth.displayName
      };
    });
    if (toUpsert.length > 0) await sb.from("payroll_monthly").upsert(toUpsert, { onConflict: "year_month,emp_id", ignoreDuplicates: true });
    return jsonResponse({ status: "success", yearMonth: ym, count: toUpsert.length });
  }

  if (action === "savePayrollRow" || action === "importPayrollRows") {
    const items = action === "importPayrollRows" ? (Array.isArray(p.rows) ? p.rows : []) : [p];
    const ymDefault = String(p.yearMonth || getBangkokParts().yearMonth).trim();
    const toUpsert = items.map((r: Record<string, unknown>) => {
      const base_salary = Number(r.baseSalary ?? r.base_salary ?? 0);
      const allowance = Number(r.allowance ?? 0);
      const ot_bonus = Number(r.otBonus ?? r.ot_bonus ?? 0);
      const other_income = Number(r.otherIncome ?? r.other_income ?? 0);
      const sso = r.sso !== undefined && r.sso !== "" ? Number(r.sso) : calcThaiSso2026(base_salary);
      const tax = Number(r.tax ?? 0);
      const late_deduction = Number(r.lateDeduction ?? r.late_deduction ?? 0);
      const absent_deduction = Number(r.absentDeduction ?? r.absent_deduction ?? 0);
      const other_deduction = Number(r.otherDeduction ?? r.other_deduction ?? 0);
      const net_pay = calcNetPay({ base_salary, allowance, ot_bonus, other_income, sso, tax, late_deduction, absent_deduction, other_deduction });
      return {
        year_month: String(r.yearMonth || r.year_month || ymDefault),
        emp_id: String(r.empId || r.emp_id || "").trim().toUpperCase(),
        name: String(r.name || "").trim(),
        department: String(r.department || "General").trim(),
        base_salary, allowance, ot_bonus, other_income,
        late_minutes: Number(r.lateMinutes ?? r.late_minutes ?? 0),
        late_deduction, absent_deduction, sso, tax, other_deduction, net_pay,
        note: String(r.note || "").trim(),
        updated_by: auth.displayName, updated_at: new Date().toISOString()
      };
    }).filter((x) => x.emp_id);
    if (toUpsert.length > 0) await sb.from("payroll_monthly").upsert(toUpsert, { onConflict: "year_month,emp_id" });
    await appendAudit(auth, action.toUpperCase(), ymDefault, null, { count: toUpsert.length });
    return jsonResponse({ status: "success", count: toUpsert.length, message: `บันทึกข้อมูลเงินเดือนจำนวน ${toUpsert.length} รายการเรียบร้อยแล้ว` });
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
    if (!isSuper) return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้น" }, 403);
    const { data: logs } = await sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200);
    return jsonResponse({
      status: "success", total: (logs || []).length,
      logs: (logs || []).map((l) => ({
        timestamp: l.created_at, actor: l.actor, actorRole: l.actor_role, action: l.action, target: l.target,
        before: l.before_val ? JSON.stringify(l.before_val) : "", after: l.after_val ? JSON.stringify(l.after_val) : "", reason: l.reason
      }))
    });
  }

  if (action === "saveGeofence") {
    const val = { branch: String(p.branch || "Office"), enabled: Boolean(p.enabled), lat: Number(p.lat), lng: Number(p.lng), radiusMeters: Number(p.radius || 100) };
    await sb.from("settings").upsert({ key: "geofence_office", value: val, updated_at: new Date().toISOString() }, { onConflict: "key" });
    await appendAudit(auth, "SAVE_GEOFENCE", "geofence_office", null, val);
    return jsonResponse({ status: "success", message: "บันทึกพิกัด Geofence เรียบร้อยแล้ว" });
  }

  if (action === "saveLeaveRules") {
    const val = {
      personalQuota: Number(p.personalQuota ?? 7), sickQuota: Number(p.sickQuota ?? 30),
      annualQuota: Number(p.annualQuota ?? 6), annualMinAdvanceDays: Number(p.annualMinAdvanceDays ?? 21),
      personalMinMonths: Number(p.personalMinMonths ?? 0), sickMinMonths: Number(p.sickMinMonths ?? 0), annualMinMonths: Number(p.annualMinMonths ?? 0)
    };
    await sb.from("settings").upsert({ key: "leave_rules", value: val, updated_at: new Date().toISOString() }, { onConflict: "key" });
    await appendAudit(auth, "SAVE_LEAVE_RULES", "leave_rules", null, val);
    return jsonResponse({ status: "success", message: "บันทึกนโยบายวันลาเรียบร้อยแล้ว" });
  }

  if (action === "saveSystemSettings") {
    if (!isSuper) return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้น" }, 403);
    const val = { wfhRequireApproval: p.wfhRequireApproval !== false, strictLiffToken: Boolean(p.strictLiffToken) };
    await sb.from("settings").upsert({ key: "security", value: val, updated_at: new Date().toISOString() }, { onConflict: "key" });
    await appendAudit(auth, "SAVE_SECURITY_SETTINGS", "security", null, val);
    return jsonResponse({ status: "success", message: "บันทึกการตั้งค่าความปลอดภัยเรียบร้อยแล้ว (หากเปลี่ยน LINE/Kiosk Secret ให้ตั้งค่าใน Supabase Edge Function Secrets)" });
  }

  if (action === "saveLineToken") {
    return jsonResponse({ status: "success", message: "ในโหมด Supabase กรุณาตั้งค่า LINE_CHANNEL_ACCESS_TOKEN ที่ Supabase Dashboard → Edge Functions → Secrets" });
  }

  if (action === "getAdminUsers") {
    if (!isSuper) return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้น" }, 403);
    const { data } = await sb.from("admin_users").select("id, username, display_name, role, status, created_at").order("username");
    return jsonResponse({ status: "success", adminUsers: (data || []).map((a) => ({ id: a.id, username: a.username, displayName: a.display_name, role: a.role, status: a.status })) });
  }

  if (action === "saveAdminUser") {
    if (!isSuper) return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้น" }, 403);
    const username = String(p.username || "").trim();
    const displayName = String(p.displayName || username).trim();
    const role = String(p.role || "Admin").trim();
    const status = String(p.status || "Active").trim();
    const password = String(p.password || "").trim();
    if (!username) return jsonResponse({ status: "error", message: "กรุณาระบุ Username" });
    const { data: ex } = await sb.from("admin_users").select("*").ilike("username", username).maybeSingle();
    if (!ex && !password) return jsonResponse({ status: "error", message: "กรุณาระบุรหัสผ่านสำหรับบัญชีใหม่" });
    const row: Record<string, unknown> = { username, display_name: displayName, role, status, updated_at: new Date().toISOString() };
    if (password) row.password_hash = await hashSecret(password);
    await sb.from("admin_users").upsert(row, { onConflict: "username" });
    await appendAudit(auth, ex ? "UPDATE_ADMIN_USER" : "CREATE_ADMIN_USER", username, null, { displayName, role, status });
    return jsonResponse({ status: "success", message: `บันทึกบัญชีผู้บริหาร ${username} เรียบร้อยแล้ว` });
  }

  if (action === "deleteAdminUser") {
    if (!isSuper) return jsonResponse({ status: "error", message: "เฉพาะ Super Admin เท่านั้น" }, 403);
    const username = String(p.username || "").trim();
    await sb.from("admin_users").delete().ilike("username", username);
    await appendAudit(auth, "DELETE_ADMIN_USER", username, null, { deleted: true });
    return jsonResponse({ status: "success", message: `ลบบัญชี ${username} เรียบร้อยแล้ว` });
  }

  if (action === "updateLeaveStatus" || action === "updateCorrectionStatus") {
    const reqId = String(p.leaveId || p.reqId || "").trim();
    const newStatus = String(p.status || "").trim();
    const rejectReason = String(p.rejectReason || "").trim();
    const { data: reqRow } = await sb.from("requests").select("*").eq("req_id", reqId).maybeSingle();
    if (!reqRow) return jsonResponse({ status: "error", message: `ไม่พบรหัสคำร้อง ${reqId}` });

    await sb.from("requests").update({
      status: newStatus, reject_reason: rejectReason, approved_by: auth.displayName,
      approved_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }).eq("req_id", reqId);

    // Sync Approved / Cancelled Leave to attendance_logs
    if (reqRow.request_category === "LEAVE" && reqRow.start_date) {
      const sIso = String(reqRow.start_date);
      const eIso = String(reqRow.end_date || sIso);
      if (newStatus === "Approved" || newStatus === "อนุมัติ") {
        const { dayOffSet } = await getHolidayMaps();
        const cur = new Date(`${sIso}T12:00:00+07:00`);
        const end = new Date(`${eIso}T12:00:00+07:00`);
        const upserts = [];
        while (cur <= end) {
          const bp = getBangkokParts(cur);
          if (bp.dayOfWeek !== 0 && bp.dayOfWeek !== 6 && !dayOffSet.has(bp.isoDate)) {
            upserts.push({
              business_date: bp.isoDate, emp_id: reqRow.emp_id, name: reqRow.emp_name,
              work_type: "Leave", project_name: reqRow.req_type, status: "Leave",
              location_note: `${reqRow.req_type} — ${reqRow.reason || ""}`, updated_at: new Date().toISOString()
            });
          }
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
        if (upserts.length > 0) await sb.from("attendance_logs").upsert(upserts, { onConflict: "business_date,emp_id" });
      } else if (newStatus === "Cancelled" || newStatus === "ยกเลิก") {
        await sb.from("attendance_logs").delete().eq("emp_id", reqRow.emp_id).eq("status", "Leave").is("check_in", null).is("check_out", null).gte("business_date", sIso).lte("business_date", eIso);
      }
    }

    // Sync Approved Time Correction (single or HH:mm - HH:mm range)
    if (reqRow.request_category === "CORRECTION" && (newStatus === "Approved" || newStatus === "อนุมัติ") && reqRow.start_date) {
      const tRaw = String(reqRow.target_time || "");
      const rangeM = tRaw.match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–~]\s*(\d{1,2}:\d{2}(?::\d{2})?)/);
      const padH = (t: string) => { const ps = t.split(":"); return `${ps[0].padStart(2, "0")}:${ps[1] || "00"}:${ps[2] || "00"}`; };
      const { data: ex } = await sb.from("attendance_logs").select("*").eq("business_date", reqRow.start_date).eq("emp_id", reqRow.emp_id).maybeSingle();
      const nextIn = rangeM ? padH(rangeM[1]) : (!String(reqRow.req_type).includes("เช็กเอาต์") ? padH(tRaw || "10:00") : (ex?.check_in || null));
      const nextOut = rangeM ? padH(rangeM[2]) : (String(reqRow.req_type).includes("เช็กเอาต์") ? padH(tRaw || "18:00") : (ex?.check_out || null));
      const mIn = nextIn ? evaluateCheckinMetrics(nextIn) : { status: ex?.status || "Corrected", lateMinutes: 0, isEarlyBird: false };
      const mOut = nextOut ? evaluateCheckoutMetrics(nextOut) : { isExtraEffort: false };
      await sb.from("attendance_logs").upsert({
        business_date: reqRow.start_date, emp_id: reqRow.emp_id, name: reqRow.emp_name,
        work_type: ex?.work_type || reqRow.work_type || "Office", project_name: ex?.project_name || "Corrected_By_Admin",
        check_in: nextIn, check_out: nextOut, status: mIn.status, late_minutes: mIn.lateMinutes,
        is_early_bird: mIn.isEarlyBird, is_extra_effort: mOut.isExtraEffort,
        location_note: `Corrected (#${reqId})`, updated_at: new Date().toISOString()
      }, { onConflict: "business_date,emp_id" });
    }

    if (reqRow.line_user_id) {
      await sendLinePush(reqRow.line_user_id, [{
        type: "text",
        text: `📢 แจ้งผลคำร้อง #${reqId} (${reqRow.req_type})\nสถานะ: ${newStatus}\nผู้พิจารณา: ${auth.displayName}${rejectReason ? `\nเหตุผล: ${rejectReason}` : ""}`
      }]);
    }
    return jsonResponse({ status: "success", message: `อัปเดตสถานะ #${reqId} เป็น ${newStatus} เรียบร้อยแล้ว` });
  }

  if (action === "sendMissingCheckinReminders" || action === "sendMissingCheckoutReminders") {
    const biz = getBusinessDateInfo();
    if (action === "sendMissingCheckinReminders") {
      const holInfo = await getHolidayMaps();
      if (biz.dayOfWeek === 0 || biz.dayOfWeek === 6 || holInfo.dayOffMap[biz.businessDateIso]) {
        return jsonResponse({ status: "success", remindedCount: 0, message: "วันนี้เป็นวันหยุด ระบบงดส่งแจ้งเตือนลืมเช็กอิน" });
      }
      const [{ data: emps }, { data: logs }, { data: leaves }] = await Promise.all([
        sb.from("employees").select("emp_id, line_user_id, status").not("line_user_id", "is", null),
        sb.from("attendance_logs").select("emp_id").eq("business_date", biz.businessDateIso),
        sb.from("requests").select("emp_id, reason").eq("request_category", "LEAVE").in("status", ["Approved", "อนุมัติ"]).lte("start_date", biz.businessDateIso).gte("end_date", biz.businessDateIso)
      ]);
      const hasLog = new Set((logs || []).map((l) => String(l.emp_id).toUpperCase()));
      const skipLeave = new Set((leaves || []).filter((l) => !String(l.reason || "").includes("ครึ่งวันบ่าย")).map((l) => String(l.emp_id).toUpperCase()));
      const targets = (emps || []).filter((e) => isActiveStatus(e.status) && !hasLog.has(String(e.emp_id).toUpperCase()) && !skipLeave.has(String(e.emp_id).toUpperCase())).map((e) => String(e.line_user_id));
      const sent = await sendLineMulticast(targets, [buildMissingCheckinSmartCard()]);
      return jsonResponse({ status: "success", remindedCount: sent, message: `ส่งแจ้งเตือนลืมเช็กอินจำนวน ${sent} คนแล้ว` });
    } else {
      const [{ data: emps }, { data: logs }] = await Promise.all([
        sb.from("employees").select("emp_id, line_user_id, status").not("line_user_id", "is", null),
        sb.from("attendance_logs").select("emp_id, check_in, check_out").eq("business_date", biz.businessDateIso).not("check_in", "is", null).is("check_out", null)
      ]);
      const missingOut = new Set((logs || []).map((l) => String(l.emp_id).toUpperCase()));
      const targets = (emps || []).filter((e) => isActiveStatus(e.status) && missingOut.has(String(e.emp_id).toUpperCase())).map((e) => String(e.line_user_id));
      const sent = await sendLineMulticast(targets, [buildMissingCheckoutSmartCard()]);
      return jsonResponse({ status: "success", remindedCount: sent, message: `ส่งแจ้งเตือนลืมเช็กเอาต์จำนวน ${sent} คนแล้ว` });
    }
  }

  return null;
}
