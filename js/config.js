// ============================================================================
// ⚙️ MESATI — Smart HR System (Central Configuration)
// แก้ไขค่าที่ไฟล์นี้จุดเดียว มีผลกับทุกหน้าในระบบ
// ============================================================================

const CONFIG = {
  APP_NAME: "MESATI — Smart HR System",

  // รหัส LINE LIFF ID จาก LINE Developers Console
  LIFF_ID: "2012876513-5YwLjsAl",

  // Web App URL (/exec) จากการ Deploy Google Apps Script
  API_URL: "https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec",

  // URL ของเว็บไซต์บน GitHub Pages
  APP_BASE_URL: "https://zmarktv.github.io/attendance-app",

  // ชื่อสาขา/สถานที่เริ่มต้น
  DEFAULT_BRANCH: "Office",

  // 🕒 เงื่อนไขเวลาทำงานตามข้อกำหนด MESATI (Section 3.1)
  SCHEDULE: {
    WORK_START_TIME: "10:00:00",        // เวลาเริ่มงานมาตรฐาน 10.00 น.
    WORK_END_TIME: "18:00:00",          // เวลาเลิกงานมาตรฐาน 18.00 น.
    EARLY_BIRD_BEFORE: "09:30:00",      // เข้างานเช้า (Early Bird) ก่อน 09.30 น.
    GRACE_PERIOD_UNTIL: "10:15:00",     // เข้างานปกติ 09.30 - 10.15 น. (หลัง 10.15 น. นับว่าสาย โดยคิดนาทีสายจาก 10.00 น.)
    EARLY_CHECKOUT_BEFORE: "18:00:00",  // ออกงานก่อนเวลา ก่อน 18.00 น.
    EXTRA_EFFORT_AFTER: "19:00:00",     // ความทุ่มเทพิเศษ (Extra Effort) หลัง 19.00 น.
    REMINDER_CHECKOUT_TIME: "21:00:00", // แจ้งเตือนลืมเช็กเอาต์ 21.00 น.
    CHECKIN_QR_START: "03:00:00",       // 03.00 - 13.00 น. แสดง QR สำหรับ Check-in
    CHECKIN_QR_END: "13:00:59"          // 13.01 - 02.59 น. แสดง QR สำหรับ Check-out (หลังเที่ยงคืนถึง 02.59 นับเป็นวันทำงานก่อนหน้า)
  },

  WORK_START_TIME: "10:00:00",

  // อายุของรหัส Dynamic QR Code (วินาที)
  QR_REFRESH_INTERVAL: 30,

  // 📍 ตั้งค่าระบบล็อกพิกัด GPS (Geofencing)
  GEOFENCE: {
    ENABLED: true,
    LAT: null,
    LNG: null,
    RADIUS_METERS: 100
  },

  // 💬 ตั้งค่าระบบแจ้งเตือนเข้าแชท LINE OA
  LINE_NOTIFY: {
    SEND_CHAT_MESSAGE: true,
    PUSH_TO_ADMINS: true
  },

  // โควตาวันลาเริ่มต้นต่อปี (วัน)
  LEAVE_QUOTA: {
    "ลาป่วย": 30,
    "ลากิจ": 6,
    "ลาพักร้อน": 6
  },

  // 💬 ชุดข้อความตอบกลับอัตโนมัติ (Smart Messaging System - Section 04)
  SMART_MESSAGES: {
    EARLY_BIRD: [
      "ขอบคุณที่เริ่มต้นวันแต่เช้า ขอให้วันนี้ทุกอย่างราบรื่นและเต็มไปด้วยไอเดียดี ๆ นะ ☀️",
      "เริ่มต้นวันใหม่ได้อย่างยอดเยี่ยม! ขอให้เป็นวันที่เต็มไปด้วยพลังบวกนะ ☀️"
    ],
    NORMAL_IN: [
      "Good Morning! ขอให้เป็นอีกหนึ่งวันที่ดีของการทำงานนะ 😊",
      "สวัสดีตอนเช้า! พร้อมลุยงานวันนี้ไปด้วยกันนะ 😊"
    ],
    LATE_IN: [
      "วันนี้คุณมาสาย {lateMinutes} นาที นับเป็นการมาสายครั้งที่ {lateCount} ของเดือนนี้ พรุ่งนี้มาเริ่มต้นวันให้ทันเวลากันนะ"
    ],
    EARLY_OUT: [
      "วันนี้คุณออกงานก่อนเวลาปกติ ระบบบันทึกเวลาเรียบร้อยแล้ว"
    ],
    NORMAL_OUT: [
      "ขอบคุณสำหรับความตั้งใจในวันนี้ พักผ่อนให้เต็มที่ แล้วเจอกันใหม่นะ 👋",
      "เลิกงานแล้ว! ขอบคุณสำหรับงานวันนี้ เดินทางกลับปลอดภัยและพักผ่อนให้เต็มที่นะ 👋"
    ],
    EXTRA_EFFORT: [
      "ขอบคุณสำหรับความทุ่มเทเป็นพิเศษในวันนี้ ทุกความตั้งใจของคุณมีความหมายกับเรา 💛\nExtra Effort ครั้งที่ {extraCount} ของเดือนนี้"
    ]
  }
};

// ฟังก์ชันคำนวณระยะห่างระหว่างพิกัด GPS 2 จุด (Haversine Formula) คืนค่าเป็นเมตร
function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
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

// ฟังก์ชันตรวจสอบช่วงเวลาแสดง QR Code (03:00 - 13:00 = เข้างาน, 13:01 - 02:59 = ออกงาน)
function getAutoQrModeByTime(dateObj) {
  const d = dateObj || new Date();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const totalMinutes = hours * 60 + minutes;
  // 03:00 (180 นาที) ถึง 13:00 (780 นาที)
  if (totalMinutes >= 180 && totalMinutes <= 780) {
    return { type: "เข้างาน", label: "Check-in (เข้างาน)", badgeColor: "emerald" };
  }
  return { type: "ออกงาน", label: "Check-out (ออกงาน)", badgeColor: "rose" };
}

window.APP_CONFIG = CONFIG;
window.calculateDistanceMeters = calculateDistanceMeters;
window.getAutoQrModeByTime = getAutoQrModeByTime;
const LIFF_ID = CONFIG.LIFF_ID;
const API_URL = CONFIG.API_URL;
const DEFAULT_BRANCH = CONFIG.DEFAULT_BRANCH;
const APP_BASE_URL = CONFIG.APP_BASE_URL;
