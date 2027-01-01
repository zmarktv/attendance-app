# คู่มือผู้ดูแลระบบ MESATI Smart HR (ฉบับ HR, Admin, ผู้บริหาร & IT Ops)

คู่มือนี้ครอบคลุมการใช้งานหน้า **`admin.html`**, การอนุมัติผ่าน **LINE OA**, การจัดการเงินเดือน (`Payroll_Monthly`), ความปลอดภัย และงานดูแลระบบ Google Sheets / Apps Script อัปเดตล่าสุด: **1 มกราคม 2570 (2027)**

---

## 1. การเข้าสู่ระบบ & ตารางสิทธิ์ 3 ระดับ (3-Tier RBAC)

เปิดหน้า `https://zmarktv.github.io/attendance-app/admin.html` รองรับ 2 ช่องทาง:
1. **LINE LIFF Login:** สำหรับพนักงานที่คอลัมน์ `Role` ในแท็บ `Employees` เป็น `Admin`, `HR` หรือ `Super Admin`
2. **Executive Login (Username / Password):** สำหรับผู้บริหารหรือ HR ที่เปิดผ่านคอมพิวเตอร์นอก LINE (ใช้บัญชีในแท็บ `Admin_Users`, Token หมดอายุอัตโนมัติใน **6 ชั่วโมง**) — กดปุ่ม **ออกจากระบบ** เพื่อล้าง Token และข้อมูลจากหน่วยความจำ

| ฟีเจอร์ / สิทธิ์ | `SUPER_ADMIN` | `HR` | `LEADER` |
| :--- | :---: | :---: | :---: |
| เปิด QR ออกกองถ่าย & Self Check-in/out (`location-qr.html`) | ✅ | ✅ | ✅ |
| Daily Overview, Logs, Monthly Report & Export Excel | ✅ | ✅ | ❌ |
| อนุมัติ/ไม่อนุมัติ ใบลา, WFH, แก้ไขเวลา, ขอยกเลิกใบลา | ✅ | ✅ | ❌ |
| เพิ่ม/แก้ไขพนักงาน, Reset PIN, เปลี่ยนสถานะ `Resigned` | ✅ | ✅ | ❌ |
| ปรับเวลาลงงาน & ปรับยอดวันลาด้วยมือ (Manual Adjust + เหตุผล) | ✅ | ✅ | ❌ |
| จัดการ `Projects`, `Holidays` & `Hybrid (WFH)`, `Payroll_Monthly` | ✅ | ✅ | ❌ |
| ลบพนักงาน (`deleteEmployee`) | ✅ | ❌ | ❌ |
| ดู **`Audit Log`** | ✅ | ❌ | ❌ |
| ตั้งค่า Security (`STRICT_LIFF_TOKEN`, `WEBHOOK_SECRET`, `KIOSK_API_KEY`) | ✅ | ❌ | ❌ |
| จัดการบัญชีผู้บริหาร (`Admin_Users`) | ✅ | ❌ | ❌ |

---

## 2. คู่มือแต่ละแท็บในหน้า Admin Dashboard (`admin.html`)

### 2.1 Daily Overview (ภาพรวมประจำวัน)
- ดึงข้อมูลจริงจาก API `getDailyOverview` ตามวันที่ที่เลือก
- แสดงป้ายสถานะวันอัตโนมัติ: **วันหยุดบริษัท (`🎉`)**, **วันทำงาน Hybrid/WFH (`🏠`)**, **วันหยุดสุดสัปดาห์**, และ **ตารางกองถ่าย (`🎬`)**
- กดที่การ์ด KPI (มาทำงาน, สาย, Extra Effort, ลา, ยังไม่เข้า) เพื่อกรองรายชื่อได้ทันที
- ปุ่ม **ปรับเวลา (Adjust):** ใช้แก้เวลาเข้า/ออกให้พนักงานรายวัน โดย **บังคับกรอกเหตุผล** และระบบจะบันทึกลง **`Audit_Log`** พร้อมคำนวณสถิติรายเดือนใหม่

