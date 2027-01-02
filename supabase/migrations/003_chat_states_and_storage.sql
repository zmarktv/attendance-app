-- ============================================================================
-- MESATI Smart HR System — Migration 003: Chat States, Reminder Runs & Storage
-- Run in Supabase SQL Editor AFTER 002_payroll_audit_and_rls.sql (idempotent).
-- ============================================================================

-- 1. Persistent multi-turn LINE chat states (replaces GAS CacheService)
CREATE TABLE IF NOT EXISTS public.chat_states (
  line_user_id        TEXT PRIMARY KEY,
  mode                TEXT NOT NULL,
  payload             JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at          TIMESTAMPTZ NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Idempotency log for automated 13:01 / 21:00 LINE reminders
CREATE TABLE IF NOT EXISTS public.reminder_runs (
  run_date            DATE NOT NULL,
  slot                TEXT NOT NULL CHECK (slot IN ('1301', '2100')),
  sent_count          INTEGER NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_date, slot)
);

CREATE INDEX IF NOT EXISTS idx_chat_states_expires_at ON public.chat_states (expires_at);

-- 3. Strict RLS Lockdown (Edge Functions `service_role` only)
ALTER TABLE public.chat_states   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.chat_states, public.reminder_runs FROM anon, authenticated;
GRANT ALL ON public.chat_states, public.reminder_runs TO service_role;

-- 4. Supabase Storage Bucket for Leave Medical Certificates & Correction Evidence
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'attachments',
  'attachments',
  true,
  4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 4194304,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
