// MESATI Smart HR — Automated Daily Reminders Edge Function (`/functions/v1/cron-reminders`)
// Invoked by pg_cron at 13:01 ICT (Mon-Fri) and 21:00 ICT (Daily), protected by CRON_SECRET.

import {
  corsHeaders,
  getBusinessDateInfo,
  getHolidayMaps,
  getSupabaseAdmin,
  isActiveStatus,
  jsonResponse,
  timingSafeEqual
} from "../_shared/supabase.ts";
import { buildMissingCheckinSmartCard, buildMissingCheckoutSmartCard, sendLineMulticast } from "../_shared/line.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const configuredSecret = String(Deno.env.get("CRON_SECRET") || "").trim();
  if (configuredSecret) {
    const provided = req.headers.get("x-cron-secret") || new URL(req.url).searchParams.get("secret") || "";
    if (!provided || !timingSafeEqual(provided, configuredSecret)) {
      return jsonResponse({ status: "error", message: "Unauthorized cron call" }, 401);
    }
  }

  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const slot = String(body.slot || new URL(req.url).searchParams.get("slot") || "").trim();
  if (slot !== "1301" && slot !== "2100") {
    return jsonResponse({ status: "error", message: "Invalid slot (use '1301' or '2100')" }, 400);
  }

  const sb = getSupabaseAdmin();
  const biz = getBusinessDateInfo();

  // Idempotency check via reminder_runs
  const { data: already } = await sb.from("reminder_runs").select("sent_count").eq("run_date", biz.businessDateIso).eq("slot", slot).maybeSingle();
  if (already) {
    return jsonResponse({ status: "skipped", reason: "already_sent", runDate: biz.businessDateIso, slot, previousCount: already.sent_count });
  }

  let targets: string[] = [];
  if (slot === "1301") {
    const holInfo = await getHolidayMaps();
    if (biz.dayOfWeek === 0 || biz.dayOfWeek === 6 || holInfo.dayOffMap[biz.businessDateIso]) {
      await sb.from("reminder_runs").insert({ run_date: biz.businessDateIso, slot, sent_count: 0 });
      return jsonResponse({ status: "success", slot, sentCount: 0, message: "Holiday/Weekend — skipped 13:01 reminder" });
    }
    const [{ data: emps }, { data: logs }, { data: leaves }] = await Promise.all([
      sb.from("employees").select("emp_id, line_user_id, status").not("line_user_id", "is", null),
      sb.from("attendance_logs").select("emp_id").eq("business_date", biz.businessDateIso),
      sb.from("requests").select("emp_id, reason").eq("request_category", "LEAVE").in("status", ["Approved", "อนุมัติ"]).lte("start_date", biz.businessDateIso).gte("end_date", biz.businessDateIso)
    ]);
    const hasLog = new Set((logs || []).map((l) => String(l.emp_id).toUpperCase()));
    // Skip full-day & morning leave, NEVER skip afternoon leave ("ครึ่งวันบ่าย")
    const skipLeave = new Set((leaves || []).filter((l) => !String(l.reason || "").includes("ครึ่งวันบ่าย")).map((l) => String(l.emp_id).toUpperCase()));
    targets = (emps || [])
      .filter((e) => isActiveStatus(e.status) && !hasLog.has(String(e.emp_id).toUpperCase()) && !skipLeave.has(String(e.emp_id).toUpperCase()))
      .map((e) => String(e.line_user_id));
  } else {
    const [{ data: emps }, { data: logs }] = await Promise.all([
      sb.from("employees").select("emp_id, line_user_id, status").not("line_user_id", "is", null),
      sb.from("attendance_logs").select("emp_id").eq("business_date", biz.businessDateIso).not("check_in", "is", null).is("check_out", null)
    ]);
    const missingOut = new Set((logs || []).map((l) => String(l.emp_id).toUpperCase()));
    targets = (emps || [])
      .filter((e) => isActiveStatus(e.status) && missingOut.has(String(e.emp_id).toUpperCase()))
      .map((e) => String(e.line_user_id));
  }

  const card = slot === "1301" ? buildMissingCheckinSmartCard() : buildMissingCheckoutSmartCard();
  const sentCount = targets.length > 0 ? await sendLineMulticast(targets, [card]) : 0;
  await sb.from("reminder_runs").insert({ run_date: biz.businessDateIso, slot, sent_count: sentCount });

  return jsonResponse({ status: "success", runDate: biz.businessDateIso, slot, targetCount: targets.length, sentCount });
});
