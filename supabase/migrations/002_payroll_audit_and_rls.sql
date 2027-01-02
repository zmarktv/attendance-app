-- ============================================================================
-- MESATI Smart HR System — Migration 002: Payroll, Audit Logs, Adjustments & RLS
-- Run in Supabase SQL Editor AFTER 001_initial_schema.sql (idempotent).
-- Locks down direct `anon`/`authenticated` access so ALL reads/writes go
-- strictly through Supabase Edge Functions (`service_role`).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. payroll_monthly (19-col Thai 2026 SSO 5% cap 875 THB + e-Slip)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_monthly (
  id                  BIGSERIAL PRIMARY KEY,
  year_month          TEXT NOT NULL,
  emp_id              TEXT NOT NULL REFERENCES public.employees(emp_id) ON UPDATE CASCADE,
  name                TEXT NOT NULL,
  department          TEXT NOT NULL DEFAULT 'General',
  base_salary         NUMERIC(12, 2) NOT NULL DEFAULT 0,
  allowance           NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ot_bonus            NUMERIC(12, 2) NOT NULL DEFAULT 0,
  other_income        NUMERIC(12, 2) NOT NULL DEFAULT 0,
  late_minutes        INTEGER NOT NULL DEFAULT 0,
  late_deduction      NUMERIC(12, 2) NOT NULL DEFAULT 0,
  absent_deduction    NUMERIC(12, 2) NOT NULL DEFAULT 0,
  sso                 NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax                 NUMERIC(12, 2) NOT NULL DEFAULT 0,
  other_deduction     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_pay             NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Published')),
  published_at        TIMESTAMPTZ,
  note                TEXT NOT NULL DEFAULT '',
  updated_by          TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payroll_month_emp UNIQUE (year_month, emp_id)
);

-- ----------------------------------------------------------------------------
-- 2. leave_balance_adjustments (HR manual balance deltas per year/employee)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leave_balance_adjustments (
  year                INTEGER NOT NULL,
  emp_id              TEXT NOT NULL REFERENCES public.employees(emp_id) ON UPDATE CASCADE,
  personal_delta      NUMERIC(5, 2) NOT NULL DEFAULT 0,
  sick_delta          NUMERIC(5, 2) NOT NULL DEFAULT 0,
  annual_delta        NUMERIC(5, 2) NOT NULL DEFAULT 0,
  updated_by          TEXT NOT NULL DEFAULT '',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (year, emp_id)
);

-- ----------------------------------------------------------------------------
-- 3. audit_logs (SUPER_ADMIN security & HR manual adjustment trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id                  BIGSERIAL PRIMARY KEY,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor               TEXT NOT NULL,
  actor_role          TEXT NOT NULL DEFAULT '',
  action              TEXT NOT NULL,
  target              TEXT NOT NULL DEFAULT '',
  before_val          JSONB,
  after_val           JSONB,
  reason              TEXT NOT NULL DEFAULT ''
);

-- ----------------------------------------------------------------------------
-- 4. system_errors (Backend & LINE API error log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_errors (
  id                  BIGSERIAL PRIMARY KEY,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  context             TEXT NOT NULL,
  error_message       TEXT NOT NULL,
  meta                JSONB
);

-- ----------------------------------------------------------------------------
-- 5. Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_payroll_monthly_ym       ON public.payroll_monthly (year_month);
CREATE INDEX IF NOT EXISTS idx_payroll_monthly_emp      ON public.payroll_monthly (emp_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at    ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action        ON public.audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_system_errors_created_at ON public.system_errors (created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS) Lockdown — Edge Functions (`service_role`) Only
-- ----------------------------------------------------------------------------
ALTER TABLE public.employees                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requests                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_tokens                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_monthly           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balance_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_errors             ENABLE ROW LEVEL SECURITY;

-- Revoke direct table & view privileges from public / anon / authenticated roles
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON public.monthly_summary FROM anon, authenticated;
ALTER VIEW public.monthly_summary SET (security_invoker = true);

-- Grant full access to service_role (used exclusively by Supabase Edge Functions)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT ON public.monthly_summary TO service_role;
