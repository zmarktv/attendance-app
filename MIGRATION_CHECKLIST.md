# คู่มือขั้นตอนการเริ่มต้นย้ายฐานข้อมูลสู่ Supabase (บนสาขา `dev`)

เอกสารนี้สรุปขั้นตอนทีละข้อแบบง่ายสำหรับสร้างตารางฐานข้อมูลใน **`mesati-dev`** และทดสอบอย่างปลอดภัยโดย **ไม่กระทบระบบจริงบน `main`**

---

## ขั้นตอนที่ 1: รัน SQL สร้างตารางใน Supabase (`mesati-dev`)

1. เข้าเว็บไซต์ **Supabase Dashboard** → เลือกโปรเจกต์ทดสอบ **`mesati-dev`** (`bptwttozopynhnfrmmia`)
   > ⚠️ ตรวจสอบชื่อโปรเจกต์มุมซ้ายบนให้แน่ใจว่าเป็น **`mesati-dev`** ก่อนรัน SQL ทุกครั้ง
2. กดเมนู **SQL Editor** (ไอคอน `>_` ทางซ้ายมือ) → กด **+ New query**
3. เปิดไฟล์ [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) → คัดลอกโค้ด SQL ทั้งหมดมาวางในช่อง Editor
4. กดปุ่ม **Run** (มุมขวาล่าง) — ต้องขึ้นข้อความ **`Success. No rows returned`**

---

## ขั้นตอนที่ 2: ตรวจสอบตารางและ View ที่สร้างเสร็จ

1. กดเมนู **Table Editor** ทางซ้ายมือ
2. ตรวจสอบว่ามีตารางครบทั้ง **8 ตาราง** ใน schema `public`:
   - `employees`
   - `attendance_logs`
   - `requests`
   - `qr_tokens`
   - `projects`
   - `settings`
   - `holidays`
   - `admin_users`
3. ตรวจสอบ **SQL View** ชื่อ `monthly_summary` (ดูได้ในเมนู **Database → Views**)

---

## ขั้นตอนที่ 3: ทดสอบโหมด `DEV MODE` บนหน้าเว็บ

1. ระบบในสาขา `dev` จะตรวจจับโหมดพัฒนาอัตโนมัติเมื่อเปิดผ่าน:
   - โดเมนขึ้นต้นด้วย `dev.` (เช่น `dev.yourdomain.com`)
   - `http://localhost` หรือ `http://127.0.0.1`
   - หรือเติม **`?env=dev`** ท้าย URL (เช่น `index.html?env=dev`)
2. เมื่อเข้าโหมด DEV สำเร็จ จะเห็นแถบสีดำตัวอักษรทองติดอยู่ด้านบนสุดของหน้าจอ:
   > `🔧 DEV MODE — ฐานข้อมูลทดสอบ (mesati-dev)`
3. เปิด DevTools Console พิมพ์ `APP_CONFIG.ENV_NAME` และ `APP_CONFIG.SUPABASE_URL` เพื่อตรวจว่าชี้ไปที่ `mesati-dev` แล้ว
4. หากต้องการสลับกลับโหมดปกติ ให้เติม **`?env=prod`** ท้าย URL

---

## ขั้นตอนที่ 4: ตั้งค่าความลับ (Secrets) สำหรับขั้นต่อไป (Edge Functions)

- เมื่อถึงขั้นตอน Deploy Supabase Edge Functions ให้คัดลอกรายชื่อตัวแปรจากไฟล์ [`.env.example`](.env.example) ไปตั้งค่าใน **Supabase Dashboard → Project Settings → Edge Functions → Secrets**
- **ห้ามนำไฟล์ `.env` หรือค่า `SUPABASE_SERVICE_ROLE_KEY` / `LINE_CHANNEL_ACCESS_TOKEN` ขึ้น Git เด็ดขาด** (ระบบเพิ่มกฎป้องกันไว้ใน `.gitignore` แล้ว)

---

## ขั้นตอนที่ 5: วิธีล้างข้อมูลทดสอบเมื่ออยากเริ่มทดสอบใหม่

หากทดสอบลงเวลา/ยื่นคำขอใน `mesati-dev` จนรกแล้วอยากล้างเฉพาะข้อมูลทดสอบ:
1. เปิด **SQL Editor** ใน **`mesati-dev`**
2. คัดลอกโค้ดจากไฟล์ [`supabase/reset_dev_data.sql`](supabase/reset_dev_data.sql) ไปวางและกด **Run**
   - สคริปต์จะล้างเฉพาะ `attendance_logs`, `requests`, `qr_tokens`, `projects`
   - **ไม่ลบ** `settings`, `holidays`, `admin_users` และรายชื่อ `employees`
   - หากต้องการปลดผูกบัญชี LINE ทดสอบด้วย ให้เอาเครื่องหมาย `--` หน้าคำสั่ง `UPDATE public.employees` ในไฟล์ออกก่อนกด Run

---

## ขั้นตอนถัดไป (หลังสร้างตารางเสร็จ)
แจ้งกลับมาได้เลยเมื่อกด Run `001_initial_schema.sql` ผ่านแล้ว เพื่อดำเนินการเฟสถัดไป:
1. เขียนสคริปต์ **Import ข้อมูลตั้งต้น** จาก Google Sheets เข้า `mesati-dev` (`employees`, `holidays`, `settings`, `admin_users`)
2. สร้าง **Supabase Edge Functions** รองรับ API + LINE Webhook ของ `mesati-dev`
3. ทดสอบใช้งานครบทุกหน้าบนสาขา `dev` ก่อนพิจารณารวมเข้า `main`
