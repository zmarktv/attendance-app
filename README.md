# 🕒 MESATI — Smart HR System
## Final Development Requirement Brief Edition (`Simple, Friendly & Flexible`)

ระบบบริหารจัดการการลงเวลาทำงานและการลาของพนักงาน โดยใช้ **LINE Official Account** เป็นช่องทางหลักสำหรับการลงเวลา ตรวจสอบข้อมูล (ผ่าน LINE Message โดยตรง) และรับการแจ้งเตือน ส่วนงานที่ต้องกรอกข้อมูลหลายขั้นตอน เช่น การยื่นใบลา หรือการขอแก้ไขเวลา ให้ดำเนินการผ่าน **Employee Web Application** และบริหารจัดการผ่าน **Admin Web Dashboard**

---

## 📁 โครงสร้างระบบ 3 ส่วนหลัก (Section 01 & 24)

```text
attendance-app/
├── index.html          # [LINE / Employee Hub] หน้าหลัก สแกน QR อัตโนมัติ, ส่ง Leave Balance & My Attendance เข้าแชท LINE
├── qr.html             # [Office QR Display] หน้าจอ iPad กลางสำนักงาน (03.00–13.00 Check-in / 13.01–02.59 Check-out)
├── location-qr.html    # [On Location QR] หน้าเปิด Mobile QR สำหรับ Project Leader กำหนดชื่อโปรเจกต์และเวลานัดกองถ่าย
├── wfh.html            # [WFH Portal] หน้าลงเวลานอกสถานที่ (Check-in พร้อมส่ง Location / Check-out) และส่งคำร้องขอ WFH
├── leave.html          # [Employee Web App] หน้ายื่นใบลา (เต็มวัน / ครึ่งวันเช้า-บ่าย), คำนวณวันทำงาน และขอยกเลิกวันลา
├── correction.html     # [Employee Web App] หน้าแจ้งลืมลงเวลา (13.01 / 21.00) และขอแก้ไขเวลาย้อนหลัง
├── slip.html           # [Employee Web App] หน้าเปิดดูสลิปเงินเดือนดิจิทัล (e-Slip) แบบใส่รหัส PIN
├── admin.html          # [Admin Web Dashboard] Daily Overview, จัดการพนักงาน, อนุมัติคำร้อง, ตั้งค่าระบบ & Export Excel (.xlsx)
├── js/
│   └── config.js       # ไฟล์ตั้งค่าส่วนกลาง (LIFF_ID, API_URL, เงื่อนไขเวลาทำงาน Section 03, ข้อความ Smart Messaging Section 05)
├── Code.gs             # โค้ด Google Apps Script (Central Backend & API, LINE Messaging API Push Notification, 13.01 & 21.00 Triggers)
└── README.md           # คู่มือสถาปัตยกรรมระบบและการตั้งค่าครบทุกส่วน
```

---

## 🕒 เงื่อนไขเวลาทำงาน & Smart Messaging (Section 03, 05 & 06)

