// MESATI Smart HR — Full LINE OA Webhook Edge Function (`/functions/v1/line-webhook`)
// Features: Real HMAC-SHA256 X-Line-Signature, persistent chat_states, all 6 Rich Menu Smart Cards,
// Thai Date/Time Parser, Admin Approval Postbacks, and Pending Queue ("รายการรออนุมัติ").

import {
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
  isActiveStatus,
  jsonResponse,
  parseThaiDateAndTimes,
  resolveRoleTier
} from "../_shared/supabase.ts";
import {
  buildApprovalFlexCard,
  buildCorrectionSmartCard,
  buildEmployeeReceiptCard,
  buildLeaveRequestSmartCard,
  buildUnregisteredGuardCard,
  buildWfhSmartCard,
  getLiffUrl,
  makeCancelQuickReply,
  sendLineMulticast,
  sendLinePush,
  sendLineReplyWithPushFallback,
  verifyLineSignature
} from "../_shared/line.ts";

function parsePostback(data: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of String(data || "").split("&")) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    try { out[decodeURIComponent(pair.slice(0, idx))] = decodeURIComponent(pair.slice(idx + 1)); }
    catch { out[pair.slice(0, idx)] = pair.slice(idx + 1); }
  }
  return out;
}

async function getChatState(userId: string): Promise<{ mode: string; payload: Record<string, unknown> } | null> {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("chat_states").select("mode, payload, expires_at").eq("line_user_id", userId).maybeSingle();
  if (!data || new Date(data.expires_at).getTime() < Date.now()) return null;
  return { mode: data.mode, payload: (data.payload || {}) as Record<string, unknown> };
}

async function setChatState(userId: string, mode: string | null, payload: Record<string, unknown> = {}) {
  const sb = getSupabaseAdmin();
  if (!mode) {
    await sb.from("chat_states").delete().eq("line_user_id", userId);
    return;
  }
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await sb.from("chat_states").upsert({ line_user_id: userId, mode, payload, expires_at: expiresAt, updated_at: new Date().toISOString() }, { onConflict: "line_user_id" });
}

