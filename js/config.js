// ============================================================================
// ⚙️ ไฟล์ตั้งค่าส่วนกลาง (Central Configuration)
// แก้ไขค่าที่ไฟล์นี้จุดเดียว มีผลกับทุกหน้าในระบบ (index, qr, leave, admin, slip)
// ============================================================================

const CONFIG = {
  // รหัส LINE LIFF ID จาก LINE Developers Console
  LIFF_ID: "2012876513-5YwLjsAl",

  // Web App URL (/exec) จากการ Deploy Google Apps Script
  API_URL: "https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec",

  // URL ของเว็บไซต์บน GitHub Pages (ใช้สร้างลิงก์ปุ่มกดอนุมัติในการ์ด LINE Flex Message)
  APP_BASE_URL: "https://zmarktv.github.io/attendance-app",

  // ชื่อสาขาเริ่มต้น (สามารถ override ผ่าน URL parameter ?branch=... ได้)
  DEFAULT_BRANCH: "Main_Branch",

  // เวลาเริ่มงานมาตรฐาน (ใช้คำนวณการมาสายในหน้า Admin Dashboard)
  WORK_START_TIME: "09:00:00",

  // อายุของรหัส Dynamic QR Code (วินาที)
  QR_REFRESH_INTERVAL: 30,

  // 📍 ตั้งค่าระบบล็อกพิกัด GPS (Geofencing)
  GEOFENCE: {
    ENABLED: true,             // บังคับเปิด GPS และตรวจระยะห่างทุกครั้งก่อนเช็กอิน-เช็กเอาท์
    LAT: null,                 // พิกัดละติจูดจุดเช็กอินเริ่มต้น (เช่น 13.7563)
    LNG: null,                 // พิกัดลองจิจูดจุดเช็กอินเริ่มต้น (เช่น 100.5018)
    RADIUS_METERS: 100         // รัศมีที่อนุญาตให้เช็กอินได้ (เมตร)
  },

  // 💬 ตั้งค่าระบบแจ้งเตือนเข้าแชท LINE OA
  LINE_NOTIFY: {
    SEND_CHAT_MESSAGE: true,   // ส่งการ์ด Flex Message เข้าห้องแชท LINE OA อัตโนมัติผ่าน liff.sendMessages()
    PUSH_TO_ADMINS: true       // ส่ง Push Message แจ้งเตือนหัวหน้า (Role = Admin) ทุกคนพร้อมปุ่มกดอนุมัติทันที
  },

  // โควตาวันลาเริ่มต้นต่อปี (วัน)
  LEAVE_QUOTA: {
    "ลาป่วย": 30,
    "ลากิจ": 6,
    "ลาพักร้อน": 6
  }
};

// ฟังก์ชันคำนวณระยะห่างระหว่างพิกัด GPS 2 จุด (Haversine Formula) คืนค่าเป็นเมตร
function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000; // รัศมีโลก (เมตร)
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

// Export สำหรับใช้งานแบบ Global ในทุกหน้า HTML
window.APP_CONFIG = CONFIG;
window.calculateDistanceMeters = calculateDistanceMeters;
const LIFF_ID = CONFIG.LIFF_ID;
const API_URL = CONFIG.API_URL;
const DEFAULT_BRANCH = CONFIG.DEFAULT_BRANCH;
const APP_BASE_URL = CONFIG.APP_BASE_URL;
