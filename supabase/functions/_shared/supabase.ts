// Shared Supabase client, auth, crypto, timezone, schedule & payroll helpers
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-line-signature",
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
  // Cross-Midnight Rule: 00:00 - 02:59 counts as previous business day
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
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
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
  const ny = now.yyyy;
  const nm = parseInt(now.mm, 10);
  const nd = parseInt(now.dd, 10);
  let totalMonths = (ny - sy) * 12 + (nm - sm);
  if (nd < sd) totalMonths -= 1;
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
    if (p.dayOfWeek !== 0 && p.dayOfWeek !== 6 && !holidaySet.has(p.isoDate)) {
      days++;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
}

// Thai 2026 SSO: 5% capped at 875 THB (base cap 17,500 THB)
export function calcThaiSso2026(baseSalary: number): number {
  const sal = Math.max(0, Number(baseSalary) || 0);
  if (sal <= 0) return 0;
  return Math.round(Math.min(sal, 17500) * 0.05);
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