### 2.2 Approvals (ศูนย์อนุมัติคำร้อง + LINE OA)
- รวมคำร้อง **ใบลา**, **ขอยกเลิกใบลา (`CancelRequested`)**, **WFH**, และ **แก้ไขเวลา** พร้อม Pagination (25 รายการ/หน้า)
- กด **ไม่อนุมัติ** จะเปิดกล่องกรอก **เหตุผลที่ไม่อนุมัติ** ซึ่งจะถูกบันทึกลงชีตและส่งเข้าการ์ดสรุปในแชท LINE พนักงาน
- รายการ **`CancelRequested`** ต้องกดอนุมัติ/ปฏิเสธทีละใบ (ระบบกันไว้ไม่ให้รวมใน Bulk Approve เพื่อป้องกันกดพลาด)
- **การอนุมัติในแชท LINE OA:** Admin จะได้รับการ์ดแยกใบละ 1 Request ID (ไม่ปนกัน) หรือพิมพ์คำสั่ง **`รายการรออนุมัติ`** ในแชทเพื่อเรียกคิวที่ค้างอยู่ (ถ้าเกิน 5 รายการจะแสดง 4 การ์ด + 1 ข้อความสรุปลิงก์เปิดหน้า `admin.html`)

### 2.3 Attendance Logs & Monthly Report (ประวัติย้อนหลัง & รายงาน Excel)
- **Attendance Logs:** ค้นหาย้อนหลังข้ามเดือน/ปีจาก `Logs_YYYY_MM` กรองตามประเภท (`Office`, `On Location`, `WFH`), แผนก, สถานะ และคำค้น พร้อมปุ่ม **Export All Excel (`.xlsx`)**
- **Monthly Report:** สรุปสถิติรายเดือนต่อพนักงาน (วันทำงาน, สาย/นาทีสาย, Extra Effort, วันลาแยกประเภทตามช่วงวันที่ถูก clamp ในเดือน, ยอดวันลาคงเหลือตามอายุงาน) พร้อม Export Excel

### 2.4 Employees (ทะเบียนพนักงาน — โครงสร้าง 14 คอลัมน์)
- รองรับกรองตามแผนก, สิทธิ์ (`Employee` / `HR` / `Admin`), และสถานะ (`Active` / `Inactive` / `Resigned`)
- **Offboarding (พนักงานลาออก):** ให้เปลี่ยนสถานะเป็น **`Resigned`** หรือ **`Inactive`** แทนการลบ — ระบบจะเก็บประวัติย้อนหลังในรายงานและ Payroll ไว้ครบ แต่บล็อกการล็อกอิน เช็กอิน ยื่นคำขอ และการส่งแจ้งเตือน LINE ทันที
- **Reset PIN:** ตั้ง PIN ชั่วคราวใหม่ให้พนักงานที่ลืมรหัสหรือถูกบล็อก rate limit (ระบบจะแปลงเป็น Salted SHA-256 เมื่อใช้งาน)
- **Adjust Balance:** ปรับเพิ่ม/ลดโควตาวันลาคงเหลือรายคน (เก็บ delta ใน `ScriptProperties` `LEAVE_BAL_ADJ_<ปี>_<EmpID>` และนำไปใช้คำนวณทุกหน้าทั้งฝั่งพนักงานและรายงาน)
- **Delete Employee (`SUPER_ADMIN`):** ใช้เฉพาะรายการสร้างผิดจริง

### 2.5 Projects (ตารางออกกองถ่าย On Location)
- สร้าง/แก้ไข/ยกเลิกตารางออกกองถ่าย (`Project_Date`, `Project_Name`, `Call_Time`, `Leader_EmpID`)
- พนักงานที่เปิด `location-qr.html` สามารถเลือกจากตารางนี้ **หรือพิมพ์ชื่อโปรเจกต์เอง** ได้ โดยระบบจะบันทึกชื่อ Leader ผู้เปิด QR และแจ้งเตือน Admin หลังบ้าน

