# คู่มือการย้ายระบบ MESATI Smart HR สู่ Supabase (`dev` → `prod`)

เอกสารนี้รวมทุกขั้นตอนตั้งแต่ **`mesati-dev`** จนถึงการสลับใช้งานจริงบน **`mesati-prod`**

---

## ส่วนที่ 1: ตั้งค่าฐานข้อมูล `mesati-dev` (`bptwttozopynhnfrmmia`)

รันไฟล์ SQL ตามลำดับใน **Supabase Dashboard → SQL Editor**:
1. ✅ [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) *(8 ตารางหลัก + View `monthly_summary`)*
2. ✅ [`supabase/migrations/002_payroll_audit_and_rls.sql`](supabase/migrations/002_payroll_audit_and_rls.sql) *(Payroll, Audit, Adjustments + เปิด RLS)*
3. 🆕 [`supabase/migrations/003_chat_states_and_storage.sql`](supabase/migrations/003_chat_states_and_storage.sql) *(ตาราง `chat_states`, `reminder_runs` + Storage Bucket `attachments`)*
4. ✅ [`supabase/seed_2027_holidays_and_settings.sql`](supabase/seed_2027_holidays_and_settings.sql) *(วันหยุด 18 วัน + Hybrid 9 วัน ปี 2027)*
5. ✅ นำเข้าข้อมูลพนักงานจาก `supabase/local_seed_private.sql` *(สร้างด้วย `scripts/export_sheets_to_supabase_sql.mjs` — ไม่เก็บขึ้น Git)*

---

## ส่วนที่ 2: ตั้งค่า Secrets & Deploy Edge Functions (ครบ 3 ตัว)

ใน **Edge Functions → Secrets** ตั้งค่า:
- `LINE_CHANNEL_ACCESS_TOKEN`
- `LINE_CHANNEL_SECRET`
- `LIFF_ID` (`2012876513-5YwLjsAl` สำหรับ DEV / `2013099942-yViZrXCF` สำหรับ PROD)
- `CRON_SECRET` *(ตั้งรหัสสุ่มยาว 16+ ตัวอักษร สำหรับป้องกันการยิง `cron-reminders`)*

คำสั่ง Deploy (เปลี่ยน `<PROJECT_REF>` เป็น `bptwttozopynhnfrmmia` สำหรับ DEV หรือ `dqzoswzwlveegqlqzfdx` สำหรับ PROD):
```bash
npx supabase functions deploy api --remote=<PROJECT_REF> --no-verify-jwt --yes
npx supabase functions deploy line-webhook --remote=<PROJECT_REF> --no-verify-jwt --yes
npx supabase functions deploy cron-reminders --remote=<PROJECT_REF> --no-verify-jwt --yes
```

จากนั้นรัน [`supabase/migrations/004_pg_cron_reminders.sql`](supabase/migrations/004_pg_cron_reminders.sql) (แทน `<PROJECT_REF>` และ `<YOUR_CRON_SECRET>`) เพื่อเปิดแจ้งเตือนอัตโนมัติ **13:01 น.** และ **21:00 น.**

---

## ส่วนที่ 3: แยกโฮสต์หน้าเว็บสำหรับสาขา `dev` (ไม่กระทบ `main`)

1. เข้า **Cloudflare Pages** หรือ **Vercel** (ฟรี) → เชื่อม GitHub repo `zmarktv/attendance-app` เลือกสาขา **`dev`**
2. นำ URL ที่ได้ (เช่น `https://mesati-dev.pages.dev`) ไปตั้งเป็น **Endpoint URL** ของ LIFF DEV (`2012876513-5YwLjsAl`) เป็น `https://mesati-dev.pages.dev/?env=dev`
3. ตั้ง **Webhook URL** ของ LINE OA ทดสอบเป็น `https://bptwttozopynhnfrmmia.supabase.co/functions/v1/line-webhook` แล้วกด **Verify**

---

## ส่วนที่ 4: สลับขึ้น Production (`mesati-prod`: `dqzoswzwlveegqlqzfdx`)

1. ทำส่วนที่ 1–2 บน **`mesati-prod`** ด้วย Secrets ของ LINE OA ตัวจริง + ข้อมูลจริงล่าสุดจาก Google Sheets
2. ปรับ `ENV_CONFIG.PROD.API_URL` ใน [`js/config.js`](js/config.js) เป็น `https://dqzoswzwlveegqlqzfdx.supabase.co/functions/v1/api`
3. Merge สาขา `dev` → `main` และเปลี่ยน **Webhook URL** ของ LINE OA ตัวจริงเป็น `https://dqzoswzwlveegqlqzfdx.supabase.co/functions/v1/line-webhook`
4. ปิด Triggers เดิมใน Google Apps Script Editor *(เก็บ Google Sheets ไว้เป็น Standby 30 วัน)*

### กรณีต้องการสำรองข้อมูลกลับ Google Sheets (Rollback Safety)
```bash
SUPABASE_URL=https://dqzoswzwlveegqlqzfdx.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=eyJ... \
node scripts/sync_supabase_to_sheets.mjs
```
(ไฟล์ backup `supabase/local_backup_*/` ถูกกันไว้ใน `.gitignore` และนำเข้า Google Sheets ได้ทันที)
