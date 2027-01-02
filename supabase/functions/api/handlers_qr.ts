// QR Kiosk & On Location QR Handlers (Office 30s / On Location 60s + 100m GPS + Leader Handoff)
import {
  evaluateCheckinMetrics,
  evaluateCheckoutMetrics,
  formatEmpDisplayName,
  getAdminLineUserIds,
  getBusinessDateInfo,
  getSupabaseAdmin,
  isActiveStatus,
  jsonResponse,
  resolveRoleTier,
  timingSafeEqual
} from "../_shared/supabase.ts";
import { sendLineMulticast } from "../_shared/line.ts";

export async function handleQrAction(action: string, p: Record<string, unknown>): Promise<Response | null> {
  const sb = getSupabaseAdmin();

  if (action === "getToken" || action === "getDynamicQR") {
    const kioskKeyCfg = String(Deno.env.get("KIOSK_API_KEY") || "").trim();
    if (kioskKeyCfg) {
      const provided = String(p.kioskKey || "").trim();
      if (!provided || !timingSafeEqual(provided, kioskKeyCfg)) {
        return jsonResponse({ status: "error", code: "UNAUTHORIZED", message: "Kiosk API Key ไม่ถูกต้อง" }, 401);
      }
    }
    const branch = String(p.branch || "Office").trim();
    const token = `QR-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const expireAt = new Date(Date.now() + 30 * 1000).toISOString();
    await sb.from("qr_tokens").insert({ token, expire_at: expireAt, branch, work_type: "Office" });
    return jsonResponse({ status: "success", token, branch, expiresIn: 30 });
  }

  if (action === "getMyActiveProjects") {
    const uid = String(p.userId || "").trim();
    const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
    if (!emp || !isActiveStatus(emp.status)) {
      return jsonResponse({ status: "error", message: "กรุณาลงทะเบียนพนักงานก่อนเปิด QR ออกกอง" });
    }
    const biz = getBusinessDateInfo();
    const tier = resolveRoleTier(emp.role);
    const isAdmin = tier === "SUPER_ADMIN" || tier === "HR";

    let query = sb.from("projects").select("*").eq("project_date", biz.businessDateIso).eq("status", "Active");
    if (!isAdmin) query = query.eq("leader_emp_id", emp.emp_id);
    const [{ data: projs }, { data: todayLog }] = await Promise.all([
      query.order("call_time"),
      sb.from("attendance_logs").select("check_in, check_out, project_name, work_type").eq("emp_id", emp.emp_id).eq("business_date", biz.businessDateIso).maybeSingle()
    ]);

    return jsonResponse({
      status: "success",
      businessDate: biz.businessDateIso,
      allowCustomProject: true,
      emp: { empId: emp.emp_id, name: emp.name, displayName: formatEmpDisplayName(emp.name, emp.nickname), role: emp.role },
      todayAttendance: todayLog ? {
        hasCheckIn: Boolean(todayLog.check_in),
        hasCheckOut: Boolean(todayLog.check_out),
        checkInTime: todayLog.check_in || "",
        checkOutTime: todayLog.check_out || ""
      } : { hasCheckIn: false, hasCheckOut: false },
      projects: (projs || []).map((pr) => ({
        projectId: pr.project_id,
        projectDate: pr.project_date,
        projectName: pr.project_name,
        callTime: pr.call_time,
        leaderEmpId: pr.leader_emp_id,
        status: pr.status
      }))
    });
  }

  if (action === "generateLocationQR") {
    const uid = String(p.userId || "").trim();
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (isNaN(lat) || isNaN(lng)) {
      return jsonResponse({ status: "error", message: "กรุณาเปิด GPS ก่อนสร้าง QR ออกกองถ่าย" });
    }
    const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
    if (!emp || !isActiveStatus(emp.status)) {
      return jsonResponse({ status: "error", message: "ไม่พบข้อมูลพนักงานหรือบัญชีถูกระงับ" });
    }

    const qrMode = String(p.qrMode || p.mode || "เข้างาน").trim() === "ออกงาน" ? "ออกงาน" : "เข้างาน";
    let projectName = String(p.projectName || "").trim();
    let callTime = String(p.callTime || p.projStart || "10:00").trim();
    const projectId = String(p.projectId || "").trim();

    if (projectId && projectId !== "CUSTOM") {
      const { data: pr } = await sb.from("projects").select("*").eq("project_id", projectId).maybeSingle();
      if (pr) {
        projectName = pr.project_name;
        callTime = pr.call_time || callTime;
      }
    }
    if (!projectName) return jsonResponse({ status: "error", message: "กรุณาระบุชื่อโปรเจกต์/กองถ่าย" });

    const token = `LOC-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const expireAt = new Date(Date.now() + 60 * 1000).toISOString();
    const gps = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    const leaderDisplay = `${formatEmpDisplayName(emp.name, emp.nickname)} [${emp.empId || emp.emp_id}]`;

    await sb.from("qr_tokens").insert({
      token,
      expire_at: expireAt,
      branch: projectName,
      work_type: "On Location",
      qr_mode: qrMode,
      project_name: projectName,
      project_start_time: callTime,
      created_by: leaderDisplay,
      gps
    });

    if (p.notifyAdmins !== false && p.isFirstGenerate !== false) {
      const adminIds = await getAdminLineUserIds();
      if (adminIds.length > 0) {
        sendLineMulticast(adminIds, [{
          type: "text",
          text: `🎬 เปิด QR ออกกอง (${qrMode})\nโปรเจกต์: ${projectName}\nเวลานัด: ${callTime} น.\nProject Leader: ${leaderDisplay}\nพิกัด: ${gps}`
        }]).catch(() => {});
      }
    }

    return jsonResponse({
      status: "success",
      token,
      projectName,
      callTime,
      qrMode,
      expiresIn: 60,
      maxRadiusMeters: 100,
      createdBy: leaderDisplay
    });
  }

  if (action === "leaderSelfCheckin") {
    const uid = String(p.userId || "").trim();
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (isNaN(lat) || isNaN(lng)) {
      return jsonResponse({ status: "error", message: "กรุณาเปิด GPS ก่อนลงเวลาเข้า-ออกกอง" });
    }
    const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", uid).maybeSingle();
    if (!emp || !isActiveStatus(emp.status)) {
      return jsonResponse({ status: "error", message: "ไม่พบข้อมูลพนักงาน" });
    }

    const type = String(p.type || p.qrMode || "เข้างาน").trim() === "ออกงาน" ? "ออกงาน" : "เข้างาน";
    const projectName = String(p.projectName || "On Location").trim();
    const callTime = String(p.callTime || "10:00").trim();
    const biz = getBusinessDateInfo();
    const gpsNote = `[Leader-QR] ${lat.toFixed(6)}, ${lng.toFixed(6)}`;

    const { data: existing } = await sb
      .from("attendance_logs")
      .select("*")
      .eq("business_date", biz.businessDateIso)
      .eq("emp_id", emp.emp_id)
      .maybeSingle();

    if (type === "เข้างาน") {
      if (existing?.check_in) return jsonResponse({ status: "error", message: `คุณเช็กอินแล้วเวลา ${existing.check_in}` });
      const m = evaluateCheckinMetrics(biz.timeStr, callTime);
      await sb.from("attendance_logs").upsert({
        business_date: biz.businessDateIso,
        emp_id: emp.emp_id,
        name: emp.name,
        work_type: "On Location",
        project_name: projectName,
        check_in: biz.timeStr,
        status: m.status,
        late_minutes: m.lateMinutes,
        is_early_bird: m.isEarlyBird,
        location_note: gpsNote,
        updated_at: new Date().toISOString()
      }, { onConflict: "business_date,emp_id" });
      return jsonResponse({ status: "success", type, time: biz.timeStr, message: `Leader เช็กอินเข้ากอง "${projectName}" สำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น.` });
    } else {
      if (existing?.check_out) return jsonResponse({ status: "error", message: `คุณเช็กเอาต์แล้วเวลา ${existing.check_out}` });
      const out = evaluateCheckoutMetrics(biz.timeStr);
      await sb.from("attendance_logs").upsert({
        business_date: biz.businessDateIso,
        emp_id: emp.emp_id,
        name: emp.name,
        work_type: existing?.work_type || "On Location",
        project_name: existing?.project_name || projectName,
        check_in: existing?.check_in || null,
        check_out: biz.timeStr,
        status: existing?.status || (existing?.check_in ? out.checkoutStatus : "Missing Check-in"),
        late_minutes: existing?.late_minutes || 0,
        is_early_bird: existing?.is_early_bird || false,
        is_extra_effort: out.isExtraEffort,
        location_note: [existing?.location_note, gpsNote].filter(Boolean).join(" | "),
        updated_at: new Date().toISOString()
      }, { onConflict: "business_date,emp_id" });
      return jsonResponse({ status: "success", type, time: biz.timeStr, message: `Leader เช็กเอาต์เลิกกองสำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น.` });
    }
  }

  return null;
}
