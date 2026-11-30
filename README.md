# 🕒 LINE LIFF Attendance & Mini-HR System

ระบบลงเวลาเข้า-ออกงาน (Check-in / Check-out) และบริหารงานบุคคลขนาดย่อมผ่าน **LINE LIFF** เชื่อมต่อฐานข้อมูล **Google Sheets** แบบเรียลไทม์ (โฮสต์ฟรี 100% บน GitHub Pages)

---

## 📁 โครงสร้างไฟล์ใน GitHub Repository (`attendance-app`)

โครงสร้างไฟล์ในโปรเจกต์รองรับทั้งระบบลงเวลาด้วย Dynamic QR Code, ระบบยื่นใบลา, HR Admin Dashboard และสลิปเงินเดือนดิจิทัล (e-Slip):

```text
attendance-app/
├── index.html          # [พนักงาน] หน้าหลักสำหรับสแกน QR / เช็คอิน-เช็คเอาท์ / ดูประวัติและสถิติ
├── qr.html             # [จุดสแกนหน้าร้าน] หน้าจอแสดง Dynamic QR Code (เปลี่ยนรหัสทุก 30 วินาที)
├── leave.html          # [เฟส 2 - พนักงาน] หน้ายื่นใบลา (ลาป่วย/ลากิจ/พักร้อน) และเช็กโควตาวันลา
├── admin.html          # [เฟส 3 - HR] หน้า Dashboard หลังบ้านสำหรับแอดมิน ดูคนมาสาย และอนุมัติใบลา
├── slip.html           # [เฟส 3 - พนักงาน] หน้าเปิดดูสลิปเงินเดือนดิจิทัล (e-Slip) แบบใส่รหัส PIN
├── js/
│   └── config.js       # ไฟล์เก็บค่าตั้งต้นส่วนกลาง (LIFF_ID, API_URL, BRANCH) แก้จุดเดียวใช้ได้ทุกหน้า
├── Code.gs             # โค้ด Google Apps Script (Backend API) สำหรับนำไปวางใน Google Sheets
└── README.md           # คู่มือโครงสร้างโปรเจกต์และวิธีการตั้งค่าระบบ
```

---

## 🗄️ โครงสร้างฐานข้อมูล Google Sheets (`Attendance_System`)

สร้างไฟล์ Google Sheets และเตรียมแท็บ (Sheets) ด้านล่างให้ครบตามชื่อและหัวคอลัมน์ (แถวที่ 1) หรือรันฟังก์ชัน `setupSheets()` ในไฟล์ `Code.gs` เพื่อให้ระบบสร้างตารางอัตโนมัติ:

### 1. แท็บ `Employees` (ทะเบียนพนักงาน)
| คอลัมน์ A | คอลัมน์ B | คอลัมน์ C | คอลัมน์ D | คอลัมน์ E | คอลัมน์ F *(ทางเลือก)* | คอลัมน์ G *(ทางเลือก)* |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `UserID` | `EmpID` | `Name` | `Role` | `PIN` | `BaseSalary` | `Allowance` |
| *(ระบบเติมอัตโนมัติ)* | `EMP01` | `ณัฐพนธ์ ใจดี` | `Staff` / `Admin` | `1234` *(สำหรับดูสลิป)* | `25000` | `1500` |

### 2. แท็บ `QR_Tokens` (เก็บรหัส Dynamic QR ชั่วคราว)
| คอลัมน์ A | คอลัมน์ B | คอลัมน์ C |
| :--- | :--- | :--- |
| `Token` | `ExpireTime` | `Branch` |

### 3. แท็บ `Logs` (ประวัติการลงเวลาเข้า-ออก)
| คอลัมน์ A | คอลัมน์ B | คอลัมน์ C | คอลัมน์ D | คอลัมน์ E | คอลัมน์ F | คอลัมน์ G | คอลัมน์ H |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `Timestamp` | `Date` | `Time` | `EmpID` | `Name` | `Type` | `Branch` | `GPS` |

### 4. แท็บ `Leaves` *(สำหรับเฟส 2 - ระบบลางาน)*
| คอลัมน์ A | คอลัมน์ B | คอลัมน์ C | คอลัมน์ D | คอลัมน์ E | คอลัมน์ F | คอลัมน์ G |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `LeaveID` | `EmpID` | `Name` | `LeaveType` | `StartDate` | `EndDate` | `Status` |

---

## ⚙️ การเชื่อมต่อระบบ (Deployment Checklist)

1. **Google Apps Script (Backend API):**
   * นำโค้ด [`Code.gs`](Code.gs) ไปวางใน Apps Script ของไฟล์ Google Sheets (**Extensions > Apps Script**)
   * (แนะนำ) เลือกฟังก์ชัน `setupSheets` แล้วกด **Run** 1 ครั้งเพื่อสร้างแท็บทั้ง 4 แท็บพร้อมหัวตารางอัตโนมัติ
   * กด **Deploy > New deployment > Web app**
   * ตั้งค่า *Who has access* เป็น **Anyone** และคัดลอก **Web App URL (`/exec`)** มาใส่ในไฟล์ [`js/config.js`](js/config.js)
2. **GitHub Pages (Frontend Hosting):**
   * อัปโหลดไฟล์ HTML และโฟลเดอร์ `js/` ทั้งหมดขึ้น Repository
   * ไปที่ **Settings > Pages > Branch** เลือก `main` แล้วกด **Save**
   * จะได้ URL เว็บไซต์: `https://zmarktv.github.io/attendance-app/`
3. **LINE Developers Console (LIFF & Login):**
   * **แท็บ LIFF > Endpoint URL:** ใส่ `https://zmarktv.github.io/attendance-app/`
   * **แท็บ LINE Login > Callback URL:** ใส่ `https://zmarktv.github.io/attendance-app/`
   * เปลี่ยนสถานะ Channel จาก `Developing` เป็น **`Published`**

---

## 🔗 ลิงก์สำหรับนำไปใช้งานจริง

* **เปิดบนแท็บเล็ตหน้าร้าน (จุดสแกน QR):**
  `https://zmarktv.github.io/attendance-app/qr.html`
* **หน้า Dashboard สำหรับ HR / Admin:**
  `https://zmarktv.github.io/attendance-app/admin.html`
* **ลิงก์ใส่ในปุ่ม Rich Menu ของ LINE OA (หน้าพนักงาน):**
  `https://liff.line.me/2012876513-5YwLjsAl`