# MESATI — Smart HR System

ระบบบริหารจัดการการลงเวลาทำงาน การออกกองถ่าย (On Location) การลางาน และสลิปเงินเดือนดิจิทัล (e-Slip) ของ **Mesati Production** โดยใช้ **LINE Official Account / LIFF** คู่กับเว็บแอปพลิเคชันบน **GitHub Pages**, หลังบ้าน **Google Apps Script (`backend/Code.js`)**, และฐานข้อมูล **Google Sheets**

> สถานะระบบปัจจุบัน: **GAS Deployment `@66`** (`ping` version: `20261228e`) · **Frontend cache version: `20270101a`** · อัปเดตคู่มือล่าสุด: **1 มกราคม 2570 (2027)**

---

## ลิงก์ระบบและคู่มือทั้งหมด

| รายการ | ลิงก์ / ไฟล์ |
| :--- | :--- |
| **LINE LIFF App (พนักงาน)** | `https://liff.line.me/2013099942-yViZrXCF` |
| **GitHub Pages (หน้าเว็บ)** | `https://zmarktv.github.io/attendance-app/` |
| **Office QR Kiosk (จอ iPad)** | `https://zmarktv.github.io/attendance-app/qr.html` |
| **Admin / HR / Executive Dashboard** | `https://zmarktv.github.io/attendance-app/admin.html` |
| **GAS Web App API (`/exec`)** | `https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec` |
| **คู่มือพนักงาน & Project Leader** | [`docs/USER_MANUAL_EMPLOYEE.md`](docs/USER_MANUAL_EMPLOYEE.md) |
| **คู่มือ HR / Admin / ผู้บริหาร / IT Ops** | [`docs/ADMIN_HR_MANUAL.md`](docs/ADMIN_HR_MANUAL.md) |
| **คู่มือ Prompt สั่ง Gemini ทำสไลด์คู่มือ** | [`docs/GEMINI_SLIDE_PROMPT_MANUAL.md`](docs/GEMINI_SLIDE_PROMPT_MANUAL.md) |

---

## โครงสร้างโปรเจกต์

```text
attendance-app/
├── index.html                  # [Employee Hub] หน้าหลัก, ผูกบัญชี, สแกน/ลงเวลา, ดูประวัติย้อนหลังรายเดือน
├── qr.html                     # [Office QR Kiosk] จอ iPad สำนักงาน (Dynamic QR 30 วิ: เข้า 03:00–13:00 / ออก 13:01–02:59)
├── location-qr.html            # [On Location QR] เปิด QR กองถ่าย (60 วิ / รัศมี 100 ม.), แยกเข้า-ออก, ส่งไม้ต่อ Leader, Self Check-in/out
├── wfh.html                    # [WFH Portal] ลงเวลา WFH พร้อมพิกัด, ตรวจสิทธิ์วัน Hybrid อัตโนมัติ, ยื่นขออนุญาต WFH
├── leave.html                  # [Leave Web App] ยื่นใบลา (เต็มวัน / ครึ่งวัน), คำนวณวันทำการ, กฎแจ้งล่วงหน้า 21 วัน, ยกเลิกคำขอ
├── correction.html             # [Correction Web App] แจ้งลืมลงเวลา และขอแก้ไขเวลาย้อนหลัง
├── slip.html                   # [e-Slip Web App] ดูสลิปเงินเดือนรายเดือนแบบล็อกรหัส PIN พร้อมส่งสรุปเข้าแชท LINE
├── admin.html                  # [Admin Dashboard] Daily Overview, Approvals, Logs, Monthly Report, Employees, Projects, Payroll, Audit Log, Settings
├── js/
│   ├── config.js               # ค่าคอนฟิกส่วนกลาง (LIFF_ID, API_URL, SCHEDULE, LEAVE_QUOTA, SMART_MESSAGES)
│   ├── ui.js                   # Design System Helpers, SVG Icons, Modal/Toast, Haptic Feedback, Prefetching
│   └── liff-session.js         # จัดการ LIFF Session, localStorage Cache (Stale-While-Revalidate), fetchWithRetry
├── css/
│   ├── tokens.css              # Color/Typography/Spacing Design Tokens
│   ├── tailwind-input.css      # ต้นฉบับ Tailwind CSS v3
│   ├── components.css          # คอมโพเนนต์กลาง (iOS-safe inputs, cards, badges, segmented controls)
│   └── app.min.css             # ไฟล์ CSS ที่ build แล้ว (ผ่าน npm run build:css)
├── backend/
│   ├── Code.js                 # หลังบ้าน Google Apps Script ไฟล์หลักเพียงไฟล์เดียวที่ใช้งานจริง (จัดการผ่าน clasp)
│   ├── DisplayQR.html          # หน้าแสดง QR ฝั่ง Apps Script (สำรอง)
│   ├── ScanPage.html           # หน้าสแกน QR ฝั่ง Apps Script (สำรอง)
│   ├── appsscript.json         # ตั้งค่า Timezone (Asia/Bangkok), Runtime V8, Web App access
│   └── .clasp.json             # เชื่อมโปรเจกต์ clasp กับ Google Apps Script
├── docs/
│   ├── USER_MANUAL_EMPLOYEE.md
│   ├── ADMIN_HR_MANUAL.md
│   └── GEMINI_SLIDE_PROMPT_MANUAL.md
├── package.json                # คำสั่ง build CSS (npm run build:css)
├── tailwind.config.js          # ตั้งค่า Tailwind CSS
├── README.md                   # เอกสารภาพรวมระบบ (ไฟล์นี้)
└── Code.gs.bak                 # ไฟล์สำรองเก่า (เลิกใช้งานแล้ว — ห้ามแก้ไข)
```

