// Shared Supabase client, auth, crypto, timezone, schedule, Thai parser, storage & payroll helpers
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-line-signature, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
  });
}

let cachedClient: SupabaseClient | null = null;
export function getSupabaseAdmin(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY secret");
  }
  cachedClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return cachedClient;
}

// ----------------------------------------------------------------------------
// Timezone (Asia/Bangkok UTC+7) & Cross-Midnight Business Date Helpers
// ----------------------------------------------------------------------------
export function getBangkokParts(dateObj = new Date()) {
  const bkkMs = dateObj.getTime() + 7 * 3600 * 1000;
  const d = new Date(bkkMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const hh = d.getUTCHours();
  const mi = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  return {
    yyyy,
    mm,
    dd,
    hh,
    isoDate: `${yyyy}-${mm}-${dd}`,
    yearMonth: `${yyyy}-${mm}`,
    timeStr: `${pad(hh)}:${mi}:${ss}`,
    dayOfWeek: d.getUTCDay() // 0=Sun..6=Sat
  };
}

export function getBusinessDateInfo(dateObj = new Date()) {
  const nowParts = getBangkokParts(dateObj);
  const effDate = nowParts.hh >= 0 && nowParts.hh < 3
    ? new Date(dateObj.getTime() - 24 * 3600 * 1000)
    : dateObj;
  const effParts = getBangkokParts(effDate);
  return {
    businessDateIso: effParts.isoDate,
    yearMonth: effParts.yearMonth,
    timeStr: nowParts.timeStr,
    dayOfWeek: effParts.dayOfWeek
  };
}

export function formatThaiFullDate(startIso: string, endIso?: string): string {
  const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const fmt = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    if (!m) return iso || "-";
    return `${parseInt(m[3], 10)} ${months[parseInt(m[2], 10) - 1] || m[2]} ${parseInt(m[1], 10) + 543}`;
  };
  if (!endIso || startIso === endIso) return fmt(startIso);
  return `${fmt(startIso)} – ${fmt(endIso)}`;
}