| รายการ | เงื่อนไขเวลา | ข้อความตอบกลับ & การแจ้งเตือนอัตโนมัติผ่าน LINE |
| :--- | :--- | :--- |
| **เวลาเริ่มงาน – เลิกงาน** | `10.00 – 18.00 น.` | เวลาทำงานมาตรฐานของบริษัท (แก้ไขได้ผ่านระบบหลังบ้าน) |
| **Early Bird** | ก่อน `09.30 น.` | *"Early Bird! ☀️ เช็กอินสำเร็จ เวลา ... ขอบคุณที่เริ่มต้นวันแต่เช้า..."* |
| **Normal Check-in** | `09.30 – 10.15 น.` | *"Good Morning! 😊 เช็กอินสำเร็จ เวลา ... ขอให้เป็นอีกหนึ่งวันที่ดีของการทำงานนะ"* |
| **Late Check-in** | หลัง `10.15 น.` | คำนวณนาทีสายจาก `10.00 น.` พร้อมแจ้งจำนวนครั้งที่สายของเดือนนี้ |
| **แจ้งเตือนลืม Check-in** | `13.01 น.` | ส่งการ์ดแจ้งเตือนพนักงานที่ยังไม่มี Check-in (ยกเว้นวันหยุดและผู้ที่ได้รับอนุมัติลา) |
| **Early Check-out** | ก่อน `18.00 น.` | *"เช็กเอาต์สำเร็จ เวลา ... วันนี้คุณออกงานก่อนเวลาปกติ ระบบบันทึกข้อมูลเรียบร้อยแล้วนะ"* |
| **Normal Check-out** | `18.00 – 19.00 น.` | *"Great Work Today! 👋 เช็กเอาต์สำเร็จ เวลา ... ขอบคุณสำหรับความตั้งใจในวันนี้..."* |
| **Extra Effort** | หลัง `19.00 น.` | *"Thank You for Going the Extra Mile! 💛 ... Extra Effort ครั้งที่ X ของเดือนนี้"* |
| **แจ้งเตือนลืม Check-out** | `21.00 น.` | ส่งการ์ดแจ้งเตือนพนักงานที่เช็กอินแล้วแต่ยังไม่มีข้อมูลเช็กเอาต์ พร้อมปุ่มแก้ไขเวลา/เช็กเอาต์ทันที |
| **Cross-midnight** | `00.00 – 02.59 น.` | การเช็กเอาต์หลังเที่ยงคืนถึง 02.59 น. นับเป็นวันทำงานก่อนหน้าอัตโนมัติ |

---

## 📱 การตั้งค่า LINE Rich Menu 6 ปุ่ม (Section 09, 17 & 25: LINE vs Web)

เพื่อให้สอดคล้องกับหลักการ **"ให้พนักงานเปิด Web Application น้อยที่สุด ใช้ LINE Message ให้มากที่สุด"** สามารถตั้งค่าปุ่ม Rich Menu ทั้ง 6 ปุ่มดังนี้:

| ปุ่มเมนู | การทำงาน (LINE vs Web) | ลิงก์สำหรับตั้งค่าใน LINE Official Account Manager |
| :--- | :--- | :--- |
| **1. Check-in / Out** | เปิดกล้องสแกน QR Code / หน้าหลัก | `https://liff.line.me/2013099942-yViZrXCF` |
| **2. WFH** | ลงเวลานอกสถานที่และขออนุญาต WFH | `https://zmarktv.github.io/attendance-app/wfh.html` |
| **3. Leave Request** | เปิด Employee Web App สำหรับยื่นใบลา | `https://zmarktv.github.io/attendance-app/leave.html` |
| **4. Leave Balance** | ส่งวันลาคงเหลือกลับเป็น **LINE Message** ทันที | `https://zmarktv.github.io/attendance-app/index.html?quickView=leaveBalance` |
| **5. My Attendance** | ส่งสถิติรายเดือนกลับเป็น **LINE Message** ทันที | `https://zmarktv.github.io/attendance-app/index.html?quickView=myAttendance` |
| **6. Correction** | เปิดหน้าแจ้งลืมลงเวลาหรือขอแก้ไขข้อมูล | `https://zmarktv.github.io/attendance-app/correction.html` |

---

## ⚙️ ขั้นตอนการติดตั้งและอัปเดต Backend (`Code.gs`)

1. เปิดไฟล์ Google Sheets ไปที่เมนู **Extensions > Apps Script**
2. คัดลอกโค้ดทั้งหมดจากไฟล์ [`Code.gs`](Code.gs) ไปวางทับแล้วกดบันทึก
3. เลือกฟังก์ชัน `setupSheets` แล้วกด **Run** 1 ครั้งเพื่อสร้างแท็บฐานข้อมูลทั้งหมดอัตโนมัติ
4. เลือกฟังก์ชัน `setupDailyTriggers` แล้วกด **Run** 1 ครั้งเพื่อเปิดระบบแจ้งเตือนอัตโนมัติเวลา **13.01 น. (ลืม Check-in)** และ **21.00 น. (ลืม Check-out)**
5. กด **Deploy > Manage deployments > แก้ไข (รูปดินสอ) > Version: New version > Deploy**