---

## กติกาเวลาทำงาน, แจ้งเตือน และวันหยุด / Hybrid 2570

| หัวข้อ | กติกาปัจจุบัน | รายละเอียด |
| :--- | :--- | :--- |
| **เวลาทำงานมาตรฐาน** | `10:00 – 18:00 น.` | Timezone `Asia/Bangkok` |
| **Early Bird** | ก่อน `09:30 น.` | บันทึกเป็น `Early Bird` พร้อมข้อความชมเชย |
| **Normal Check-in** | `09:30 – 10:15 น.` | ผ่อนผันสาย 15 นาที (ไม่คิดนาทีสาย) |
| **Late Check-in** | หลัง `10:15 น.` | คำนวณ `Late_Minutes` นับจาก `10:00 น.` |
| **Early / Normal Check-out** | `< 18:00` / `18:00–19:00 น.` | บันทึกสถานะออกงานก่อนเวลา / ปกติ |
| **Extra Effort** | หลัง `19:00 น.` | นับจำนวนครั้ง `Extra Effort` ประจำเดือน |
| **Cross-Midnight Rule** | `00:00 – 02:59 น.` | การเช็กเอาต์หลังเที่ยงคืนถึง 02:59 น. นับเป็น `Business_Date` ของวันก่อนหน้า |
| **แจ้งเตือนลืมลงเวลา** | `13:01 น.` และ `21:00 น.` | `13:01` ข้ามเสาร์-อาทิตย์/วันหยุด/ลาเต็มวัน-ครึ่งเช้า (ไม่ข้ามลาครึ่งบ่าย); `21:00` เตือนเฉพาะคนที่เช็กอินแล้วแต่ยังไม่เช็กเอาต์ |
| **Day-Off 2570 (18 วัน)** | `HOL-2027xxxx` | วันหยุดบริษัท ไม่นับเป็นวันทำงาน ไม่หักวันลาเมื่อลาคร่อม และงดแจ้งเตือน 13:01 น. |
| **Hybrid (WFH) 2570 (9 วัน)** | `HYB-2027xxxx` | นับเป็นวันทำงานปกติ (`isWorkingDay = true`), **เช็กอิน WFH ได้ทันทีโดยไม่ต้องขออนุมัติล่วงหน้า**, ไม่ใช่วันลาและไม่หักโควตา |

---

## การตั้งค่า LINE Rich Menu 6 ปุ่ม (โหมดปัจจุบัน)

ระบบใช้แนวทาง **Postback Smart Card** ในแชท LINE OA สำหรับเมนูส่วนใหญ่ เพื่อให้พนักงานกดใช้งานได้ไวที่สุด:

