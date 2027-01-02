# คู่มือขั้นตอนการย้ายฐานข้อมูลสู่ Supabase (บนสาขา `dev`)

เอกสารนี้สรุปขั้นตอนทีละข้อสำหรับตั้งค่าฐานข้อมูล **`mesati-dev`** อย่างปลอดภัยโดย **ไม่กระทบระบบจริงบน `main`**

---

## ขั้นตอนที่ 1: รัน SQL สร้างตารางหลัก (`001_initial_schema.sql`) ✅ *เสร็จแล้ว*

- รันไฟล์ [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) ใน SQL Editor ของ **`mesati-dev`** (`bptwttozopynhnfrmmia`)
- ตรวจสอบใน **Table Editor** ว่ามีครบ 8 ตาราง + View `monthly_summary`

---

## ขั้นตอนที่ 2: รัน Migration 002 (เพิ่มตาราง Payroll/Audit และเปิด RLS ล็อกความปลอดภัย)

1. เข้า **Supabase Dashboard** → **`mesati-dev`** → **SQL Editor** → **+ New query**
2. คัดลอกโค้ดทั้งหมดจาก [`supabase/migrations/002_payroll_audit_and_rls.sql`](supabase/migrations/002_payroll_audit_and_rls.sql) ไปวางแล้วกด **Run**
3. **ผลที่ต้องได้:**
   - เพิ่มตาราง `payroll_monthly`, `leave_balance_adjustments`, `audit_logs`, `system_errors`
   - เปิด **Row Level Security (RLS)** ครบทั้ง 12 ตาราง และ **ปิดป้ายแดง `UNRESTRICTED`** (อนุญาตให้เข้าถึงข้อมูลเฉพาะผ่าน Edge Functions ที่ใช้ `service_role` เท่านั้น)

---

## ขั้นตอนที่ 3: นำเข้าวันหยุดปี 2027 (18 วัน) + วัน Hybrid WFH (9 วัน) + ค่าตั้งต้น

1. เปิด **SQL Editor** → **+ New query** ใน **`mesati-dev`**
2. คัดลอกโค้ดทั้งหมดจาก [`supabase/seed_2027_holidays_and_settings.sql`](supabase/seed_2027_holidays_and_settings.sql) ไปวางแล้วกด **Run**
3. ผลลัพธ์ด้านล่างจะแสดงสรุปจำนวนวัน: `Hybrid (WFH) = 9`, `วันหยุดบริษัท = 18`

---

## ขั้นตอนที่ 4: นำเข้าข้อมูลพนักงานและประวัติจาก Google Sheets (Private — ไม่เก็บใน Git)

> เนื่องจาก repo นี้เป็น **Public** เราจะไม่เก็บรายชื่อ เงินเดือน หรือ `line_user_id` ลง GitHub แต่จะสร้างไฟล์ SQL ชั่วคราวในเครื่อง (`supabase/local_seed_private.sql` ซึ่งถูกกันไว้ใน `.gitignore`) แทน

```bash
ADMIN_USER=<username> ADMIN_PASS=<password> node scripts/export_sheets_to_supabase_sql.mjs
```

- จากนั้นคัดลอกเนื้อหาใน `supabase/local_seed_private.sql` ไปวางและกด **Run** ใน SQL Editor ของ **`mesati-dev`**
- *(หากอยากทดสอบผูกบัญชี LINE ใหม่ทั้งหมด ให้ใส่ `UNLINK_LINE=true` นำหน้าคำสั่งด้านบน)*

---

## ขั้นตอนที่ 5: ทดสอบโหมด `DEV MODE` บนหน้าเว็บ

- เติม **`?env=dev`** ท้าย URL (หรือเปิดผ่าน `localhost` / `dev.`) จะเห็นแถบ **`🔧 DEV MODE — ฐานข้อมูลทดสอบ (mesati-dev)`** ติดด้านบนสุด
- สลับกลับโหมดปกติด้วย **`?env=prod`**

---

## ขั้นตอนที่ 6: ล้างข้อมูลทดสอบเมื่ออยากเริ่มใหม่

- รัน [`supabase/reset_dev_data.sql`](supabase/reset_dev_data.sql) ใน **`mesati-dev`** (ล้างเฉพาะ `attendance_logs`, `requests`, `qr_tokens`, `projects` โดย **ไม่ลบ** `settings`, `holidays`, `admin_users`)

---

## ขั้นตอนที่ 7: Deploy Supabase Edge Functions (`api` & `line-webhook`) บน `mesati-dev`

รันคำสั่งด้านล่างบนเครื่องที่มี Supabase CLI (`npx supabase` ก็ใช้ได้):

```bash
# 1. ล็อกอินและเชื่อมโปรเจกต์ mesati-dev
npx supabase login
npx supabase link --project-ref bptwttozopynhnfrmmia

# 2. ตั้งค่า Secrets ของ LINE OA ทดสอบ (mesati-dev)
npx supabase secrets set \
  LINE_CHANNEL_ACCESS_TOKEN="ใส่_TOKEN_ของ_OA_DEV" \
  LINE_CHANNEL_SECRET="ใส่_CHANNEL_SECRET_ของ_OA_DEV" \
  LIFF_ID="2012876513-5YwLjsAl"

# 3. Deploy Edge Functions ทั้ง 2 ตัว
npx supabase functions deploy api --no-verify-jwt
npx supabase functions deploy line-webhook --no-verify-jwt
```

### ทดสอบว่า Edge Function ทำงานแล้ว (< 200ms!)
```bash
curl "https://bptwttozopynhnfrmmia.supabase.co/functions/v1/api?action=ping"
# ผลที่ต้องได้: {"status":"ok","ts":...,"version":"supabase-dev-1.0","backend":"supabase"}
```

- นำ URL `https://bptwttozopynhnfrmmia.supabase.co/functions/v1/line-webhook` ไปวางใน **LINE Developers Console (OA ทดสอบ)** → Messaging API → Webhook URL แล้วกด **Verify**
- เปิดหน้าเว็บในสาขา `dev` พร้อม `?env=dev` เพื่อทดสอบระบบจริงบน **`mesati-dev`** ได้ทันทีครับ!
