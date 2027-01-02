// ============================================================================
// ⚙️ MESATI — Smart HR System (Central Configuration — DEV / PROD Auto-Switch)
// Final Development Requirement Brief Edition (Simple, Friendly & Flexible)
// ============================================================================

const LEGACY_GAS_API_URL = "https://script.google.com/macros/s/AKfycbzum7WVezVzcFKcT6YyAlmTZgZpTDcU0rt1iSLPkJh5Px8fUgDeke_e6dxIaGa3-XHU/exec";

const ENV_CONFIG = {
  DEV: {
    SUPABASE_URL: "https://bptwttozopynhnfrmmia.supabase.co/rest/v1/",
    SUPABASE_ANON_KEY: "sb_publishable_VaAD30LM0vN2zNo7ZNVdXw_8F5cLj8Z",
    API_URL: "https://bptwttozopynhnfrmmia.supabase.co/functions/v1/api",
    LIFF_ID: "https://liff.line.me/2012876513-5YwLjsAl",
    ENV_NAME: "DEV"
  },
  PROD: {
    SUPABASE_URL: "https://dqzoswzwlveegqlqzfdx.supabase.co/rest/v1/",
    SUPABASE_ANON_KEY: "sb_publishable_eD2eHffy8SpO8e7bcAX94g_lpt6zj75",
    API_URL: LEGACY_GAS_API_URL,
    LIFF_ID: "https://liff.line.me/2013099942-yViZrXCF",
    ENV_NAME: "PROD"
  }
};

function detectIsDevEnvironment_() {
  try {
    const host = String((window.location && window.location.hostname) || "").toLowerCase();
    const params = new URLSearchParams((window.location && window.location.search) || "");
    const qEnv = String(params.get("env") || "").trim().toLowerCase();

    if (qEnv === "prod" || qEnv === "production") {
      try { sessionStorage.removeItem("mesati_env"); } catch (_) {}
      return false;
    }
    if (qEnv === "dev") {
      try { sessionStorage.setItem("mesati_env", "dev"); } catch (_) {}
      return true;
    }
    if (host.indexOf("dev.") === 0 || host === "localhost" || host === "127.0.0.1") {
      return true;
    }
    const saved = (window.sessionStorage && sessionStorage.getItem("mesati_env")) || "";
    if (saved === "dev") return true;
  } catch (_) {}
  return false;
}

function extractBareLiffId_(liffVal) {
  return String(liffVal || "").trim().replace(/^https?:\/\/liff\.line\.me\//i, "").replace(/\/.*$/, "");
}

const isDev = detectIsDevEnvironment_();
const ACTIVE_SUPABASE_ENV = isDev ? ENV_CONFIG.DEV : ENV_CONFIG.PROD;

const CONFIG = {
  APP_NAME: "MESATI — Smart HR System",

  // Environment & Supabase Configuration
  IS_DEV: isDev,
  ENV_NAME: ACTIVE_SUPABASE_ENV.ENV_NAME,
  ENV_CONFIG: ENV_CONFIG,
  SUPABASE_URL: ACTIVE_SUPABASE_ENV.SUPABASE_URL,
  SUPABASE_ANON_KEY: ACTIVE_SUPABASE_ENV.SUPABASE_ANON_KEY,

  // รหัส LINE LIFF ID (bare ID สำหรับ liff.init และ URL เต็มสำหรับลิงก์)
  LIFF_ID: extractBareLiffId_(ACTIVE_SUPABASE_ENV.LIFF_ID),
  LIFF_URL: ACTIVE_SUPABASE_ENV.LIFF_ID,

  // DEV -> Supabase Edge Function | PROD -> Legacy Google Apps Script (/exec)
  API_URL: ACTIVE_SUPABASE_ENV.API_URL,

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

// แสดงแถบแจ้งเตือน DEV MODE ด้านบนสุดอัตโนมัติเมื่อเปิดในโหมดพัฒนา/ทดสอบ
function mountDevModeBadge_() {
  if (!isDev || typeof document === "undefined") return;
  const render = function () {
    if (!document.body || document.getElementById("mesati-dev-mode-badge")) return;
    const badge = document.createElement("div");
    badge.id = "mesati-dev-mode-badge";
    badge.setAttribute("role", "status");
    badge.className = "no-print";
    badge.textContent = "🔧 DEV MODE — ฐานข้อมูลทดสอบ (mesati-dev)";
    badge.style.cssText = [
      "position:fixed",
      "top:0",
      "left:0",
      "right:0",
      "z-index:99999",
      "background:#18181B",
      "color:#F4B400",
      "border-bottom:2px solid #F4B400",
      "font-family:'Prompt',system-ui,sans-serif",
      "font-size:12px",
      "font-weight:600",
      "text-align:center",
      "padding:5px 12px",
      "letter-spacing:0.01em",
      "box-shadow:0 2px 8px rgba(0,0,0,0.18)",
      "pointer-events:none"
    ].join(";");
    document.body.appendChild(badge);
    document.body.style.paddingTop = (parseInt(getComputedStyle(document.body).paddingTop, 10) || 0) + 30 + "px";
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", render, { once: true });
  } else {
    render();
  }
}
mountDevModeBadge_();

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

window.ENV_CONFIG = ENV_CONFIG;
window.IS_DEV = isDev;
window.APP_CONFIG = CONFIG;
window.calculateDistanceMeters = calculateDistanceMeters;
window.getAutoQrModeByTime = getAutoQrModeByTime;
const LIFF_ID = CONFIG.LIFF_ID;
const API_URL = CONFIG.API_URL;
const DEFAULT_BRANCH = CONFIG.DEFAULT_BRANCH;
const APP_BASE_URL = CONFIG.APP_BASE_URL;