| ตำแหน่งปุ่ม | ประเภท Action | ค่าที่ส่ง / URL | ผลลัพธ์ |
| :--- | :--- | :--- | :--- |
| **1. Check-in / Out** | `URI` | `https://liff.line.me/2013099942-yViZrXCF` | เปิดหน้าเว็บลงเวลา (หากสแกน QR ใช้กล้อง LINE โดยตรง) |
| **2. WFH** | `Postback` | `action=wfh` | ส่ง Smart Card เลือก WFH Check-in + Location / Check-out / ขออนุญาต WFH |
| **3. Leave Request** | `Postback` | `action=leave_request` | ส่ง Smart Card เลือกประเภทการลา พร้อมลิงก์เปิดหน้า `leave.html` |
| **4. Leave Balance** | `Postback` | `action=leave_balance` | แสดงการ์ดสรุปวันลาคงเหลือประจำปีจากข้อมูลจริง |
| **5. My Attendance** | `Postback` | `action=my_attendance` | แสดงการ์ดสรุปสถิติการทำงานเดือนปัจจุบัน |
| **6. Correction** | `Postback` | `action=correction` | ส่ง Smart Card เลือกแจ้งลืมเช็กอิน / ลืมเช็กเอาต์ / ขอแก้ไขย้อนหลัง (รองรับแชทภาษาไทย) |

---

## สิทธิ์วันลา, ออกกองถ่าย (On Location) และ Payroll 2026

### สิทธิ์วันลา (คำนวณเฉพาะวันทำการ — ไม่รวมเสาร์-อาทิตย์ และวันหยุด Day-Off)
- **ลากิจ**: `7 วัน/ปี`
- **ลาป่วย (ได้รับค่าจ้าง)**: `30 วัน/ปี`
- **ลาพักร้อน** (คำนวณตามอายุงานจาก `Employees.Start_Date` รอบ 1 ม.ค. – 31 ธ.ค. ปรับเพดานอัตโนมัติเมื่อครบรอบระหว่างปี):
  - `< 6 เดือน`: `1 วัน` · `6 เดือน – < 1 ปี`: `4 วัน` · `1 – < 2 ปี`: `6 วัน` · `2 – < 3 ปี`: `7 วัน` · `3 – < 5 ปี`: `9 วัน` · `≥ 5 ปี`: `12 วัน`
- **กฎแจ้งล่วงหน้าลาพักร้อน**: ต้องยื่นล่วงหน้าอย่างน้อย **`21 วัน`** (ปรับได้ใน Settings); หากน้อยกว่า 21 วัน ต้องเปิด **ข้อยกเว้นกรณีพิเศษ** พร้อมเหตุผล และจะติดป้าย `[ข้อยกเว้น: แจ้งล่วงหน้า < 21 วัน]` ให้ผู้บริหารพิจารณา

### ออกกองถ่าย (On Location QR)
- ใช้ได้ทั้งโปรเจกต์ตามตาราง (`Projects` sheet) และ **ตั้งชื่อโปรเจกต์เอง** พร้อมบันทึกผู้เปิด QR (Project Leader) และแจ้งเตือน Admin หลังบ้าน
- Dynamic QR อายุ **`60 วินาที`** และบังคับรัศมี **`100 เมตร`** จากพิกัด GPS ของเครื่องหัวหน้ากองที่เปิด QR
- แยกโหมด **เข้างาน / ออกงาน** ชัดเจน รองรับการ **ส่งไม้ต่อ Leader** (คนหนึ่งเปิดเช้า อีกคนเปิดเย็น) และมีปุ่ม **Self Check-in / Check-out** บนเครื่องที่เปิด QR

### Payroll & e-Slip (อัตราปี 2569 / 2026)
- เก็บข้อมูลในแท็บ `Payroll_Monthly` (19 คอลัมน์) รองรับสร้างงวดอัตโนมัติ แก้ไขรายคน และนำเข้า Excel
- ประกันสังคม (SSO) คำนวณ **`5%` ของฐานค่าจ้าง (เพดาน `17,500 บาท`) สูงสุด `875 บาท/เดือน`**
- เมื่อกด **Publish** ระบบจะส่งการ์ดแจ้งสลิปเงินเดือนแบบขนานเข้าแชท LINE พนักงาน และเปิดดูฉบับเต็มได้ที่ `slip.html` หลังยืนยัน **PIN**

