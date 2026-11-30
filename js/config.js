// ============================================================================
// ⚙️ ไฟล์ตั้งค่าส่วนกลาง (Central Configuration)
// แก้ไขค่าที่ไฟล์นี้จุดเดียว มีผลกับทุกหน้าในระบบ (index, qr, leave, admin, slip)
// ============================================================================

const CONFIG = {
  // รหัส LINE LIFF ID จาก LINE Developers Console
  LIFF_ID: "2012876513-5YwLjsAl",

  // Web App URL (/exec) จากการ Deploy Google Apps Script
  API_URL: "https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec",

  // ชื่อสาขาเริ่มต้น (สามารถ override ผ่าน URL parameter ?branch=... ได้)
  DEFAULT_BRANCH: "Main_Branch",

  // เวลาเริ่มงานมาตรฐาน (ใช้คำนวณการมาสายในหน้า Admin Dashboard)
  WORK_START_TIME: "09:00:00",

  // อายุของรหัส Dynamic QR Code (วินาที)
  QR_REFRESH_INTERVAL: 30,

  // โควตาวันลาเริ่มต้นต่อปี (วัน)
  LEAVE_QUOTA: {
    "ลาป่วย": 30,
    "ลากิจ": 6,
    "ลาพักร้อน": 6
  }
};

// Export สำหรับใช้งานแบบ Global ในทุกหน้า HTML
window.APP_CONFIG = CONFIG;
const LIFF_ID = CONFIG.LIFF_ID;
const API_URL = CONFIG.API_URL;
const DEFAULT_BRANCH = CONFIG.DEFAULT_BRANCH;
