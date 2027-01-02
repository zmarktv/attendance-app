-- ============================================================================
-- MESATI Smart HR System — Seed 2027 Company Holidays, Hybrid WFH & Settings
-- Safe to run on both `mesati-dev` and `mesati-prod` (idempotent, no secrets).
-- ============================================================================

-- 1. Company Settings (Non-sensitive defaults)
INSERT INTO public.settings (key, value, description) VALUES
  (
    'schedule',
    '{"workStart":"10:00:00","workEnd":"18:00:00","earlyBirdEnd":"09:30:00","graceMinutes":15,"extraEffortStart":"19:00:00","crossMidnightUntil":"02:59:59"}'::jsonb,
    'เกณฑ์เวลาทำงานมาตรฐานของบริษัท (Asia/Bangkok)'
  ),
  (
    'leave_rules',
    '{"personalQuota":7,"sickQuota":30,"annualQuota":6,"annualMinAdvanceDays":21,"personalMinMonths":0,"sickMinMonths":0,"annualMinMonths":0}'::jsonb,
    'นโยบายโควตาวันลาและเกณฑ์แจ้งล่วงหน้าลาพักร้อน 21 วัน'
  ),
  (
    'security',
    '{"wfhRequireApproval":true,"strictLiffToken":false}'::jsonb,
    'นโยบายความปลอดภัยและเงื่อนไขการอนุมัติ WFH'
  ),
  (
    'qr_policy',
    '{"officeQrTtlSeconds":30,"locationQrTtlSeconds":60,"locationQrMaxRadiusMeters":100}'::jsonb,
    'อายุรหัส Dynamic QR และรัศมี GPS สำหรับออฟฟิศและออกกองถ่าย'
  )
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  description = EXCLUDED.description,
  updated_at = NOW();

-- 2. Mesati Production 2027 Schedule (18 Day-Off + 9 Hybrid WFH = 27 Days)
INSERT INTO public.holidays (holiday_id, holiday_date, name, type) VALUES
  -- Day-Off — วันหยุดบริษัท 2027 (18 วัน)
  ('HOL-20270101', '2027-01-01', 'วันขึ้นปีใหม่', 'วันหยุดบริษัท'),
  ('HOL-20270222', '2027-02-22', 'ชดเชยวันมาฆบูชา', 'วันหยุดบริษัท'),
  ('HOL-20270406', '2027-04-06', 'วันจักรี', 'วันหยุดบริษัท'),
  ('HOL-20270413', '2027-04-13', 'วันสงกรานต์', 'วันหยุดบริษัท'),
  ('HOL-20270414', '2027-04-14', 'วันสงกรานต์', 'วันหยุดบริษัท'),
  ('HOL-20270415', '2027-04-15', 'วันสงกรานต์', 'วันหยุดบริษัท'),
  ('HOL-20270503', '2027-05-03', 'ชดเชยวันแรงงานแห่งชาติ', 'วันหยุดบริษัท'),
  ('HOL-20270504', '2027-05-04', 'วันฉัตรมงคล', 'วันหยุดบริษัท'),
  ('HOL-20270520', '2027-05-20', 'วันวิสาขบูชา', 'วันหยุดบริษัท'),
  ('HOL-20270603', '2027-06-03', 'วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี', 'วันหยุดบริษัท'),
  ('HOL-20270719', '2027-07-19', 'วันเข้าพรรษา', 'วันหยุดบริษัท'),
  ('HOL-20270720', '2027-07-20', 'ชดเชยวันอาสาฬหบูชา', 'วันหยุดบริษัท'),
  ('HOL-20270728', '2027-07-28', 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว', 'วันหยุดบริษัท'),
  ('HOL-20270812', '2027-08-12', 'วันแม่แห่งชาติ', 'วันหยุดบริษัท'),
  ('HOL-20271013', '2027-10-13', 'วันนวมินทรมหาราช', 'วันหยุดบริษัท'),
  ('HOL-20271025', '2027-10-25', 'ชดเชยวันปิยมหาราช', 'วันหยุดบริษัท'),
  ('HOL-20271206', '2027-12-06', 'ชดเชยวันพ่อแห่งชาติ', 'วันหยุดบริษัท'),
  ('HOL-20271231', '2027-12-31', 'วันสิ้นปี', 'วันหยุดบริษัท'),
  -- Hybrid — วันทำงาน WFH 2027 (9 วัน)
  ('HYB-20270412', '2027-04-12', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20270416', '2027-04-16', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20270521', '2027-05-21', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20270604', '2027-06-04', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20270813', '2027-08-13', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20271227', '2027-12-27', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20271228', '2027-12-28', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20271229', '2027-12-29', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)'),
  ('HYB-20271230', '2027-12-30', 'วันทำงาน Hybrid (WFH)', 'Hybrid (WFH)')
ON CONFLICT (holiday_date) DO UPDATE SET
  holiday_id = EXCLUDED.holiday_id,
  name = EXCLUDED.name,
  type = EXCLUDED.type;

SELECT type, COUNT(*) AS total_days
FROM public.holidays
WHERE holiday_date >= '2027-01-01' AND holiday_date <= '2027-12-31'
GROUP BY type
ORDER BY type;