---

## ความปลอดภัย & สิทธิ์การใช้งาน 3 ระดับ (3-Tier RBAC)

- **`SUPER_ADMIN`**: สิทธิ์สูงสุด จัดการได้ทุกส่วน รวมถึง `Admin_Users`, `Audit_Log`, Security Settings และลบพนักงาน (`deleteEmployee`)
- **`HR`**: จัดการพนักงาน, วันลา/ปรับยอดวันลา, `Payroll_Monthly`, อนุมัติคำร้อง, ปรับเวลา (บังคับระบุเหตุผลลง `Audit_Log`), รายงานย้อนหลัง, วันหยุด/Hybrid
- **`LEADER`**: เปิด QR ออกกองถ่าย (`location-qr.html`) และกด Self Check-in/out ประจำกอง
- **Executive Login**: เข้านอก LINE ได้ผ่าน `Username` / `Password` ในแท็บ `Admin_Users` (Session Token TTL 6 ชม.)
- **Password / PIN Hashing**: Salted SHA-256 (`sha256$<salt>$<hex>`) แบบ **zero-downtime auto-upgrade** (แปลงจาก plaintext อัตโนมัติเมื่อล็อกอิน/ยืนยันผ่านครั้งแรก)
- **ตัวเลือกเสริมความปลอดภัยใน Settings → Security**: `WFH_REQUIRE_APPROVAL` (ค่าเริ่มต้น `true`), `STRICT_LIFF_TOKEN`, `WEBHOOK_SECRET`, `KIOSK_API_KEY`

---

## ฐานข้อมูล Google Sheets (15 แท็บหลัก + `System_Errors`)

`Employees` (14 คอลัมน์: **Col D = Nickname**), `Admin_Users`, `Projects`, `Payroll_Monthly`, `Logs`, `Logs_YYYY_MM`, `Monthly_Summary`, `Leaves`, `Corrections`, `Requests`, `Holidays`, `Settings`, `QR_Tokens`, `Audit_Log` (และ `System_Errors` สร้างอัตโนมัติเมื่อมีข้อผิดพลาด) — ดูโครงสร้างคอลัมน์และแนวทางดูแลทั้งหมดใน [`docs/ADMIN_HR_MANUAL.md`](docs/ADMIN_HR_MANUAL.md)

---

## ขั้นตอนการ Build, Deploy และดูแลระบบ

```bash
# 1. Build Tailwind CSS (ทุกครั้งที่เพิ่ม/แก้คลาส Tailwind ในไฟล์ HTML/JS)
npm run build:css

# 2. ตรวจสอบ syntax ฝั่ง JS / Backend
node --check backend/Code.js js/config.js js/ui.js js/liff-session.js

# 3. Deploy Backend (Google Apps Script ผ่าน clasp)
cd backend
clasp push --force
clasp deploy -i AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU -d "<สรุปการแก้ไข>"

# 4. Push Frontend & เอกสารขึ้น GitHub Pages
cd ..
git add -A
git commit -m "<ข้อความ commit>"
git push origin main
```

**การตั้งค่าครั้งแรกใน Google Apps Script Editor:**
1. รัน `setupSheets()` 1 ครั้ง เพื่อสร้างแท็บฐานข้อมูลมาตรฐานที่ขาดหาย
2. รัน `setupDailyTriggers()` 1 ครั้ง เพื่อติดตั้ง Trigger แจ้งเตือน `13:01 น.`, `21:00 น.`, และสำรองข้อมูลอัตโนมัติวันที่ 1 ของเดือน (`03:00 น.` เก็บใน Google Drive โฟลเดอร์ `MESATI_HR_Backups` ล่าสุด 12 เดือน)
3. แนะนำตั้ง **UptimeRobot** หรือ **cron-job.org** ยิง `GET <API_URL>?action=ping` ทุก 5 นาที เพื่อลด Cold Start ของ Apps Script