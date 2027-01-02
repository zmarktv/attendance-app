-- ============================================================================
-- MESATI Smart HR System — Migration 004: Automated Reminders via pg_cron
-- Run in Supabase SQL Editor AFTER deploying `cron-reminders` Edge Function
-- and setting `CRON_SECRET` in Edge Functions Secrets.
-- Replace <PROJECT_REF> (e.g. bptwttozopynhnfrmmia) and <YOUR_CRON_SECRET> below.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Remove existing jobs if re-running
SELECT cron.unschedule('mesati_remind_1301') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mesati_remind_1301');
SELECT cron.unschedule('mesati_remind_2100') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mesati_remind_2100');

-- 13:01 ICT (06:01 UTC) Monday–Friday: Missing Check-in Reminder
SELECT cron.schedule(
  'mesati_remind_1301',
  '1 6 * * 1-5',
  $$
  SELECT net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/cron-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<YOUR_CRON_SECRET>'
    ),
    body := '{"slot":"1301"}'::jsonb
  );
  $$
);

-- 21:00 ICT (14:00 UTC) Every day: Missing Check-out Reminder (only reminds people who checked in)
SELECT cron.schedule(
  'mesati_remind_2100',
  '0 14 * * *',
  $$
  SELECT net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/cron-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<YOUR_CRON_SECRET>'
    ),
    body := '{"slot":"2100"}'::jsonb
  );
  $$
);
