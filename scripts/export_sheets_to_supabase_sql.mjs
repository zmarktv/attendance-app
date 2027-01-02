#!/usr/bin/env node
/**
 * Export live Google Sheets data (via GAS Admin API) into a gitignored local SQL seed file
 * (`supabase/local_seed_private.sql`) for safe import into `mesati-dev` (or `mesati-prod`).
 *
 * Usage:
 *   ADMIN_USER=xxx ADMIN_PASS=yyy node scripts/export_sheets_to_supabase_sql.mjs
 *
 * Optional env vars:
 *   GAS_API_URL  (defaults to production GAS /exec URL)
 *   OUT_FILE     (defaults to supabase/local_seed_private.sql — gitignored!)
 *   UNLINK_LINE  (set to "true" to set line_user_id=NULL for clean DEV re-bind testing)
 */

import fs from "node:fs";
import path from "node:path";

const GAS_API_URL =
  process.env.GAS_API_URL ||
  "https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec";
const ADMIN_USER = String(process.env.ADMIN_USER || "").trim();
const ADMIN_PASS = String(process.env.ADMIN_PASS || "").trim();
const OUT_FILE = process.env.OUT_FILE || path.join("supabase", "local_seed_private.sql");
const UNLINK_LINE = String(process.env.UNLINK_LINE || "false").toLowerCase() === "true";

if (!ADMIN_USER || !ADMIN_PASS) {
  console.error("Missing ADMIN_USER or ADMIN_PASS environment variables.");
  process.exit(1);
}

const sqlStr = (v) => {
  if (v === null || v === undefined) return "NULL";
  return "'" + String(v).replace(/'/g, "''") + "'";
};

const sqlDate = (v) => {
  const s = String(v || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? sqlStr(s) : "NULL";
};

const sqlTime = (v) => {
  const s = String(v || "").trim();
  return /^\d{2}:\d{2}(:\d{2})?$/.test(s) ? sqlStr(s.length === 5 ? s + ":00" : s) : "NULL";
};

const sqlNum = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : String(fallback);
};

async function postJson(payload) {
  const res = await fetch(GAS_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "follow"
  });
  return res.json();
}

