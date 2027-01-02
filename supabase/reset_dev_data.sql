-- ============================================================================
-- MESATI Smart HR System — DEV Data Reset Script
-- ⚠️ WARNING: RUN ONLY ON `mesati-dev` (NEVER ON PRODUCTION!)
-- Safely clears transactional test tables WITHOUT deleting:
--   - settings
--   - holidays
--   - admin_users
--   - employees master records
-- ============================================================================

BEGIN;

-- 1. Truncate transactional test data & reset auto-increment sequences
TRUNCATE TABLE
  public.attendance_logs,
  public.requests,
  public.qr_tokens,
  public.projects
RESTART IDENTITY CASCADE;

-- 2. (OPTIONAL) Uncomment below to unlink test LINE accounts on DEV
--    so you can re-test first-time account binding + custom PIN setup.
-- UPDATE public.employees
-- SET
--   line_user_id = NULL,
--   status = 'Pending',
--   updated_at = NOW()
-- WHERE line_user_id IS NOT NULL;

COMMIT;

-- Verify remaining preserved config tables:
SELECT
  (SELECT COUNT(*) FROM public.settings)    AS settings_count,
  (SELECT COUNT(*) FROM public.holidays)    AS holidays_count,
  (SELECT COUNT(*) FROM public.admin_users) AS admin_users_count,
  (SELECT COUNT(*) FROM public.employees)   AS employees_count;