### 2.6 Payroll (ระบบเงินเดือน 2026 & เผยแพร่สลิป e-Slip)
1. เลือกงวดเดือน (`YYYY-MM`) และกด **สร้างงวดเงินเดือน (Generate)** เพื่อดึงฐานเงินเดือน, เบี้ยขยัน, และนาทีสายจากรายงานมาตั้งต้น
2. ระบบคำนวณ **ประกันสังคมปี 2569 (SSO)** อัตโนมัติที่ **`5%` จากฐานค่าจ้าง (เพดาน `17,500 บาท`) = สูงสุด `875 บาท/เดือน`** และคำนวณ `Net_Pay` แบบสดๆ
3. สามารถ **แก้ไขรายคน** หรือ **Import Excel** (ดาวน์โหลดเทมเพลตได้จากหน้านี้) เพื่อใส่ OT/โบนัส, ภาษี, หักมาสาย/ขาดงาน และหมายเหตุ HR
4. เมื่อตรวจยอดเสร็จแล้วกด **Publish** — สถานะจะเปลี่ยนเป็น `Published`, พนักงานจะเปิดดูสลิปใน `slip.html` ได้ทันที, และระบบจะส่งการ์ดแจ้งเตือนเข้าแชท LINE แบบขนาน

### 2.7 Audit Log (`SUPER_ADMIN` เท่านั้น)
- ตรวจสอบย้อนหลังว่าใคร (`Actor` + `ActorRole`) แก้ไขอะไร (`Action` + `Target`) ค่าเดิม (`Before`) → ค่าใหม่ (`After`) และเหตุผล (`Reason`) เช่น การแก้เวลา, ปรับยอดวันลา, แก้เงินเดือน, ลบพนักงาน, เปลี่ยนการตั้งค่าความปลอดภัย

### 2.8 Settings (ตั้งค่าระบบ 5 ส่วน)
1. **Geofence:** เปิด/ปิดและตั้งพิกัด Latitude/Longitude + รัศมี (ปัจจุบัน `18.672329, 100.77699`, รัศมี `100 ม.`)
2. **Holidays & Hybrid (WFH):**
   - ประเภท **`วันหยุดนักขัตฤกษ์` / `วันหยุดบริษัท`** → Day-Off (`HOL-YYYYMMDD`) ไม่นับวันทำงาน งดแจ้งเตือน 13:01 น.
   - ประเภท **`Hybrid (WFH)`** → วันทำงานปกติ (`HYB-YYYYMMDD`) พนักงานเช็กอิน WFH ได้ทันทีไม่ต้องขออนุมัติล่วงหน้า
   - ปุ่มเพิ่มวันหยุดไทยอัตโนมัติ (สำหรับปี `2027` จะโหลดทั้ง 18 Day-Off + 9 Hybrid ของ Mesati Production ครบ 27 วัน)
3. **LINE Integration:** ตั้งค่า Channel Access Token และสั่งสร้าง Rich Menu 6 ปุ่ม
4. **Leave Policy:** กำหนดโควตาลากิจ (`7`), ลาป่วย (`30`), เกณฑ์แจ้งล่วงหน้าลาพักร้อน (`21 วัน`) และอายุงานขั้นต่ำ
5. **Security & Admin Users (`SUPER_ADMIN`):**
   - **`WFH_REQUIRE_APPROVAL`**: เปิด/ปิดการบังคับขออนุมัติก่อน WFH Check-in (ค่าเริ่มต้น `true`)
   - **`STRICT_LIFF_TOKEN`**: บังคับตรวจ LINE ID Token จาก LIFF (แนะนำเปิด `true` หลังทดสอบใช้งานจริงครบทุกคน)
   - **`WEBHOOK_SECRET`**: คีย์ลับสำหรับแนบท้าย URL Webhook (`?secret=<KEY>`)
   - **`KIOSK_API_KEY`**: คีย์สำหรับหน้าจอ iPad QR (`qr.html?kioskKey=<KEY>`)
   - จัดการบัญชี **`Admin_Users`** (เพิ่ม/ปิด/เปลี่ยนรหัสผ่านผู้บริหาร)

---

## 3. โครงสร้างฐานข้อมูล Google Sheets (15 แท็บปัจจุบัน)

