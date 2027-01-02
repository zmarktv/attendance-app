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

## ขั้นตอนถัดไป (เฟส Edge Functions)
เมื่อรัน `002_payroll_audit_and_rls.sql` + `seed_2027_holidays_and_settings.sql` ผ่านแล้ว แจ้งกลับมาได้เลย เพื่อเริ่มสร้าง **Supabase Edge Functions** (API + LINE Webhook) บนสาขา `dev` ครับ
