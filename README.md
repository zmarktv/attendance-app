# 🕒 MESATI — Smart HR System

ระบบบริหารจัดการการลงเวลาทำงานและการลาของพนักงานผ่าน **LINE Official Account (LINE LIFF & LINE Messaging API)** เชื่อมต่อฐานข้อมูล **Google Sheets** แบบเรียลไทม์ (โฮสต์ฟรี 100% บน GitHub Pages)

---

## 📁 โครงสร้างไฟล์ในโปรเจกต์ (`attendance-app`)

```text
attendance-app/
├── index.html          # [พนักงาน] หน้าหลัก สแกน QR อัตโนมัติ / เช็กอิน-เช็กเอาต์ / สถิติส่วนตัว & เมนู 6 ปุ่ม
├── qr.html             # [สำนักงาน - iPad] หน้าจอแสดง Dynamic QR Code (03.00–13.00 Check-in / 13.01–02.59 Check-out)
├── location-qr.html    # [ออกกองถ่าย] หน้าเปิด Mobile QR Code สำหรับ Project Leader กำหนดชื่อกองและเวลาเฉพาะโปรเจกต์
├── wfh.html            # [WFH] หน้าลงเวลาทำงานจากบ้าน (พร้อมส่ง Location) และส่งคำร้องขออนุญาต WFH
├── leave.html          # [ระบบวันลา] หน้าแจ้งลา (เต็มวัน / ครึ่งวันเช้า-บ่าย), ตรวจสอบโควตา และขอยกเลิกวันลา
├── correction.html     # [แจ้งแก้ไขเวลา] หน้าแจ้งลืม Check-in, ลืม Check-out หรือขอแก้ไขเวลาย้อนหลัง
├── slip.html           # [e-Slip] หน้าเปิดดูสลิปเงินเดือนดิจิทัลแบบใส่รหัส PIN พร้อมส่งการ์ดเข้าแชท LINE OA
├── admin.html          # [HR Admin] ระบบบริหารจัดการพนักงาน อนุมัติคำร้อง ตั้งค่าระบบ และดาวน์โหลดรายงาน Excel (.xlsx)
├── js/
│   └── config.js       # ไฟล์ตั้งค่าส่วนกลาง (LIFF_ID, API_URL, เงื่อนไขเวลาทำงาน 10.00-18.00 น., ข้อความ Smart Messaging)
├── Code.gs             # โค้ด Google Apps Script (Backend API & LINE Messaging API Push Notification)
└── README.md           # คู่มือโครงสร้างระบบและการตั้งค่าครบทุกส่วน
```

---

## 🕒 เงื่อนไขเวลาทำงาน & Smart Messaging (Section 03 & 04)

| รายการ | เงื่อนไขเวลา | การทำงานของระบบ & ข้อความตอบกลับอัตโนมัติ |
| :--- | :--- | :--- |
| **เวลาทำงานมาตรฐาน** | `10.00 – 18.00 น.` | เวลาเริ่มงาน 10.00 น. / เลิกงาน 18.00 น. |
| **Early Bird (เข้าเช้า)** | ก่อน `09.30 น.` | ตอบกลับให้กำลังใจยามเช้า ☀️ และเก็บสถิติ Early Bird |
| **Normal Check-in** | `09.30 – 10.15 น.` | ตอบกลับ Good Morning! 😊 |
| **Late Check-in (มาสาย)** | หลัง `10.15 น.` | คำนวณนาทีที่สายโดยนับจาก `10.00 น.` พร้อมแจ้งจำนวนครั้งที่สายของเดือนนี้ |
| **Early Check-out** | ก่อน `18.00 น.` | แจ้งบันทึกการออกงานก่อนเวลาปกติ |
| **Normal Check-out** | `18.00 – 19.00 น.` | ตอบกลับขอบคุณสำหรับความตั้งใจในวันนี้ 👋 |
| **Extra Effort 💛** | หลัง `19.00 น.` | ตอบกลับขอบคุณสำหรับความทุ่มเทพิเศษ และสะสมจำนวนครั้ง Extra Effort รายเดือน |
| **ทำงานข้ามคืน** | `00.00 – 02.59 น.` | การเช็กเอาต์หลังเที่ยงคืนจนถึง 02.59 น. ระบบนับเป็นวันทำงานของวันก่อนหน้าอัตโนมัติ |
| **แจ้งเตือนลืมเช็กเอาต์** | `21.00 น.` | ส่ง LINE แจ้งเตือนพนักงานที่เช็กอินแล้วแต่ยังไม่ได้เช็กเอาต์ พร้อมลิงก์แจ้งเวลาเลิกงานจริง |

---

## 📱 การตั้งค่าปุ่ม LINE Rich Menu 6 ปุ่ม (Section 07)

สามารถนำลิงก์ด้านล่างไปผูกกับปุ่มทั้ง 6 ช่องใน LINE Official Account Manager ได้ทันที:

1. **Check-in / Check-out (หน้าหลัก / สแกน QR):** `https://liff.line.me/2012876513-5YwLjsAl`
2. **WFH / นอกสถานที่:** `https://zmarktv.github.io/attendance-app/wfh.html`
3. **แจ้งลา (ลากิจ / ลาป่วย / พักร้อน):** `https://zmarktv.github.io/attendance-app/leave.html`
4. **วันลาคงเหลือ & ประวัติการลา:** `https://zmarktv.github.io/attendance-app/leave.html`
5. **My Attendance (สถิติ & ประวัติลงเวลา):** `https://zmarktv.github.io/attendance-app/index.html`
6. **แจ้งแก้ไขข้อมูล (ลืมลงเวลา / แก้เวลาย้อนหลัง):** `https://zmarktv.github.io/attendance-app/correction.html`

---

## ⚙️ ขั้นตอนการอัปเดต Google Apps Script (`Code.gs`)

1. เปิดไฟล์ Google Sheets ไปที่เมนู **Extensions > Apps Script**
2. คัดลอกโค้ดทั้งหมดจากไฟล์ [`Code.gs`](Code.gs) ไปวางทับแล้วกดบันทึก
3. *(แนะนำ)* เลือกฟังก์ชัน `setupSheets` แล้วกด **Run** 1 ครั้งเพื่อให้ระบบสร้างแท็บ `Employees`, `QR_Tokens`, `Logs`, `Leaves`, `Corrections`, และ `Settings` พร้อมหัวตารางครบอัตโนมัติ
4. *(แนะนำ)* เลือกฟังก์ชัน `setupDaily2100Trigger` แล้วกด **Run** 1 ครั้งเพื่อเปิดระบบส่ง LINE แจ้งเตือนคนลืมเช็กเอาต์ตอน 21.00 น. ทุกวัน
5. กด **Deploy > Manage deployments > แก้ไข (รูปดินสอ) > Version: New version > Deploy**