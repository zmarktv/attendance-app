-- ============================================================================
-- MESATI Smart HR System — Initial PostgreSQL Schema (Supabase Migration 001)
-- Mapped from Google Sheets structure (Employees 14-col, Logs_YYYY_MM,
-- Leaves/Corrections/Requests, QR_Tokens, Projects, Settings, Holidays, Admin_Users)
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. employees (mapped from Google Sheets: Employees 14 columns)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employees (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_user_id        TEXT UNIQUE,
  emp_id              TEXT UNIQUE NOT NULL,
  name                TEXT NOT NULL,
  nickname            TEXT NOT NULL DEFAULT '',
  role                TEXT NOT NULL DEFAULT 'Employee',
  pin                 TEXT NOT NULL DEFAULT '1234',
  salary              NUMERIC(12, 2) NOT NULL DEFAULT 0,
  allowance           NUMERIC(12, 2) NOT NULL DEFAULT 0,
  department          TEXT NOT NULL DEFAULT 'General',
  start_date          DATE,
  status              TEXT NOT NULL DEFAULT 'Pending',
  personal_leave_bal  NUMERIC(5, 2) NOT NULL DEFAULT 7,
  sick_leave_bal      NUMERIC(5, 2) NOT NULL DEFAULT 30,
  annual_leave_bal    NUMERIC(5, 2) NOT NULL DEFAULT 6,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. attendance_logs (unified replacement for all Logs_YYYY_MM monthly tabs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id                  BIGSERIAL PRIMARY KEY,
  business_date       DATE NOT NULL,
  emp_id              TEXT NOT NULL REFERENCES public.employees(emp_id) ON UPDATE CASCADE,
  name                TEXT NOT NULL,
  work_type           TEXT NOT NULL DEFAULT 'Office',
  project_name        TEXT NOT NULL DEFAULT '',
  check_in            TIME,
  check_out           TIME,
  status              TEXT NOT NULL DEFAULT '',
  late_minutes        INTEGER NOT NULL DEFAULT 0,
  is_early_bird       BOOLEAN NOT NULL DEFAULT FALSE,
  is_extra_effort     BOOLEAN NOT NULL DEFAULT FALSE,
  location_note       TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attendance_logs_date_emp UNIQUE (business_date, emp_id)
);

-- ----------------------------------------------------------------------------
-- 3. requests (unified table for Leaves, Time Corrections, and WFH Requests)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.requests (
  id                  BIGSERIAL PRIMARY KEY,
  req_id              TEXT UNIQUE NOT NULL,
  request_category    TEXT NOT NULL CHECK (request_category IN ('LEAVE', 'CORRECTION', 'WFH')),
  emp_id              TEXT NOT NULL REFERENCES public.employees(emp_id) ON UPDATE CASCADE,
  line_user_id        TEXT,
  emp_name            TEXT NOT NULL,
  req_type            TEXT NOT NULL,
  start_date          DATE,
  end_date            DATE,
  target_time         TEXT,
  work_type           TEXT,
  days                NUMERIC(5, 2),
  is_half_day         BOOLEAN NOT NULL DEFAULT FALSE,
  reason              TEXT NOT NULL DEFAULT '',
  attachment_url      TEXT NOT NULL DEFAULT '',
  reject_reason       TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'Pending',
  approved_by         TEXT NOT NULL DEFAULT '',
  approved_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. qr_tokens (Dynamic QR tokens: Office 30s / On Location 60s)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.qr_tokens (
  token               TEXT PRIMARY KEY,
  expire_at           TIMESTAMPTZ NOT NULL,
  branch              TEXT NOT NULL DEFAULT 'Office',
  work_type           TEXT NOT NULL DEFAULT 'Office',
  qr_mode             TEXT NOT NULL DEFAULT 'เข้างาน',
  project_name        TEXT NOT NULL DEFAULT '',
  project_start_time  TEXT NOT NULL DEFAULT '',
  created_by          TEXT NOT NULL DEFAULT '',
  gps                 TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. projects (Scheduled On Location shoots)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  project_id          TEXT PRIMARY KEY,
  project_date        DATE NOT NULL,
  project_name        TEXT NOT NULL,
  call_time           TEXT NOT NULL DEFAULT '10:00',
  leader_emp_id       TEXT REFERENCES public.employees(emp_id) ON UPDATE CASCADE ON DELETE SET NULL,
  status              TEXT NOT NULL DEFAULT 'Active',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. settings (Geofence, Leave Policy, Security Flags, System Config)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settings (
  key                 TEXT PRIMARY KEY,
  value               JSONB NOT NULL DEFAULT '{}'::jsonb,
  description         TEXT NOT NULL DEFAULT '',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. holidays (Company Day-Offs 'HOL-' & Hybrid WFH Days 'HYB-')
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.holidays (
  holiday_id          TEXT PRIMARY KEY,
  holiday_date        DATE UNIQUE NOT NULL,
  name                TEXT NOT NULL,
  type                TEXT NOT NULL DEFAULT 'วันหยุดบริษัท',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. admin_users (Standalone Executive Login Accounts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username            TEXT UNIQUE NOT NULL,
  password_hash       TEXT NOT NULL,
  display_name        TEXT NOT NULL,
  role                TEXT NOT NULL DEFAULT 'Admin',
  status              TEXT NOT NULL DEFAULT 'Active',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 9. Performance Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_employees_line_user_id     ON public.employees (line_user_id);
CREATE INDEX IF NOT EXISTS idx_employees_emp_id           ON public.employees (emp_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_date       ON public.attendance_logs (business_date);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_emp_id     ON public.attendance_logs (emp_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_emp_date   ON public.attendance_logs (emp_id, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_requests_emp_id            ON public.requests (emp_id);
CREATE INDEX IF NOT EXISTS idx_requests_status            ON public.requests (status);
CREATE INDEX IF NOT EXISTS idx_requests_cat_status        ON public.requests (request_category, status);
CREATE INDEX IF NOT EXISTS idx_projects_date              ON public.projects (project_date);
CREATE INDEX IF NOT EXISTS idx_holidays_date              ON public.holidays (holiday_date);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_expire_at        ON public.qr_tokens (expire_at);

-- ----------------------------------------------------------------------------
-- 10. SQL View: monthly_summary (replaces Monthly_Summary sheet)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.monthly_summary AS
SELECT
  TO_CHAR(a.business_date, 'YYYY-MM') AS year_month,
  a.emp_id,
  COUNT(*) FILTER (WHERE a.status <> 'Leave' AND (a.check_in IS NOT NULL OR a.check_out IS NOT NULL)) AS working_days,
  COUNT(*) FILTER (WHERE a.status <> 'Leave' AND a.is_early_bird = TRUE) AS early_bird_count,
  COUNT(*) FILTER (WHERE a.status <> 'Leave' AND (a.late_minutes > 0 OR a.status = 'Late Check-in')) AS late_count,
  COALESCE(SUM(CASE WHEN a.status <> 'Leave' AND (a.late_minutes > 0 OR a.status = 'Late Check-in') THEN a.late_minutes ELSE 0 END), 0) AS total_late_mins,
  COUNT(*) FILTER (WHERE a.status <> 'Leave' AND a.is_extra_effort = TRUE) AS extra_effort_count,
  COUNT(*) FILTER (WHERE a.status <> 'Leave' AND a.check_in IS NULL AND a.check_out IS NOT NULL) AS missing_in_count,
  COUNT(*) FILTER (WHERE a.status <> 'Leave' AND a.check_in IS NOT NULL AND a.check_out IS NULL AND a.business_date < (NOW() AT TIME ZONE 'Asia/Bangkok')::DATE) AS missing_out_count
FROM public.attendance_logs a
GROUP BY TO_CHAR(a.business_date, 'YYYY-MM'), a.emp_id;