async function requireActiveEmployee(userId: string, replyToken: string) {
  const sb = getSupabaseAdmin();
  const { data: emp } = await sb.from("employees").select("*").eq("line_user_id", userId).maybeSingle();
  if (!emp) {
    await sendLineReplyWithPushFallback(replyToken, userId, [buildUnregisteredGuardCard()]);
    return null;
  }
  if (!isActiveStatus(emp.status)) {
    await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "⛔ บัญชีพนักงานของคุณถูกระงับหรือพ้นสภาพแล้ว กรุณาติดต่อฝ่ายบุคคลครับ" }]);
    return null;
  }
  return emp;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ status: "ok", service: "mesati-line-webhook-v2" });

  const rawBody = await req.text();
  const sig = req.headers.get("x-line-signature") || "";
  if (!(await verifyLineSignature(rawBody, sig))) {
    return jsonResponse({ status: "error", message: "Invalid X-Line-Signature" }, 401);
  }

  let body: { events?: Array<Record<string, unknown>> } = {};
  try { body = JSON.parse(rawBody); } catch { return jsonResponse({ status: "error", message: "Invalid JSON" }, 400); }

  const sb = getSupabaseAdmin();
  const events = Array.isArray(body.events) ? body.events : [];

  for (const ev of events) {
    try {
      const replyToken = String(ev.replyToken || "");
      const userId = String(((ev.source || {}) as { userId?: string }).userId || "");
      if (!userId) continue;

      if (ev.type === "follow") {
        await sendLineReplyWithPushFallback(replyToken, userId, [buildUnregisteredGuardCard("ยินดีต้อนรับสู่ MESATI Smart HR 👋")]);
        continue;
      }

      // 1. Postbacks
      if (ev.type === "postback") {
        const pb = parsePostback(String(((ev.postback || {}) as { data?: string }).data || ""));
        const act = String(pb.action || "").toLowerCase();

        if (act === "wfh") { await sendLineReplyWithPushFallback(replyToken, userId, [buildWfhSmartCard()]); continue; }
        if (act === "leave_request") { await sendLineReplyWithPushFallback(replyToken, userId, [buildLeaveRequestSmartCard()]); continue; }
        if (act === "correction") { await sendLineReplyWithPushFallback(replyToken, userId, [buildCorrectionSmartCard()]); continue; }
        if (act === "still_working") {
          await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "💪 รับทราบครับ! เมื่อเลิกงานแล้วอย่าลืมกดเช็กเอาต์นะครับ" }]);
          continue;
        }
        if (act === "leave_balance") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          const [settings, holInfo] = await Promise.all([getSettingMap(), getHolidayMaps()]);
          const now = getBangkokParts();
          const { quota, baseQuota } = await computeEmployeeLeaveQuota(emp, now.yyyy, holInfo.dayOffSet, settings.leave_rules || {});
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `📊 วันลาคงเหลือปี ${now.yyyy + 543} (${formatEmpDisplayName(emp.name, emp.nickname)})\n• ลากิจ: ${quota["ลากิจ"]} / ${baseQuota["ลากิจ"]} วัน\n• ลาป่วย: ${quota["ลาป่วย"]} / ${baseQuota["ลาป่วย"]} วัน\n• ลาพักร้อน: ${quota["ลาพักร้อน"]} / ${baseQuota["ลาพักร้อน"]} วัน\nดูรายละเอียด: ${getLiffUrl("leave")}`
          }]);
          continue;
        }
        if (act === "my_attendance") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          const ym = getBangkokParts().yearMonth;
          const { data: s } = await sb.from("monthly_summary").select("*").eq("emp_id", emp.emp_id).eq("year_month", ym).maybeSingle();
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `📅 สถิติการทำงานเดือน ${ym} (${formatEmpDisplayName(emp.name, emp.nickname)})\n• วันทำงาน: ${s?.working_days || 0} วัน\n• Early Bird: ${s?.early_bird_count || 0} ครั้ง\n• มาสาย: ${s?.late_count || 0} ครั้ง (${s?.total_late_mins || 0} นาที)\n• Extra Effort: ${s?.extra_effort_count || 0} ครั้ง`
          }]);
          continue;
        }
        if (act === "wfh_checkin_loc") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          await setChatState(userId, "AWAIT_WFH_LOCATION");
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: "📍 กรุณากดปุ่มด้านล่างเพื่อแชร์ตำแหน่งที่ตั้ง (Location) สำหรับลงเวลา WFH Check-in ครับ",
            quickReply: makeCancelQuickReply([{ type: "action", action: { type: "location", label: "📍 ส่ง Location ที่ทำงาน" } }])
          }]);
          continue;
        }
        if (act === "wfh_checkout") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          const biz = getBusinessDateInfo();
          const { data: ex } = await sb.from("attendance_logs").select("*").eq("business_date", biz.businessDateIso).eq("emp_id", emp.emp_id).maybeSingle();
          if (ex?.check_out) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `⚠️ วันนี้คุณเช็กเอาต์ไปแล้วเวลา ${ex.check_out}` }]);
            continue;
          }
          const out = evaluateCheckoutMetrics(biz.timeStr);
          await sb.from("attendance_logs").upsert({
            business_date: biz.businessDateIso, emp_id: emp.emp_id, name: emp.name,
            work_type: ex?.work_type || "WFH", project_name: ex?.project_name || "WFH",
            check_in: ex?.check_in || null, check_out: biz.timeStr,
            status: ex?.status || (ex?.check_in ? out.checkoutStatus : "Missing Check-in"),
            is_extra_effort: out.isExtraEffort, updated_at: new Date().toISOString()
          }, { onConflict: "business_date,emp_id" });
          await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `✅ WFH Check-out สำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น. (${out.checkoutStatus})` }]);
          continue;
        }
        if (act === "wfh_request") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          await setChatState(userId, "AWAIT_WFH_REASON");
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: "🏠 ขออนุญาต WFH\nกรุณาพิมพ์ วันที่ และ เหตุผลที่ขอ WFH ส่งเข้ามาในแชทนี้ได้เลยครับ\n(เช่น: พรุ่งนี้ ทำงานอยู่บ้าน เคลียร์ตัดต่อ)",
            quickReply: makeCancelQuickReply()
          }]);
          continue;
        }
        if (act === "corr_missing_in" || act === "corr_missing_out" || act === "corr_edit") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          const reqType = act === "corr_missing_in" ? "แจ้งลืมเช็กอิน" : act === "corr_missing_out" ? "แจ้งลืมเช็กเอาต์" : "ขอแก้ไขข้อมูลย้อนหลัง";
          await setChatState(userId, "AWAIT_CORR_TEXT", { reqType });
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `🛠️ ${reqType}\nกรุณาพิมพ์ วันที่ เวลาจริง และเหตุผล ส่งมาในแชทนี้ได้เลยครับ\n(เช่น: วันนี้ 9 โมงครึ่ง ลืมสแกนตอนเช้า หรือ 29/11/2569 10:00 - 18:00 ลืมสแกน)`,
            quickReply: makeCancelQuickReply()
          }]);
          continue;
        }

        // Admin Approval Postbacks
        if (
          act === "admin_approve_leave" || act === "admin_reject_leave" ||
          act === "admin_cancel_leave" || act === "admin_deny_cancel_leave" ||
          act === "admin_approve_corr" || act === "admin_reject_corr"
        ) {
          const { data: adminEmp } = await sb.from("employees").select("emp_id, name, role, status").eq("line_user_id", userId).maybeSingle();
          const tier = adminEmp ? resolveRoleTier(adminEmp.role) : "EMPLOYEE";
          if (!adminEmp || !isActiveStatus(adminEmp.status) || (tier !== "SUPER_ADMIN" && tier !== "HR")) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "⛔ เฉพาะผู้ดูแลระบบ (Admin / HR) เท่านั้นที่สามารถอนุมัติคำขอได้" }]);
            continue;
          }
          const reqId = String(pb.leaveId || pb.reqId || "").trim();
          const nextStatus =
            act === "admin_cancel_leave" ? "Cancelled" :
            act === "admin_deny_cancel_leave" ? "Approved" :
            act.includes("approve") ? "Approved" : "Rejected";
          const { data: reqRow } = await sb.from("requests").select("*").eq("req_id", reqId).maybeSingle();
          if (!reqRow) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `ไม่พบคำร้อง #${reqId}` }]);
            continue;
          }
          const canUpdate = reqRow.status === "Pending" || reqRow.status === "รออนุมัติ" || (reqRow.status === "CancelRequested" && (nextStatus === "Cancelled" || nextStatus === "Approved"));
          if (!canUpdate) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `⚠️ คำร้อง #${reqId} ถูกดำเนินการไปแล้ว (${reqRow.status})` }]);
            continue;
          }
          await sb.from("requests").update({
            status: nextStatus, approved_by: `${adminEmp.name} (${adminEmp.emp_id})`,
            approved_at: new Date().toISOString(), updated_at: new Date().toISOString()
          }).eq("req_id", reqId);

          if (reqRow.request_category === "LEAVE" && nextStatus === "Cancelled" && reqRow.start_date) {
            await sb.from("attendance_logs").delete().eq("emp_id", reqRow.emp_id).eq("status", "Leave").is("check_in", null).is("check_out", null).gte("business_date", reqRow.start_date).lte("business_date", reqRow.end_date || reqRow.start_date);
          }

          const stTh = nextStatus === "Approved" ? "อนุมัติแล้ว ✅" : nextStatus === "Cancelled" ? "ยกเลิกแล้ว" : "ไม่อนุมัติ ❌";
          await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `ดำเนินการคำร้อง #${reqId} → ${stTh}` }]);
          if (reqRow.line_user_id) {
            await sendLinePush(reqRow.line_user_id, [{
              type: "text",
              text: `📢 แจ้งผลคำร้อง #${reqId} (${reqRow.req_type})\nสถานะ: ${stTh}\nผู้พิจารณา: ${adminEmp.name}`
            }]);
          }
        }
        continue;
      }

      // 2. Location message (strictly requires active AWAIT_WFH_LOCATION state)
      const msg = (ev.message || {}) as Record<string, unknown>;
      if (ev.type === "message" && msg.type === "location") {
        const st = await getChatState(userId);
        if (!st || st.mode !== "AWAIT_WFH_LOCATION") {
          await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "📍 หากต้องการลงเวลา WFH Check-in กรุณากดเมนู WFH → 'WFH Check-in + Location' ก่อนแชร์ตำแหน่งนะครับ" }]);
          continue;
        }
        await setChatState(userId, null);
        const emp = await requireActiveEmployee(userId, replyToken);
        if (!emp) continue;
        const biz = getBusinessDateInfo();
        const m = evaluateCheckinMetrics(biz.timeStr);
        const locNote = [msg.title, msg.address, `${msg.latitude},${msg.longitude}`].filter(Boolean).join(" — ");
        await sb.from("attendance_logs").upsert({
          business_date: biz.businessDateIso, emp_id: emp.emp_id, name: emp.name,
          work_type: "WFH", project_name: "WFH", check_in: biz.timeStr, status: m.status,
          late_minutes: m.lateMinutes, is_early_bird: m.isEarlyBird, location_note: locNote, updated_at: new Date().toISOString()
        }, { onConflict: "business_date,emp_id" });
        await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `✅ WFH Check-in สำเร็จ เวลา ${biz.timeStr.slice(0, 5)} น. (${m.status})` }]);
        continue;
      }

      // 3. Text messages
      if (ev.type === "message" && msg.type === "text") {
        const text = String(msg.text || "").trim();
        const lower = text.toLowerCase();

        if (lower === "ยกเลิก" || lower === "cancel" || lower === "ออก") {
          const cur = await getChatState(userId);
          await setChatState(userId, null);
          await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: cur ? "✅ ยกเลิกรายการที่กำลังทำอยู่เรียบร้อยแล้วครับ" : "ไม่มีรายการที่กำลังดำเนินการอยู่ครับ" }]);
          continue;
        }

        // Check active state BEFORE menu keywords
        const st = await getChatState(userId);
        if (st && (st.mode === "AWAIT_WFH_REASON" || st.mode === "AWAIT_CORR_TEXT")) {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) { await setChatState(userId, null); continue; }
          const parsed = parseThaiDateAndTimes(text);
          if (st.mode === "AWAIT_CORR_TEXT" && !parsed.targetTime) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{
              type: "text",
              text: "⏰ ไม่พบเวลาในข้อความครับ กรุณาพิมพ์เวลาจริงอีกครั้งพร้อมเหตุผล\nตัวอย่าง: วันนี้ 09:45 ลืมสแกนตอนเช้า",
              quickReply: makeCancelQuickReply()
            }]);
            continue;
          }
          await setChatState(userId, null);
          const isWfh = st.mode === "AWAIT_WFH_REASON";
          const reqType = isWfh ? "ขออนุญาต WFH" : String(st.payload.reqType || "ขอแก้ไขเวลา");
          const reqId = `CR-${emp.emp_id}-${Date.now().toString().slice(-6)}`;
          const targetTime = parsed.targetTime || "10:00 - 18:00";
          await sb.from("requests").insert({
            req_id: reqId, request_category: isWfh ? "WFH" : "CORRECTION", emp_id: emp.emp_id, line_user_id: userId,
            emp_name: emp.name, req_type: reqType, start_date: parsed.dateIso, end_date: parsed.dateIso,
            target_time: targetTime, work_type: isWfh ? "WFH" : "Office", reason: text, status: "Pending"
          });
          const receipt = buildEmployeeReceiptCard({
            title: isWfh ? "ส่งคำขอ WFH แล้ว" : "ส่งคำร้องแก้ไขเวลาแล้ว",
            reqId, reqType, dateText: formatThaiFullDate(parsed.dateIso), reason: text,
            liffPage: isWfh ? "wfh" : "correction"
          });
          await sendLineReplyWithPushFallback(replyToken, userId, [receipt]);
          const adminIds = await getAdminLineUserIds();
          const adminCard = buildApprovalFlexCard({
            title: isWfh ? "New WFH Request" : "Attendance Correction", status: "Pending",
            rows: [
              { label: "เลขที่คำขอ", value: `#${reqId}` },
              { label: "พนักงาน", value: `${formatEmpDisplayName(emp.name, emp.nickname)} [${emp.emp_id}]` },
              { label: "ประเภท", value: reqType },
              { label: "วันที่", value: formatThaiFullDate(parsed.dateIso) },
              { label: "เวลา", value: `${targetTime} น.` },
              { label: "เหตุผล", value: text }
            ],
            approveData: `action=admin_approve_corr&reqId=${encodeURIComponent(reqId)}`,
            rejectData: `action=admin_reject_corr&reqId=${encodeURIComponent(reqId)}`
          });
          await sendLineMulticast(adminIds, [adminCard]);
          continue;
        }

        // Admin pending queue command
        if (lower === "รายการรออนุมัติ" || lower === "รออนุมัติ" || lower === "pending") {
          const { data: adminEmp } = await sb.from("employees").select("role, status").eq("line_user_id", userId).maybeSingle();
          const tier = adminEmp ? resolveRoleTier(adminEmp.role) : "EMPLOYEE";
          if (!adminEmp || !isActiveStatus(adminEmp.status) || (tier !== "SUPER_ADMIN" && tier !== "HR")) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "⛔ คำสั่งนี้สำหรับผู้ดูแลระบบ (Admin / HR) เท่านั้นครับ" }]);
            continue;
          }
          const { data: pending } = await sb.from("requests").select("*").in("status", ["Pending", "รออนุมัติ", "CancelRequested"]).order("created_at", { ascending: false }).limit(20);
          if (!pending || pending.length === 0) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "✅ ไม่มีคำขอที่รออนุมัติค้างอยู่ในขณะนี้ครับ" }]);
            continue;
          }
          const cards = pending.slice(0, pending.length > 5 ? 4 : 5).map((r) => {
            const isLeave = r.request_category === "LEAVE";
            const isCancel = r.status === "CancelRequested";
            return buildApprovalFlexCard({
              title: isCancel ? "Leave Cancel Request" : isLeave ? "New Leave Request" : "Attendance Correction",
              status: r.status,
              rows: [
                { label: "เลขที่คำขอ", value: `#${r.req_id}` },
                { label: "พนักงาน", value: `${r.emp_name} [${r.emp_id}]` },
                { label: "ประเภท", value: r.req_type },
                { label: "วันที่", value: formatThaiFullDate(r.start_date, r.end_date) },
                { label: "เหตุผล", value: r.reason || "-" }
              ],
              approveData: isCancel ? `action=admin_cancel_leave&leaveId=${encodeURIComponent(r.req_id)}` : isLeave ? `action=admin_approve_leave&leaveId=${encodeURIComponent(r.req_id)}` : `action=admin_approve_corr&reqId=${encodeURIComponent(r.req_id)}`,
              rejectData: isCancel ? `action=admin_deny_cancel_leave&leaveId=${encodeURIComponent(r.req_id)}` : isLeave ? `action=admin_reject_leave&leaveId=${encodeURIComponent(r.req_id)}` : `action=admin_reject_corr&reqId=${encodeURIComponent(r.req_id)}`
            });
          });
          const outMsgs: unknown[] = [...cards];
          if (pending.length > 5) {
            outMsgs.push({ type: "text", text: `📋 และยังมีคำขอรออนุมัติอีก ${pending.length - 4} รายการ\nดูทั้งหมดได้ที่ Admin Dashboard:\n${getLiffUrl("admin")}` });
          }
          await sendLineReplyWithPushFallback(replyToken, userId, outMsgs);
          continue;
        }

        // Text keyword shortcuts (same features as Rich Menu / Postback actions)
        if (lower.includes("เช็กสิทธิ์วันลา") || lower.includes("เช็คสิทธิ์วันลา") || lower.includes("วันลาคงเหลือ") || lower === "leave balance" || lower === "สิทธิ์วันลา") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          const [settings, holInfo] = await Promise.all([getSettingMap(), getHolidayMaps()]);
          const now = getBangkokParts();
          const { quota, baseQuota } = await computeEmployeeLeaveQuota(emp, now.yyyy, holInfo.dayOffSet, settings.leave_rules || {});
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `📊 วันลาคงเหลือปี ${now.yyyy + 543} (${formatEmpDisplayName(emp.name, emp.nickname)})\n• ลากิจ: ${quota["ลากิจ"]} / ${baseQuota["ลากิจ"]} วัน\n• ลาป่วย: ${quota["ลาป่วย"]} / ${baseQuota["ลาป่วย"]} วัน\n• ลาพักร้อน: ${quota["ลาพักร้อน"]} / ${baseQuota["ลาพักร้อน"]} วัน\nดูรายละเอียด: ${getLiffUrl("leave")}`
          }]);
          continue;
        }
        if (lower.includes("สถิติ") || lower.includes("เช็กเวลา") || lower.includes("เช็คเวลา") || lower === "my attendance") {
          const emp = await requireActiveEmployee(userId, replyToken);
          if (!emp) continue;
          const ym = getBangkokParts().yearMonth;
          const { data: s } = await sb.from("monthly_summary").select("*").eq("emp_id", emp.emp_id).eq("year_month", ym).maybeSingle();
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `📅 สถิติการทำงานเดือน ${ym} (${formatEmpDisplayName(emp.name, emp.nickname)})\n• วันทำงาน: ${s?.working_days || 0} วัน\n• Early Bird: ${s?.early_bird_count || 0} ครั้ง\n• มาสาย: ${s?.late_count || 0} ครั้ง (${s?.total_late_mins || 0} นาที)\n• Extra Effort: ${s?.extra_effort_count || 0} ครั้ง`
          }]);
          continue;
        }
        if (lower === "wfh" || lower.includes("work from home")) {
          await sendLineReplyWithPushFallback(replyToken, userId, [buildWfhSmartCard()]);
          continue;
        }
        if (lower === "ลางาน" || lower === "ขอลา" || lower === "ยื่นใบลา" || lower === "leave") {
          await sendLineReplyWithPushFallback(replyToken, userId, [buildLeaveRequestSmartCard()]);
          continue;
        }
        if (lower === "แจ้งลืม" || lower === "แก้ไขเวลา" || lower === "ขอแก้ไขเวลา" || lower === "correction") {
          await sendLineReplyWithPushFallback(replyToken, userId, [buildCorrectionSmartCard()]);
          continue;
        }
      }
    } catch (err) {
      console.error("line-webhook event error:", err);
    }
  }

  return jsonResponse({ status: "ok" });
});
