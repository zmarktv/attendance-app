// ============================================================================
// ⚙️ MESATI — Smart HR System (Central Configuration)
// Final Development Requirement Brief Edition (Simple, Friendly & Flexible)
// ============================================================================

const ENVIRONMENTS = {
  production: {
    LABEL: "Production (GAS)",
    LIFF_ID: "2013099942-yViZrXCF",
    API_URL: "https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec"
  },
  staging: {
    LABEL: "Staging / Sandbox",
    LIFF_ID: "2013099942-yViZrXCF",
    API_URL: "" // ใส่ URL ของ Staging GAS หรือ Supabase Edge Function เมื่อต้องการทดสอบแยกจากตัวจริง
  }
};

function resolveActiveEnvironment_() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const qEnv = String(params.get("env") || "").trim().toLowerCase();
    if (qEnv === "production" || qEnv === "prod") {
      try { sessionStorage.removeItem("mesati_active_env"); } catch (_) {}
      return "production";
    }
    if (qEnv && ENVIRONMENTS[qEnv] && ENVIRONMENTS[qEnv].API_URL) {
      try { sessionStorage.setItem("mesati_active_env", qEnv); } catch (_) {}
      return qEnv;
    }
    const saved = (window.sessionStorage && sessionStorage.getItem("mesati_active_env")) || "";
    if (saved && ENVIRONMENTS[saved] && ENVIRONMENTS[saved].API_URL) {
      return saved;
    }
  } catch (_) {}
  return "production";
}

const ACTIVE_ENV_NAME = resolveActiveEnvironment_();
const ACTIVE_ENV = ENVIRONMENTS[ACTIVE_ENV_NAME] || ENVIRONMENTS.production;

const CONFIG = {
  APP_NAME: "MESATI — Smart HR System",
  ENV: ACTIVE_ENV_NAME,
  ENV_LABEL: ACTIVE_ENV.LABEL,
  ENVIRONMENTS: ENVIRONMENTS,

  // รหัส LINE LIFF ID จาก LINE Developers Console
  LIFF_ID: ACTIVE_ENV.LIFF_ID,

  // Web App URL (/exec) จากการ Deploy Google Apps Script (หรือ Supabase Edge Function)
  API_URL: ACTIVE_ENV.API_URL,

  // URL ของเว็บไซต์บน GitHub Pages
  APP_BASE_URL: "https://zmarktv.github.io/attendance-app",

  // ชื่อสาขา/สถานที่เริ่มต้น
  DEFAULT_BRANCH: "Office",

  // 🕒 เงื่อนไขเวลาทำงานปกติของบริษัท (Section 03: Working Hours & Conditions)
  SCHEDULE: {
    WORK_START_TIME: "10:00:00",        // เวลาเริ่มงาน 10.00 น.
    WORK_END_TIME: "18:00:00",          // เวลาเลิกงาน 18.00 น.
    EARLY_BIRD_BEFORE: "09:30:00",      // Early Bird ก่อน 09.30 น.
    GRACE_PERIOD_UNTIL: "10:15:00",     // Normal Check-in 09.30–10.15 น. / Late Check-in หลัง 10.15 น. (นับนาทีสายจาก 10.00 น.)
    EARLY_CHECKOUT_BEFORE: "18:00:00",  // Early Check-out ก่อน 18.00 น.
    NORMAL_CHECKOUT_UNTIL: "19:00:00",  // Normal Check-out 18.00–19.00 น.
    EXTRA_EFFORT_AFTER: "19:00:00",     // Extra Effort หลัง 19.00 น.
    REMINDER_CHECKIN_TIME: "13:01:00",  // แจ้งเตือนลืมเช็กอิน 13.01 น. (Section 6.1)
    REMINDER_CHECKOUT_TIME: "21:00:00", // แจ้งเตือนลืมเช็กเอาต์ 21.00 น. (Section 6.3)
    CHECKIN_QR_START: "03:00:00",       // 03.00–13.00 น. แสดง QR Code สำหรับ Check-in
    CHECKIN_QR_END: "13:00:59"          // 13.01–02.59 น. แสดง QR Code สำหรับ Check-out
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
    "ลากิจ": 7,
    "ลาป่วย": 30,
    "ลาพักร้อน": 6
  },
  ANNUAL_LEAVE_MIN_ADVANCE_DAYS: 21,

  // 💬 ชุดข้อความตอบกลับอัตโนมัติ (Section 05 & 18: Smart Messaging)
  SMART_MESSAGES: {
    EARLY_BIRD: [
      "Early Bird! ☀️\n\nเช็กอินสำเร็จ เวลา {time} น.\n\nขอบคุณที่เริ่มต้นวันแต่เช้า ขอให้วันนี้ทุกอย่างราบรื่นและเต็มไปด้วยไอเดียดี ๆ นะ"
    ],
    NORMAL_IN: [
      "Good Morning! 😊\n\nเช็กอินสำเร็จ เวลา {time} น.\n\nขอให้เป็นอีกหนึ่งวันที่ดีของการทำงานนะ"
    ],
    LATE_IN: [
      "เช็กอินสำเร็จ เวลา {time} น.\n\nวันนี้คุณมาสาย {lateMinutes} นาที\n\nเป็นการมาสายครั้งที่ {lateCount} ของเดือนนี้ พรุ่งนี้มาเริ่มต้นวันให้ทันเวลากันนะ"
    ],
    EARLY_OUT: [
      "เช็กเอาต์สำเร็จ เวลา {time} น.\n\nวันนี้คุณออกงานก่อนเวลาปกติ ระบบบันทึกข้อมูลเรียบร้อยแล้วนะ"
    ],
    NORMAL_OUT: [
      "Great Work Today! 👋\n\nเช็กเอาต์สำเร็จ เวลา {time} น.\n\nขอบคุณสำหรับความตั้งใจในวันนี้ พักผ่อนให้เต็มที่ แล้วเจอกันใหม่นะ"
    ],
    EXTRA_EFFORT: [
      "Thank You for Going the Extra Mile! 💛\n\nเช็กเอาต์สำเร็จ เวลา {time} น.\n\nขอบคุณสำหรับความทุ่มเทเป็นพิเศษในวันนี้ ทุกความตั้งใจของคุณมีความหมายกับเรา\n\nExtra Effort ครั้งที่ {extraCount} ของเดือนนี้"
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

// ฟังก์ชันตรวจสอบช่วงเวลาแสดง QR Code (03:00–13:00 = Check-in, 13:01–02:59 = Check-out)
function getAutoQrModeByTime(dateObj) {
  const d = dateObj || new Date();
  const totalMinutes = d.getHours() * 60 + d.getMinutes();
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