async function getJson(params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${GAS_API_URL}?${qs}`, { redirect: "follow" });
  return res.json();
}

async function main() {
  console.log("1. Logging in to GAS Admin API...");
  const login = await postJson({ action: "adminLogin", username: ADMIN_USER, password: ADMIN_PASS });
  if (!login || !login.success || !login.token) {
    throw new Error("Admin login failed: " + JSON.stringify(login));
  }
  const token = login.token;

  console.log("2. Fetching Employees, Geofence, Projects, Leaves, Corrections...");
  const adm = await getJson({ action: "getAdminData", adminToken: token });
  const employees = Array.isArray(adm.employees) ? adm.employees : [];
  const projects = Array.isArray(adm.projects) ? adm.projects : [];
  const leaves = Array.isArray(adm.leaves) ? adm.leaves : [];
  const corrections = Array.isArray(adm.corrections) ? adm.corrections : [];
  const geofence = adm.geofence || null;

  const lines = [
    "-- ============================================================================",
    "-- PRIVATE LOCAL SEED GENERATED FROM GOOGLE SHEETS (DO NOT COMMIT TO GIT)",
    `-- Generated at: ${new Date().toISOString()}`,
    `-- Employees: ${employees.length} | Projects: ${projects.length} | Leaves: ${leaves.length} | Corrections: ${corrections.length}`,
    "-- ============================================================================",
    "",
    "BEGIN;",
    ""
  ];

  // Geofence setting
  if (geofence && geofence.lat && geofence.lng) {
    const geoJson = JSON.stringify({
      branch: geofence.branch || "Office",
      enabled: Boolean(geofence.enabled),
      lat: Number(geofence.lat),
      lng: Number(geofence.lng),
      radiusMeters: Number(geofence.radius || 100)
    });
    lines.push(
      "INSERT INTO public.settings (key, value, description) VALUES",
      `  ('geofence_office', ${sqlStr(geoJson)}::jsonb, 'พิกัด GPS สำนักงานใหญ่จาก Google Sheets')`,
      "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();",
      ""
    );
  }

  // Employees
  if (employees.length > 0) {
    lines.push("-- Employees (Note: raw PIN is masked by API; DEV default '1234' is used unless updated)");
    for (const e of employees) {
      const empId = String(e.empId || "").trim().toUpperCase();
      if (!empId) continue;
      const lineUid = UNLINK_LINE || !e.userId ? "NULL" : sqlStr(e.userId);
      const status = UNLINK_LINE ? "Pending" : (e.empStatus || "Active");
      lines.push(
        `INSERT INTO public.employees (line_user_id, emp_id, name, nickname, role, pin, salary, allowance, department, start_date, status, personal_leave_bal, sick_leave_bal, annual_leave_bal) VALUES (` +
          `${lineUid}, ${sqlStr(empId)}, ${sqlStr(e.name || empId)}, ${sqlStr(e.nickname || "")}, ${sqlStr(e.role || "Employee")}, '1234', ` +
          `${sqlNum(e.baseSalary, 0)}, ${sqlNum(e.allowance, 0)}, ${sqlStr(e.department || "General")}, ${sqlDate(e.startDate)}, ${sqlStr(status)}, ` +
          `${sqlNum(e.personalBal, 7)}, ${sqlNum(e.sickBal, 30)}, ${sqlNum(e.annualBal, 6)}` +
          `) ON CONFLICT (emp_id) DO UPDATE SET name = EXCLUDED.name, nickname = EXCLUDED.nickname, role = EXCLUDED.role, salary = EXCLUDED.salary, allowance = EXCLUDED.allowance, department = EXCLUDED.department, start_date = EXCLUDED.start_date, status = EXCLUDED.status, updated_at = NOW();`
      );
    }
    lines.push("");
  }

  // Projects
  if (projects.length > 0) {
    lines.push("-- Projects");
    for (const p of projects) {
      if (!p.projectId || !p.projectDate) continue;
      lines.push(
        `INSERT INTO public.projects (project_id, project_date, project_name, call_time, leader_emp_id, status) VALUES (` +
          `${sqlStr(p.projectId)}, ${sqlDate(p.projectDate)}, ${sqlStr(p.projectName || "")}, ${sqlStr(p.callTime || "10:00")}, ${p.leaderEmpId ? sqlStr(p.leaderEmpId) : "NULL"}, ${sqlStr(p.status || "Active")}` +
          `) ON CONFLICT (project_id) DO UPDATE SET project_date = EXCLUDED.project_date, project_name = EXCLUDED.project_name, call_time = EXCLUDED.call_time, leader_emp_id = EXCLUDED.leader_emp_id, status = EXCLUDED.status, updated_at = NOW();`
      );
    }
    lines.push("");
  }

  // Leaves -> unified requests
  if (leaves.length > 0) {
    lines.push("-- Leaves (into unified requests table)");
    for (const l of leaves) {
      if (!l.leaveId || !l.empId) continue;
      lines.push(
        `INSERT INTO public.requests (req_id, request_category, emp_id, emp_name, req_type, start_date, end_date, reason, status, approved_by) VALUES (` +
          `${sqlStr(l.leaveId)}, 'LEAVE', ${sqlStr(String(l.empId).toUpperCase())}, ${sqlStr(l.name || "")}, ${sqlStr(l.leaveType || "ลาป่วย")}, ${sqlDate(l.startDate)}, ${sqlDate(l.endDate)}, ${sqlStr(l.reason || "")}, ${sqlStr(l.status || "Pending")}, ${sqlStr(l.approvedBy || "")}` +
          `) ON CONFLICT (req_id) DO UPDATE SET status = EXCLUDED.status, approved_by = EXCLUDED.approved_by, reason = EXCLUDED.reason, updated_at = NOW();`
      );
    }
    lines.push("");
  }

  // Corrections / WFH -> unified requests
  if (corrections.length > 0) {
    lines.push("-- Corrections & WFH (into unified requests table)");
    for (const c of corrections) {
      if (!c.reqId || !c.empId) continue;
      const cat = String(c.reqType || "").includes("WFH") ? "WFH" : "CORRECTION";
      lines.push(
        `INSERT INTO public.requests (req_id, request_category, emp_id, emp_name, req_type, start_date, end_date, target_time, work_type, reason, status, approved_by) VALUES (` +
          `${sqlStr(c.reqId)}, ${sqlStr(cat)}, ${sqlStr(String(c.empId).toUpperCase())}, ${sqlStr(c.name || "")}, ${sqlStr(c.reqType || "")}, ${sqlDate(c.targetDate)}, ${sqlDate(c.targetDate)}, ${sqlStr(c.targetTime || "")}, ${sqlStr(c.workType || "Office")}, ${sqlStr(c.reason || "")}, ${sqlStr(c.status || "Pending")}, ${sqlStr(c.approvedBy || "")}` +
          `) ON CONFLICT (req_id) DO UPDATE SET status = EXCLUDED.status, approved_by = EXCLUDED.approved_by, reason = EXCLUDED.reason, updated_at = NOW();`
      );
    }
    lines.push("");
  }

  lines.push(
    "-- Executive Admin Account template (uncomment and replace password before running on DEV):",
    "-- INSERT INTO public.admin_users (username, password_hash, display_name, role, status)",
    "-- VALUES ('AGY2026', 'REPLACE_WITH_HASH_OR_PASSWORD', 'Dev', 'Super Admin', 'Active')",
    "-- ON CONFLICT (username) DO NOTHING;",
    "",
    "COMMIT;",
    ""
  );

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, lines.join("\n"), "utf8");
  console.log(`Done! Written private seed SQL to ${OUT_FILE} (gitignored).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
