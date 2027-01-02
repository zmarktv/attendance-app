#!/usr/bin/env node
/**
 * Reverse Sync / Rollback Safety Backup Script (Supabase -> Local JSON & CSV)
 * Exports all MESATI tables from Supabase so data can be restored into Google Sheets
 * if you ever decide to roll back from Supabase to GAS + Sheets.
 *
 * Usage:
 *   SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=eyJ... node scripts/sync_supabase_to_sheets.mjs
 */

import fs from "node:fs";
import path from "node:path";

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const OUT_DIR = process.env.OUT_DIR || path.join("supabase", "local_backup_" + new Date().toISOString().slice(0, 10));

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const TABLES = [
  "employees",
  "attendance_logs",
  "requests",
  "projects",
  "holidays",
  "payroll_monthly",
  "leave_balance_adjustments",
  "settings",
  "audit_logs"
];

function toCsv(rows) {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

async function fetchTable(table) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`
    }
  });
  if (!res.ok) throw new Error(`Failed to fetch ${table}: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const summary = {};
  for (const t of TABLES) {
    const rows = await fetchTable(t);
    summary[t] = rows.length;
    fs.writeFileSync(path.join(OUT_DIR, `${t}.json`), JSON.stringify(rows, null, 2), "utf8");
    fs.writeFileSync(path.join(OUT_DIR, `${t}.csv`), toCsv(rows), "utf8");
    console.log(`Exported ${t}: ${rows.length} rows`);
  }
  console.log(`\nBackup complete in ${OUT_DIR}/ (ready to import into Google Sheets if needed).`, summary);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