| แท็บ | คอลัมน์ | หน้าที่ | ลบได้ไหม |
| :--- | :---: | :--- | :---: |
| `Employees` | 14 | ทะเบียนพนักงาน (`A=UserID, B=EmpID, C=Name, D=Nickname, E=Role, F=PIN, G=Salary, H=Allowance, I=Department, J=Start_Date, K=Status, L–N=Leave Balances`) | ❌ |
| `Admin_Users` | 5 | บัญชีผู้บริหารสำหรับ Executive Login (`Username, Password, Display_Name, Role, Status`) | ❌ |
| `Projects` | 6 | ตารางออกกองถ่าย (`Project_ID, Project_Date, Project_Name, Call_Time, Leader_EmpID, Status`) | ❌ |
| `Payroll_Monthly` | 19 | เงินเดือนและ e-Slip รายเดือน | ❌ |
| `Logs` | 9 | บันทึกเหตุการณ์ลงเวลาดิบทุกครั้ง | ❌ |
| `Logs_YYYY_MM` | 12 | สรุปลงเวลา 1 แถว/คน/วัน แยกตามเดือน (เช่น `Logs_2026_12`, `Logs_2027_01`) | ❌ |
| `Monthly_Summary` | 9 | สรุปสถิติรายเดือนต่อพนักงาน | ❌ |
| `Leaves` | 9 | คำร้องขอลาหยุดทั้งหมด | ❌ |
| `Corrections` | 11 | คำร้องแจ้งลืมลงเวลา / แก้ไขเวลา / ขออนุญาต WFH | ❌ |
| `Requests` | 8 | ตารางรวมสถานะคำร้องสำหรับ LINE OA Postback | ❌ |
| `Holidays` | 5 | วันหยุดนักขัตฤกษ์, วันหยุดบริษัท (`HOL-`) และวัน Hybrid/WFH (`HYB-`) | ❌ |
| `Settings` | 6 | ตั้งค่า Geofence และคอนฟิกระบบ | ❌ |
| `QR_Tokens` | 8 | Token ชั่วคราวของ Dynamic QR (Office 30วิ / Location 60วิ) | ❌ |
| `Audit_Log` | 8 | ประวัติการแก้ไขสำคัญและเปลี่ยนสิทธิ์/การตั้งค่า | ❌ |
| `System_Errors` | — | บันทึก error หลังบ้านและ LINE API (สร้างอัตโนมัติเมื่อเกิด error) | ❌ |

---

## 4. คู่มือปฏิบัติการสำหรับ IT / เจ้าของระบบ

1. **ติดตั้ง/รีเฟรช Time-Driven Triggers:** เปิด Google Apps Script Editor → เลือก **`setupDailyTriggers`** → กด **Run** 1 ครั้ง (จะลบ trigger ทุก 1 นาทีเดิม และติดตั้ง `cronRun1301Reminder`, `cronRun2100Reminder`, และ `autoBackupSpreadsheet` วันที่ 1 เวลา 03:00 น. แทน)
2. **ลด Cold Start ของ API (แนะนำ):** ตั้งบริการฟรีอย่าง **UptimeRobot** หรือ **cron-job.org** ยิง `GET <API_URL>?action=ping` ทุก **5 นาที**
3. **สำรองข้อมูลอัตโนมัติ:** ระบบสำรอง Google Sheets ลง Google Drive โฟลเดอร์ **`MESATI_HR_Backups`** ชื่อ `Backup_MESATI_HR_YYYY-MM` เดือนละ 1 ครั้ง (กันสร้างไฟล์ซ้ำและเก็บย้อนหลัง 12 เดือนล่าสุด)
4. **แนวทางเปิด Security Flags ทีละขั้น (ไม่ให้ระบบสะดุด):**
   - ขั้น 1: ให้พนักงานทั้งหมดผูกบัญชี LINE (`EmpID + PIN`) ให้ครบก่อน
   - ขั้น 2: ตั้งค่า `WEBHOOK_SECRET` และอัปเดต Webhook URL ใน LINE Developers Console เป็น `<API_URL>?secret=<KEY>`
   - ขั้น 3: ตั้งค่า `KIOSK_API_KEY` และเปิดหน้าจอ iPad ด้วย `qr.html?kioskKey=<KEY>`
   - ขั้น 4: เปิด `STRICT_LIFF_TOKEN = true` และทดสอบเช็กอิน/ยื่นลา 1 รอบ
5. **แนวทางแยกตัวพัฒนา (Staging) กับตัวจริง (Production):** สร้าง Google Sheets + GAS Project + Git branch `staging` แยกไว้ทดสอบฟีเจอร์ใหม่ก่อน `clasp deploy` ทับ Deployment ID จริง
