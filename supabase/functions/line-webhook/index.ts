// MESATI Smart HR — Supabase Edge Function: LINE OA Webhook (`/functions/v1/line-webhook`)
// Features real HMAC-SHA256 `X-Line-Signature` verification & low-latency responses.

import { corsHeaders, getSupabaseAdmin, jsonResponse, resolveRoleTier } from "../_shared/supabase.ts";
import { getLiffUrl, sendLinePush, sendLineReplyWithPushFallback, verifyLineSignature } from "../_shared/line.ts";

function parsePostback(data: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of String(data || "").split("&")) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    try {
      out[decodeURIComponent(pair.slice(0, idx))] = decodeURIComponent(pair.slice(idx + 1));
    } catch {
      out[pair.slice(0, idx)] = pair.slice(idx + 1);
    }
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ status: "ok", service: "mesati-line-webhook" });

  const rawBody = await req.text();
  const sig = req.headers.get("x-line-signature") || "";
  const validSig = await verifyLineSignature(rawBody, sig);
  if (!validSig) {
    return jsonResponse({ status: "error", message: "Invalid X-Line-Signature" }, 401);
  }

  let body: { events?: Array<Record<string, unknown>> } = {};
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ status: "error", message: "Invalid JSON" }, 400);
  }

  const sb = getSupabaseAdmin();
  const events = Array.isArray(body.events) ? body.events : [];

  for (const ev of events) {
    try {
      const replyToken = String(ev.replyToken || "");
      const source = (ev.source || {}) as { userId?: string };
      const userId = String(source.userId || "");
      if (!userId) continue;

      if (ev.type === "follow") {
        await sendLineReplyWithPushFallback(replyToken, userId, [{
          type: "text",
          text: `ยินดีต้อนรับสู่ MESATI Smart HR (DEV) 👋\nกดลิงก์เพื่อผูกบัญชีพนักงานและเริ่มลงเวลา:\n${getLiffUrl("")}`
        }]);
        continue;
      }

      if (ev.type === "postback") {
        const pbData = String(((ev.postback || {}) as { data?: string }).data || "");
        const pb = parsePostback(pbData);
        const act = String(pb.action || "").toLowerCase();

        if (act === "wfh") {
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `🏠 เมนู WFH:\nเปิดหน้าลงเวลา / ขออนุญาต WFH ได้ที่นี่:\n${getLiffUrl("wfh")}`
          }]);
        } else if (act === "leave_request") {
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `🗓️ ยื่นใบลาออนไลน์:\n${getLiffUrl("leave")}`
          }]);
        } else if (act === "correction") {
          await sendLineReplyWithPushFallback(replyToken, userId, [{
            type: "text",
            text: `🛠️ แจ้งลืมลงเวลา / ขอแก้ไขเวลา:\n${getLiffUrl("correction")}`
          }]);
        } else if (
          act === "admin_approve_leave" ||
          act === "admin_reject_leave" ||
          act === "admin_approve_corr" ||
          act === "admin_reject_corr"
        ) {
          const { data: adminEmp } = await sb.from("employees").select("emp_id, name, role, status").eq("line_user_id", userId).maybeSingle();
          const tier = adminEmp ? resolveRoleTier(adminEmp.role) : "EMPLOYEE";
          if (!adminEmp || (tier !== "SUPER_ADMIN" && tier !== "HR")) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: "⛔ เฉพาะผู้ดูแลระบบ (Admin / HR) เท่านั้นที่สามารถอนุมัติคำขอได้" }]);
            continue;
          }
          const reqId = String(pb.leaveId || pb.reqId || "").trim();
          const nextStatus = act.includes("approve") ? "Approved" : "Rejected";
          const { data: reqRow } = await sb.from("requests").select("*").eq("req_id", reqId).maybeSingle();
          if (!reqRow) {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `ไม่พบคำร้อง #${reqId}` }]);
            continue;
          }
          if (reqRow.status !== "Pending" && reqRow.status !== "รออนุมัติ") {
            await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `⚠️ คำร้อง #${reqId} ถูกดำเนินการไปแล้ว (${reqRow.status})` }]);
            continue;
          }
          await sb.from("requests").update({
            status: nextStatus,
            approved_by: `${adminEmp.name} (${adminEmp.emp_id})`,
            approved_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }).eq("req_id", reqId);

          const stTh = nextStatus === "Approved" ? "อนุมัติแล้ว ✅" : "ไม่อนุมัติ ❌";
          await sendLineReplyWithPushFallback(replyToken, userId, [{ type: "text", text: `ดำเนินการคำร้อง #${reqId} → ${stTh}` }]);
          if (reqRow.line_user_id) {
            await sendLinePush(reqRow.line_user_id, [{
              type: "text",
              text: `📢 แจ้งผลคำร้อง #${reqId} (${reqRow.req_type})\nสถานะ: ${stTh}\nผู้พิจารณา: ${adminEmp.name}`
            }]);
          }
        }
      }
    } catch (err) {
      console.error("line-webhook event error:", err);
    }
  }

  return jsonResponse({ status: "ok" });
});