// ----------------------------------------------------------------------------
// Smart Thai Date & Time Parser (pure UTC+7, strips dates before parsing times)
// ----------------------------------------------------------------------------
export function parseThaiDateAndTimes(text: string, nowDate = new Date()) {
  const raw = String(text || "").trim();
  const bkkNow = new Date(nowDate.getTime() + 7 * 3600 * 1000);
  const toIso = (y: number, m: number, d: number) =>
    `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const shiftDays = (delta: number) => {
    const dt = new Date(Date.UTC(bkkNow.getUTCFullYear(), bkkNow.getUTCMonth(), bkkNow.getUTCDate() + delta));
    return toIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  };

  let dateIso = shiftDays(0);
  let dateMatched = false;
  let working = raw;

  const thaiMonthsMap: Record<string, number> = {
    "ม.ค.": 1, "ม.ค": 1, "มกราคม": 1, "มกรา": 1,
    "ก.พ.": 2, "ก.พ": 2, "กุมภาพันธ์": 2, "กุมภา": 2,
    "มี.ค.": 3, "มี.ค": 3, "มีนาคม": 3, "มีนา": 3,
    "เม.ย.": 4, "เม.ย": 4, "เมษายน": 4, "เมษา": 4,
    "พ.ค.": 5, "พ.ค": 5, "พฤษภาคม": 5, "พฤษภา": 5,
    "มิ.ย.": 6, "มิ.ย": 6, "มิถุนายน": 6, "มิถุนา": 6,
    "ก.ค.": 7, "ก.ค": 7, "กรกฎาคม": 7, "กรกฎา": 7,
    "ส.ค.": 8, "ส.ค": 8, "สิงหาคม": 8, "สิงหา": 8,
    "ก.ย.": 9, "ก.ย": 9, "กันยายน": 9, "กันยา": 9,
    "ต.ค.": 10, "ต.ค": 10, "ตุลาคม": 10, "ตุลา": 10,
    "พ.ย.": 11, "พ.ย": 11, "พฤศจิกายน": 11, "พฤศจิกา": 11,
    "ธ.ค.": 12, "ธ.ค": 12, "ธันวาคม": 12, "ธันวา": 12
  };
  const normYr = (yrStr?: string) => {
    if (!yrStr) return bkkNow.getUTCFullYear();
    const y = parseInt(yrStr, 10);
    if (isNaN(y)) return bkkNow.getUTCFullYear();
    if (y > 2400) return y - 543;
    if (y < 100) return y >= 60 ? 2500 + y - 543 : 2000 + y;
    return y;
  };

  for (const r of [
    { re: /มะรืน(?:นี้)?/, delta: 2 },
    { re: /พรุ่งนี้/, delta: 1 },
    { re: /เมื่อวาน(?:นี้)?/, delta: -1 },
    { re: /วันนี้/, delta: 0 }
  ]) {
    if (r.re.test(working)) {
      dateIso = shiftDays(r.delta);
      dateMatched = true;
      working = working.replace(r.re, " ");
      break;
    }
  }
  if (!dateMatched) {
    const mIso = working.match(/\b(20\d{2}|25\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
    if (mIso) {
      dateIso = toIso(normYr(mIso[1]), parseInt(mIso[2], 10), parseInt(mIso[3], 10));
      dateMatched = true;
      working = working.replace(mIso[0], " ");
    }
  }
  if (!dateMatched) {
    const mDmy = working.match(/\b(0?[1-9]|[12]\d|3[01])([/.\-])(0?[1-9]|1[0-2])(?:\2(\d{2,4}))?\b/);
    if (mDmy && (mDmy[4] || mDmy[2] !== ".")) {
      dateIso = toIso(normYr(mDmy[4]), parseInt(mDmy[3], 10), parseInt(mDmy[1], 10));
      dateMatched = true;
      working = working.replace(mDmy[0], " ");
    }
  }
  if (!dateMatched) {
    const mKeys = Object.keys(thaiMonthsMap).sort((a, b) => b.length - a.length).map((k) => k.replace(/\./g, "\\.")).join("|");
    const mThai = working.match(new RegExp(`(0?[1-9]|[12]\\d|3[01])\\s*(${mKeys})(?:\\s*(\\d{2,4}))?`));
    if (mThai) {
      dateIso = toIso(normYr(mThai[3]), thaiMonthsMap[mThai[2]], parseInt(mThai[1], 10));
      dateMatched = true;
      working = working.replace(mThai[0], " ");
    }
  }

  const times: string[] = [];
  const pushTime = (hh: number, mm: number) => {
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      times.push(`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`);
    }
  };

  let tWork = working;
  tWork = tWork.replace(/บ่าย\s*(\d{1,2})\s*(?:โมง)?\s*(ครึ่ง)?/g, (_, hStr, half) => {
    const h = parseInt(hStr, 10);
    pushTime(h >= 1 && h <= 6 ? h + 12 : h, half ? 30 : 0);
    return " ";
  });
  tWork = tWork.replace(/(\d{1,2})\s*ทุ่ม\s*(ครึ่ง)?/g, (_, hStr, half) => {
    const h = parseInt(hStr, 10);
    pushTime(h >= 1 && h <= 5 ? h + 18 : h, half ? 30 : 0);
    return " ";
  });
  tWork = tWork.replace(/(\d{1,2})\s*โมง\s*(เย็น|เช้า)?\s*(ครึ่ง)?/g, (_, hStr, period, half) => {
    let h = parseInt(hStr, 10);
    if (period === "เย็น" && h >= 1 && h <= 6) h += 12;
    pushTime(h, half ? 30 : 0);
    return " ";
  });
  tWork = tWork.replace(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g, (_, hStr, mStr) => {
    pushTime(parseInt(hStr, 10), parseInt(mStr, 10));
    return " ";
  });
  tWork = tWork.replace(/\b([01]?\d|2[0-3])\s*น\./g, (_, hStr) => {
    pushTime(parseInt(hStr, 10), 0);
    return " ";
  });

  const targetTime = times.length >= 2 ? `${times[0]} - ${times[1]}` : (times[0] || "");
  return { dateIso, dateMatched, times, timeIn: times[0] || "", timeOut: times[1] || "", targetTime };
}

// ----------------------------------------------------------------------------
// Salted SHA-256 (100% compatible with GAS `sha256$<salt>$<hex>`) & HMAC Token
// ----------------------------------------------------------------------------
export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

export async function hashSecret(raw: string): Promise<string> {
  const salt = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const hex = await sha256Hex(`${salt}:${raw}`);
  return `sha256$${salt}$${hex}`;
}

export async function verifySecret(input: string, stored: string): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  const s = String(stored || "").replace(/^'/, "").trim();
  const inp = String(input || "").trim();
  if (!s || !inp) return { valid: false, needsUpgrade: false };
  if (s.startsWith("sha256$")) {
    const parts = s.split("$");
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const hex = await sha256Hex(`${parts[1]}:${inp}`);
    return { valid: timingSafeEqual(hex, parts[2]), needsUpgrade: false };
  }
  return { valid: timingSafeEqual(inp, s), needsUpgrade: true };
}

async function hmacSignHex(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function getTokenSigningSecret(): string {
  return Deno.env.get("ADMIN_TOKEN_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "mesati-dev-fallback-key";
}

export async function signAdminToken(user: { username: string; displayName: string; role: string; roleTier: string }): Promise<string> {
  const payload = { ...user, isExecutive: true, exp: Date.now() + 6 * 3600 * 1000 };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  const sig = await hmacSignHex(b64, getTokenSigningSecret());
  return `${b64}.${sig}`;
}

export async function verifySignedAdminToken(token: string): Promise<Record<string, unknown> | null> {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const expected = await hmacSignHex(parts[0], getTokenSigningSecret());
  if (!timingSafeEqual(expected, parts[1])) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(escape(atob(parts[0]))));
    if (!parsed || !parsed.exp || Date.now() > Number(parsed.exp)) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// Supabase Storage Attachment Upload (replaces Google Drive)
// ----------------------------------------------------------------------------
export async function uploadAttachmentToStorage(
  empId: string,
  prefix: string,
  att: { fileName?: string; mimeType?: string; base64?: string }
): Promise<{ url: string; path: string } | null> {
  if (!att || !att.base64) return null;
  const allowed: Record<string, string> = {
    "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png",
    "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf"
  };
  const mime = String(att.mimeType || "").trim().toLowerCase();
  const ext = allowed[mime];
  if (!ext) throw new Error("ประเภทไฟล์แนบไม่รองรับ (รองรับเฉพาะ JPG, PNG, WebP, PDF)");

  let b64 = String(att.base64).trim();
  const commaIdx = b64.indexOf(",");
  if (commaIdx !== -1) b64 = b64.slice(commaIdx + 1);
  if (b64.length > 5600000) throw new Error("ไฟล์แนบมีขนาดใหญ่เกิน 3 MB กรุณาย่อขนาดไฟล์ก่อนอัปโหลด");

  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  if (bytes.length > 4 * 1024 * 1024) throw new Error("ไฟล์แนบมีขนาดใหญ่เกิน 3 MB");

  const safeEmp = String(empId || "EMP").replace(/[^A-Za-z0-9_-]/g, "");
  const safeName = String(att.fileName || `file.${ext}`).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 60);
  const filePath = `${prefix}/${safeEmp}/${Date.now()}_${safeName}`;

  const sb = getSupabaseAdmin();
  const { error } = await sb.storage.from("attachments").upload(filePath, bytes, { contentType: mime, upsert: false });
  if (error) throw new Error("อัปโหลดไฟล์แนบไม่สำเร็จ: " + error.message);

  const { data } = sb.storage.from("attachments").getPublicUrl(filePath);
  return { url: data.publicUrl, path: filePath };
}

// ----------------------------------------------------------------------------
// DB Shared Helpers: Settings, Holidays, Admin Auth, Audit, Quotas
// ----------------------------------------------------------------------------
export async function getSettingMap() {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("settings").select("key, value");
  const map: Record<string, Record<string, unknown>> = {};
  for (const row of data || []) map[row.key] = (row.value || {}) as Record<string, unknown>;
  return map;
}

export async function getHolidayMaps() {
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

export async function verifyAdminAuth(params: Record<string, unknown>) {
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

export async function getAdminLineUserIds(): Promise<string[]> {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("employees").select("line_user_id, role, status").not("line_user_id", "is", null);
  return (data || [])
    .filter((e) => isActiveStatus(e.status) && (resolveRoleTier(e.role) === "SUPER_ADMIN" || resolveRoleTier(e.role) === "HR"))
    .map((e) => String(e.line_user_id || "").trim())
    .filter(Boolean);
}

export async function appendAudit(
  auth: { displayName: string; role: string },
  action: string,
  target: string,
  beforeVal: unknown,
  afterVal: unknown,
  reason = ""
) {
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

export async function computeEmployeeLeaveQuota(
  emp: Record<string, unknown>,
  year: number,
  dayOffSet: Set<string>,
  leaveRules: Record<string, unknown>
) {
  const sb = getSupabaseAdmin();
  const empId = String(emp.emp_id || "");
  const tenure = calculateTenure((emp.start_date as string) || null);
  const annualBase = getAnnualQuotaByTenure(tenure.months);

  const [{ data: adjRow }, { data: leaves }] = await Promise.all([
    sb.from("leave_balance_adjustments").select("personal_delta, sick_delta, annual_delta").eq("year", year).eq("emp_id", empId).maybeSingle(),
    sb.from("requests").select("req_type, start_date, end_date, is_half_day, status").eq("emp_id", empId).eq("request_category", "LEAVE").in("status", ["Approved", "อนุมัติ"])
  ]);

  const baseQuota: Record<string, number> = {
    "ลากิจ": Math.max(0, Number(leaveRules.personalQuota ?? 7) + Number(adjRow?.personal_delta || 0)),
    "ลาป่วย": Math.max(0, Number(leaveRules.sickQuota ?? 30) + Number(adjRow?.sick_delta || 0)),
    "ลาพักร้อน": Math.max(0, annualBase + Number(adjRow?.annual_delta || 0))
  };
  const quota: Record<string, number> = { ...baseQuota };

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
    if (quota[l.req_type] !== undefined) quota[l.req_type] = Math.max(0, quota[l.req_type] - used);
  }
  return { tenure, baseQuota, quota };
}

// ----------------------------------------------------------------------------
// RBAC, Distance, Schedule, Leave Tenure & Payroll 2026 Helpers
// ----------------------------------------------------------------------------
export function resolveRoleTier(roleStr: string): "SUPER_ADMIN" | "HR" | "LEADER" | "EMPLOYEE" {
  const r = String(roleStr || "").trim().toLowerCase();
  if (r.includes("super") || r === "executive" || r === "owner") return "SUPER_ADMIN";
  if (r === "admin" || r === "hr" || r.includes("admin") || r.includes("hr")) return "HR";
  if (r.includes("leader")) return "LEADER";
  return "EMPLOYEE";
}

export function isActiveStatus(statusStr: string): boolean {
  const s = String(statusStr || "Active").trim().toLowerCase();
  return !s || s === "active" || s === "ทำงาน";
}

export function isHybridHolidayType(typeStr: string): boolean {
  const t = String(typeStr || "").trim().toLowerCase();
  return t.includes("hybrid") || t.includes("wfh");
}

export function calculateDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function evaluateCheckinMetrics(timeStr: string, customStart = "10:00") {
  const base = (customStart && customStart.length >= 5) ? customStart.slice(0, 5) : "10:00";
  const [sh, sm] = base.split(":").map(Number);
  const startMins = sh * 60 + sm;
  const graceMins = startMins + 15;
  const earlyEndMins = customStart && customStart !== "10:00" ? Math.max(0, startMins - 30) : 9 * 60 + 30;

  const [ch, cm] = String(timeStr || "10:00:00").split(":").map(Number);
  const curMins = ch * 60 + cm;

  const isEarlyBird = curMins < earlyEndMins;
  const lateMinutes = curMins > graceMins ? Math.max(0, curMins - startMins) : 0;
  const status = isEarlyBird ? "Early Bird" : lateMinutes > 0 ? "Late Check-in" : "Normal Check-in";
  return { status, lateMinutes, isEarlyBird };
}

export function evaluateCheckoutMetrics(timeStr: string) {
  const t = String(timeStr || "18:00:00").slice(0, 8);
  const isExtraEffort = t >= "19:00:00" || t < "03:00:00";
  const checkoutStatus = (t < "18:00:00" && t >= "03:00:00")
    ? "Early Check-out"
    : isExtraEffort
    ? "Extra Effort"
    : "Normal Check-out";
  return { checkoutStatus, isExtraEffort };
}

export function calculateTenure(startDateIso: string | null) {
  if (!startDateIso || !/^\d{4}-\d{2}-\d{2}$/.test(startDateIso)) {
    return { years: 1, months: 12, label: "ไม่ระบุวันเริ่มงาน" };
  }
  const now = getBangkokParts();
  const [sy, sm, sd] = startDateIso.split("-").map(Number);
  let totalMonths = (now.yyyy - sy) * 12 + (parseInt(now.mm, 10) - sm);
  if (parseInt(now.dd, 10) < sd) totalMonths -= 1;
  totalMonths = Math.max(0, totalMonths);
  const years = Math.floor(totalMonths / 12);
  const remMonths = totalMonths % 12;
  return {
    years,
    months: totalMonths,
    label: years > 0 ? `${years} ปี ${remMonths} เดือน` : `${remMonths} เดือน`
  };
}

export function getAnnualQuotaByTenure(months: number): number {
  if (months < 6) return 1;
  if (months < 12) return 4;
  if (months < 24) return 6;
  if (months < 36) return 7;
  if (months < 60) return 9;
  return 12;
}

export function countWorkingDays(startIso: string, endIso: string, holidaySet: Set<string>): number {
  if (!startIso || !endIso || endIso < startIso) return 0;
  const cur = new Date(`${startIso}T12:00:00+07:00`);
  const end = new Date(`${endIso}T12:00:00+07:00`);
  let days = 0;
  while (cur <= end) {
    const p = getBangkokParts(cur);
    if (p.dayOfWeek !== 0 && p.dayOfWeek !== 6 && !holidaySet.has(p.isoDate)) days++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
}

export function calcThaiSso2026(baseSalary: number): number {
  const sal = Math.max(0, Number(baseSalary) || 0);
  return sal <= 0 ? 0 : Math.round(Math.min(sal, 17500) * 0.05);
}

export function calcNetPay(row: Record<string, number>): number {
  const earnings =
    (Number(row.base_salary) || 0) +
    (Number(row.allowance) || 0) +
    (Number(row.ot_bonus) || 0) +
    (Number(row.other_income) || 0);
  const deductions =
    (Number(row.sso) || 0) +
    (Number(row.tax) || 0) +
    (Number(row.late_deduction) || 0) +
    (Number(row.absent_deduction) || 0) +
    (Number(row.other_deduction) || 0);
  return Math.round((earnings - deductions) * 100) / 100;
}

export function formatEmpDisplayName(name: string, nickname?: string): string {
  const n = String(name || "").trim();
  const nk = String(nickname || "").trim();
  return nk ? `${n} (${nk})` : n;
}
