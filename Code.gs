/**
 * ============================================================================
 * 🕒 MESATI — Smart HR System - Google Apps Script Backend (Code.gs)
 * ============================================================================
 * วิธีติดตั้ง:
 * 1. เปิดไฟล์ Google Sheets (`Attendance_System`)
 * 2. ไปที่เมนู Extensions (ส่วนขยาย) > Apps Script
 * 3. นำโค้ดทั้งหมดในไฟล์นี้ไปวางแทนที่ใน `Code.gs`
 * 4. (แนะนำ) กดรันฟังก์ชัน `setupSheets()` 1 ครั้งเพื่อสร้างแท็บและหัวคอลัมน์อัตโนมัติ
 * 5. กด Deploy > New deployment (หรือ Manage deployments > Edit > New version)
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. คัดลอก Web App URL (/exec) ไปใส่ในไฟล์ `js/config.js`
 * ============================================================================
 */

const TIMEZONE = "Asia/Bangkok";
const APP_BASE_URL_DEFAULT = "https://zmarktv.github.io/attendance-app";
const QR_TOKEN_TTL_SECONDS = 90;

// เงื่อนไขเวลาทำงานมาตรฐานตามข้อกำหนด MESATI (Section 3.1)
const SCHEDULE_RULES = {
  WORK_START: "10:00:00",
  EARLY_BIRD_BEFORE: "09:30:00",
  GRACE_UNTIL: "10:15:00",
  EARLY_OUT_BEFORE: "18:00:00",
  EXTRA_EFFORT_FROM: "19:00:00"
};

const DEFAULT_QUOTA = {
  "ลาป่วย": 30,
  "ลากิจ": 6,
  "ลาพักร้อน": 6
};

/**
 * ฟังก์ชันช่วยสร้างแท็บและหัวตารางอัตโนมัติครบตามโครงสร้าง MESATI Smart HR
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const schema = {
    "Employees": ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"],
    "QR_Tokens": ["Token", "ExpireTime", "Branch"],
    "Logs": ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"],
    "Leaves": ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"],
    "Corrections": ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt"],
    "Settings": ["Branch", "Enabled", "Lat", "Lng", "RadiusMeters", "UpdatedAt"]
  };

  Object.keys(schema).forEach(function(sheetName) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(schema[sheetName]);
      if (sheetName === "Employees") {
        sheet.appendRow(["", "EMP01", "ณัฐพนธ์ ใจดี", "Super Admin", "1234", 25000, 1500, "Management"]);
        sheet.appendRow(["", "EMP02", "กานดา รักงาน", "Project Leader", "1234", 20000, 1000, "Production"]);
        sheet.appendRow(["", "EMP03", "ธนพล คนขยัน", "Staff", "1234", 18000, 500, "Creative"]);
      }
    }
  });
}

/**
 * ตั้งเวลา Trigger แจ้งเตือนลืมเช็กเอาต์อัตโนมัติทุกวัน เวลา 21.00 น. (Section 5.2)
 * กดรันฟังก์ชันนี้ 1 ครั้งใน Apps Script เพื่อเปิดระบบแจ้งเตือน 21.00 น.
 */
function setupDaily2100Trigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function(t) {
    if (t.getHandlerFunction() === "cronCheckMissingCheckouts2100") {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger("cronCheckMissingCheckouts2100")
    .timeBased()
    .atHour(21)
    .everyDays(1)
    .inTimezone(TIMEZONE)
    .create();
}

function cronCheckMissingCheckouts2100() {
  handleSendMissingCheckoutReminders();
}

// ============================================================================
// HTTP GET & POST Routers
// ============================================================================

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "";

    if (action === "getUserInfo") {
      return jsonResponse(handleGetUserInfo(e.parameter.userId, e.parameter.branch));
    }
    if (action === "getToken" || action === "generateQR") {
      return jsonResponse(handleGenerateQR(e.parameter.branch, e.parameter.token));
    }
    if (action === "getLeaves") {
      return jsonResponse(handleGetLeaves(e.parameter.userId));
    }
    if (action === "getCorrections") {
      return jsonResponse(handleGetCorrections(e.parameter.userId));
    }
    if (action === "getAdminData") {
      return jsonResponse(handleGetAdminData());
    }

    return jsonResponse({ status: "ok", message: "MESATI — Smart HR System API is running" });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.message });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    const action = body.action || "";

    if (action === "bind") return jsonResponse(handleBindAccount(body));
    if (action === "checkin") return jsonResponse(handleCheckin(body));
    if (action === "saveGeofence") return jsonResponse(handleSaveGeofence(body));
    if (action === "saveLineToken") return jsonResponse(handleSaveLineToken(body));
    if (action === "saveEmployee") return jsonResponse(handleSaveEmployee(body));
    if (action === "deleteEmployee") return jsonResponse(handleDeleteEmployee(body));
    if (action === "unbindEmployee") return jsonResponse(handleUnbindEmployee(body));
    if (action === "submitLeave") return jsonResponse(handleSubmitLeave(body));
    if (action === "updateLeaveStatus") return jsonResponse(handleUpdateLeaveStatus(body));
    if (action === "submitCorrection") return jsonResponse(handleSubmitCorrection(body));
    if (action === "updateCorrectionStatus") return jsonResponse(handleUpdateCorrectionStatus(body));
    if (action === "sendMissingCheckoutReminders") return jsonResponse(handleSendMissingCheckoutReminders());
    if (action === "verifyPin") return jsonResponse(handleVerifyPin(body));

    return jsonResponse({ status: "error", message: "Unknown action: " + action });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.message });
  }
}

// ============================================================================
// 💬 ระบบส่งแจ้งเตือนเข้าแชท LINE OA (LINE Messaging API Push Message)
// ============================================================================

function getLineAccessToken() {
  return PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_ACCESS_TOKEN") || "";
}

function getAppBaseUrl() {
  return PropertiesService.getScriptProperties().getProperty("APP_BASE_URL") || APP_BASE_URL_DEFAULT;
}

function getAdminLineUserIds() {
  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();
  const adminIds = [];

  for (let i = 1; i < rows.length; i++) {
    const uid = String(rows[i][0] || "").trim();
    const role = String(rows[i][3] || "").trim().toLowerCase();
    if (uid && (role === "admin" || role === "super admin") && adminIds.indexOf(uid) === -1) {
      adminIds.push(uid);
    }
  }
  return adminIds;
}

function sendLinePushMessage(toUserId, messagesArray) {
  const token = getLineAccessToken();
  if (!token || !toUserId) return false;

  try {
    const res = UrlFetchApp.fetch("https://api.line.me/v2/bot/message/push", {
      method: "post",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      payload: JSON.stringify({
        to: toUserId,
        messages: messagesArray
      }),
      muteHttpExceptions: true
    });
    return res.getResponseCode() >= 200 && res.getResponseCode() < 300;
  } catch (err) {
    return false;
  }
}

function handleSaveLineToken(body) {
  const lineToken = String(body.lineToken || "").trim();
  const appBaseUrl = String(body.appBaseUrl || APP_BASE_URL_DEFAULT).trim();

  if (!lineToken) {
    return { status: "error", message: "กรุณาระบุ LINE Channel Access Token" };
  }

  PropertiesService.getScriptProperties().setProperty("LINE_CHANNEL_ACCESS_TOKEN", lineToken);
  PropertiesService.getScriptProperties().setProperty("APP_BASE_URL", appBaseUrl);

  const adminIds = getAdminLineUserIds();
  let sentCount = 0;
  adminIds.forEach(function(uid) {
    const ok = sendLinePushMessage(uid, [{
      type: "text",
      text: "✅ เชื่อมต่อระบบแจ้งเตือน MESATI — Smart HR System สำเร็จ!\nระบบพร้อมส่งข้อความ Smart Messaging, แจ้งเตือนใบลา และแจ้งเตือนลืมเช็กเอาต์อัตโนมัติครับ"
    }]);
    if (ok) sentCount++;
  });

  return {
    status: "success",
    message: "บันทึก LINE OA Token เรียบร้อยแล้ว" + (sentCount > 0 ? " (ส่งข้อความทดสอบหา Admin " + sentCount + " ท่านแล้ว)" : "")
  };
}

/**
 * แจ้งเตือนลืมเช็กเอาต์เวลา 21.00 น. (Section 5.2)
 */
function handleSendMissingCheckoutReminders() {
  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
  const rows = logSheet.getDataRange().getValues();
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy");

  const checkedInToday = {};
  const checkedOutToday = {};

  for (let i = 1; i < rows.length; i++) {
    const d = formatSheetDate(rows[i][1]);
    if (d !== todayStr) continue;
    const empId = String(rows[i][3]).trim();
    const type = String(rows[i][5]).trim();
    if (type === "เข้างาน") checkedInToday[empId] = true;
    if (type === "ออกงาน") checkedOutToday[empId] = true;
  }

  const baseUrl = getAppBaseUrl();
  let remindedCount = 0;

  Object.keys(checkedInToday).forEach(function(empId) {
    if (!checkedOutToday[empId]) {
      const emp = findEmployeeByEmpId(empId);
      if (emp && emp.userId) {
        const msg = "🌙 วันนี้คุณยังไม่ได้เช็กเอาต์ ลืมลงเวลาออกงานหรือเปล่า?\n\n" +
                    "• ใช่ ลืมเช็กเอาต์ (ระบุเวลาเลิกงานจริง): " + baseUrl + "/correction.html?mode=missing_out\n" +
                    "• เช็กเอาต์ตอนนี้: " + baseUrl + "/index.html";
        if (sendLinePushMessage(emp.userId, [{ type: "text", text: msg }])) {
          remindedCount++;
        }
      }
    }
  });

  return {
    status: "success",
    remindedCount: remindedCount,
    message: "ตรวจสอบและส่งแจ้งเตือนพนักงานที่ลืม Check-out จำนวน " + remindedCount + " คนเรียบร้อยแล้ว"
  };
}

// ============================================================================
// 📍 ระบบตั้งค่าและตรวจสอบพิกัด GPS (Geofencing)
// ============================================================================

function getBranchGeofence(branchName) {
  const targetBranch = String(branchName || "Office").trim();
  const sheet = getOrCreateSheet("Settings", ["Branch", "Enabled", "Lat", "Lng", "RadiusMeters", "UpdatedAt"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === targetBranch || i === 1) {
      const enabled = rows[i][1] !== false && String(rows[i][1]).toLowerCase() !== "false";
      const lat = parseFloat(rows[i][2]);
      const lng = parseFloat(rows[i][3]);
      const radius = parseInt(rows[i][4], 10) || 100;
      if (!isNaN(lat) && !isNaN(lng)) {
        return { branch: String(rows[i][0]).trim(), enabled: enabled, lat: lat, lng: lng, radius: radius };
      }
    }
  }
  return null;
}

function handleSaveGeofence(body) {
  const branch = String(body.branch || "Office").trim();
  const enabled = body.enabled !== false;
  const lat = parseFloat(body.lat);
  const lng = parseFloat(body.lng);
  const radius = parseInt(body.radius, 10) || 100;

  if (enabled && (isNaN(lat) || isNaN(lng))) {
    return { status: "error", message: "กรุณาระบุพิกัด Latitude และ Longitude ให้ถูกต้อง" };
  }

  const sheet = getOrCreateSheet("Settings", ["Branch", "Enabled", "Lat", "Lng", "RadiusMeters", "UpdatedAt"]);
  const rows = sheet.getDataRange().getValues();
  const nowStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === branch || i === 1) {
      sheet.getRange(i + 1, 1, 1, 6).setValues([[branch, enabled, lat, lng, radius, nowStr]]);
      return { status: "success", message: "บันทึกพิกัดจุดเช็กอินเรียบร้อยแล้ว" };
    }
  }

  sheet.appendRow([branch, enabled, lat, lng, radius, nowStr]);
  return { status: "success", message: "บันทึกพิกัดจุดเช็กอินเรียบร้อยแล้ว" };
}

function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = function(deg) { return (deg * Math.PI) / 180; };
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

// ============================================================================
// 1. ข้อมูลพนักงาน การจัดการหลังบ้าน & การผูกบัญชี LINE (Employees)
// ============================================================================

function findEmployeeByUserId(userId) {
  if (!userId) return null;
  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(userId).trim()) {
      return {
        rowIndex: i + 1,
        userId: String(rows[i][0]).trim(),
        empId: String(rows[i][1]).trim(),
        name: String(rows[i][2]).trim(),
        role: String(rows[i][3] || "Staff").trim(),
        pin: String(rows[i][4] || "1234").replace(/^'/, "").trim(),
        baseSalary: Number(rows[i][5] || 18000),
        allowance: Number(rows[i][6] || 0),
        department: String(rows[i][7] || "General").trim()
      };
    }
  }
  return null;
}

function findEmployeeByEmpId(empId) {
  if (!empId) return null;
  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim().toUpperCase() === String(empId).trim().toUpperCase()) {
      return {
        userId: String(rows[i][0] || "").trim(),
        empId: String(rows[i][1]).trim(),
        name: String(rows[i][2]).trim(),
        role: String(rows[i][3] || "Staff").trim(),
        department: String(rows[i][7] || "General").trim()
      };
    }
  }
  return null;
}

function handleGetUserInfo(userId, branch) {
  const geofence = getBranchGeofence(branch);
  const emp = findEmployeeByUserId(userId);
  if (!emp) {
    return { status: "unregistered", geofence: geofence };
  }

  const stats = getEmployeeMonthlyStats(emp.empId);
  return {
    status: "success",
    emp: {
      empId: emp.empId,
      name: emp.name,
      role: emp.role,
      department: emp.department
    },
    stats: stats,
    geofence: geofence
  };
}

function handleBindAccount(body) {
  const userId = String(body.userId || "").trim();
  const empIdInput = String(body.empId || "").trim().toUpperCase();

  if (!userId || !empIdInput) {
    return { status: "error", message: "ข้อมูลไม่ครบถ้วน กรุณาลองใหม่อีกครั้ง" };
  }

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    const rowUserId = String(rows[i][0]).trim();
    const rowEmpId = String(rows[i][1]).trim().toUpperCase();

    if (rowEmpId === empIdInput) {
      if (rowUserId && rowUserId !== userId) {
        return { status: "error", message: "รหัสพนักงานนี้ถูกผูกกับบัญชี LINE อื่นไปแล้ว" };
      }
      sheet.getRange(i + 1, 1).setValue(userId);
      return { status: "success", message: "ผูกบัญชีพนักงานสำเร็จ" };
    }
  }

  return { status: "error", message: "ไม่พบรหัสพนักงาน " + empIdInput + " ในฐานข้อมูล" };
}

function handleSaveEmployee(body) {
  const empId = String(body.empId || "").trim().toUpperCase();
  const originalEmpId = String(body.originalEmpId || empId).trim().toUpperCase();
  const name = String(body.name || "").trim();
  const department = String(body.department || "General").trim();
  const role = String(body.role || "Staff").trim();
  const pin = String(body.pin || "1234").trim();
  const baseSalary = Number(body.baseSalary || 0);
  const allowance = Number(body.allowance || 0);

  if (!empId || !name) {
    return { status: "error", message: "กรุณากรอกรหัสพนักงานและชื่อ-นามสกุลให้ครบถ้วน" };
  }

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();

  let targetRowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    const currentId = String(rows[i][1]).trim().toUpperCase();
    if (currentId === originalEmpId || currentId === empId) {
      targetRowIndex = i + 1;
      break;
    }
  }

  if (targetRowIndex !== -1) {
    const existingUserId = String(rows[targetRowIndex - 1][0] || "").trim();
    sheet.getRange(targetRowIndex, 1, 1, 8).setValues([[
      existingUserId,
      empId,
      name,
      role,
      "'" + pin,
      baseSalary,
      allowance,
      department
    ]]);
    return { status: "success", message: "อัปเดตข้อมูลพนักงาน " + empId + " (" + name + ") เรียบร้อยแล้ว" };
  }

  sheet.appendRow(["", empId, name, role, "'" + pin, baseSalary, allowance, department]);
  return { status: "success", message: "เพิ่มพนักงานใหม่ " + empId + " (" + name + ") เรียบร้อยแล้ว" };
}

function handleUnbindEmployee(body) {
  const empId = String(body.empId || "").trim().toUpperCase();
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงาน" };

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim().toUpperCase() === empId) {
      sheet.getRange(i + 1, 1).setValue("");
      return { status: "success", message: "รีเซ็ตการผูก LINE ของรหัส " + empId + " เรียบร้อยแล้ว" };
    }
  }

  return { status: "error", message: "ไม่พบรหัสพนักงาน " + empId };
}

function handleDeleteEmployee(body) {
  const empId = String(body.empId || "").trim().toUpperCase();
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงานที่ต้องการลบ" };

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim().toUpperCase() === empId) {
      sheet.deleteRow(i + 1);
      return { status: "success", message: "ลบข้อมูลพนักงาน " + empId + " เรียบร้อยแล้ว" };
    }
  }

  return { status: "error", message: "ไม่พบรหัสพนักงาน " + empId };
}

// ============================================================================
// 2. ระบบลงเวลา 3 รูปแบบ (Office / On Location / WFH) & Smart Messaging (Section 03 & 04)
// ============================================================================

function handleGenerateQR(branch, clientToken) {
  const sheet = getOrCreateSheet("QR_Tokens", ["Token", "ExpireTime", "Branch"]);
  const branchName = String(branch || "Office").trim();
  const token = clientToken || ("QR-" + Utilities.getUuid().slice(0, 8).toUpperCase());
  const now = new Date();
  const expireTime = new Date(now.getTime() + QR_TOKEN_TTL_SECONDS * 1000);

  const rows = sheet.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    const exp = new Date(rows[i][1]);
    if (isNaN(exp.getTime()) || exp.getTime() < now.getTime()) {
      sheet.deleteRow(i + 1);
    }
  }

  sheet.appendRow([token, expireTime.toISOString(), branchName]);
  return {
    status: "success",
    token: token,
    branch: branchName,
    expireTime: expireTime.toISOString()
  };
}

function validateDynamicToken(token) {
  if (!token) return true;
  const sheet = getOrCreateSheet("QR_Tokens", ["Token", "ExpireTime", "Branch"]);
  const rows = sheet.getDataRange().getValues();
  const now = new Date();

  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === String(token).trim()) {
      const exp = new Date(rows[i][1]);
      if (!isNaN(exp.getTime()) && exp.getTime() >= now.getTime()) {
        return true;
      }
      return false;
    }
  }
  return false;
}

/**
 * คำนวณนาทีที่มาสายจากเวลาเริ่มงาน 10:00 น. (เมื่อเกินเวลาผ่อนผัน 10:15 น.) ตาม Section 4.3
 */
function calcLateMinutes(timeStr) {
  if (!timeStr || timeStr <= SCHEDULE_RULES.GRACE_UNTIL) return 0;
  const parts = timeStr.split(":");
  if (parts.length < 2) return 0;
  const mins = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  return Math.max(0, mins - 600); // 10:00 = 600 นาที
}

/**
 * สร้างข้อความตอบกลับอัตโนมัติ (Smart Messaging System - Section 04)
 */
function buildSmartAttendanceMessage(type, timeStr, statsAfterRecord, missingCheckin) {
  const shortTime = timeStr.slice(0, 5).replace(":", ".");
  if (type === "เข้างาน") {
    if (timeStr < SCHEDULE_RULES.EARLY_BIRD_BEFORE) {
      // 4.1 Early Bird — ก่อน 09.30 น.
      return "เช็กอินสำเร็จ เวลา " + shortTime + " น. ☀️\nขอบคุณที่เริ่มต้นวันแต่เช้า ขอให้วันนี้ทุกอย่างราบรื่นและเต็มไปด้วยไอเดียดี ๆ นะ";
    }
    if (timeStr <= SCHEDULE_RULES.GRACE_UNTIL) {
      // 4.2 Normal Check-in — 09.30–10.15 น.
      return "เช็กอินสำเร็จ เวลา " + shortTime + " น.\nGood Morning! ขอให้เป็นอีกหนึ่งวันที่ดีของการทำงานนะ 😊";
    }
    // 4.3 Late Check-in — หลัง 10.15 น. (นับนาทีสายจาก 10.00 น.)
    const lateMins = calcLateMinutes(timeStr);
    return "เช็กอินสำเร็จ เวลา " + shortTime + " น.\nวันนี้คุณมาสาย " + lateMins + " นาที นับเป็นการมาสายครั้งที่ " + statsAfterRecord.lateCount + " ของเดือนนี้ พรุ่งนี้มาเริ่มต้นวันให้ทันเวลากันนะ";
  }

  // กรณีเช็กเอาต์แต่ลืมเช็กอิน (Section 5.1)
  if (missingCheckin) {
    return "เช็กเอาต์สำเร็จ เวลา " + shortTime + " น.\n⚠️ แต่วันนี้เราไม่พบข้อมูลการเช็กอินของคุณ ลืมเช็กอินหรือเปล่า?";
  }

  if (timeStr < SCHEDULE_RULES.EARLY_OUT_BEFORE && timeStr >= "03:00:00") {
    // 4.4 Early Check-out — ก่อน 18.00 น.
    return "เช็กเอาต์สำเร็จ เวลา " + shortTime + " น.\nวันนี้คุณออกงานก่อนเวลาปกติ ระบบบันทึกเวลาเรียบร้อยแล้ว";
  }
  if (timeStr >= SCHEDULE_RULES.EXTRA_EFFORT_FROM || timeStr < "03:00:00") {
    // 4.6 Extra Effort — หลัง 19.00 น. หรือหลังเที่ยงคืนถึง 02.59 น.
    return "เช็กเอาต์สำเร็จ เวลา " + shortTime + " น. 💛\nขอบคุณสำหรับความทุ่มเทเป็นพิเศษในวันนี้ ทุกความตั้งใจของคุณมีความหมายกับเรา\nExtra Effort ครั้งที่ " + statsAfterRecord.extraEffortCount + " ของเดือนนี้";
  }
  // 4.5 Normal Check-out — 18.00–19.00 น.
  return "เช็กเอาต์สำเร็จ เวลา " + shortTime + " น.\nขอบคุณสำหรับความตั้งใจในวันนี้ พักผ่อนให้เต็มที่ แล้วเจอกันใหม่นะ 👋";
}

function handleCheckin(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp) {
    return { status: "error", message: "ไม่พบข้อมูลพนักงาน กรุณาลงทะเบียนก่อน" };
  }

  const type = String(body.type || "เข้างาน").trim();
  const workType = String(body.workType || "Office").trim();
  const branch = String(body.branch || "Office").trim();
  const token = body.token ? String(body.token).trim() : "";

  const userLat = parseFloat(body.lat);
  const userLng = parseFloat(body.lng);
  if (isNaN(userLat) || isNaN(userLng)) {
    return {
      status: "error",
      message: "กรุณาเปิด GPS และอนุญาตการเข้าถึงตำแหน่ง (Location) ก่อนกด" + type
    };
  }

  // ตรวจสอบระยะห่างจากจุดเช็กอินเฉพาะกรณีทำงาน Office
  let distanceMeters = null;
  if (workType === "Office") {
    const geofence = getBranchGeofence(branch);
    if (geofence && geofence.enabled && geofence.lat && geofence.lng) {
      distanceMeters = calculateDistanceMeters(userLat, userLng, geofence.lat, geofence.lng);
      if (distanceMeters > geofence.radius) {
        return {
          status: "error",
          message: "ไม่อนุญาตให้" + type + "นอกพื้นที่! คุณอยู่ห่างจากจุดเช็กอิน " + distanceMeters + " เมตร (กำหนดไม่เกิน " + geofence.radius + " เมตร)"
        };
      }
    }
  }

  if (token && !validateDynamicToken(token)) {
    return { status: "error", message: "รหัส QR Code หมดอายุแล้ว กรุณาสแกนใหม่อีกครั้งที่หน้าจอ" };
  }

  const now = new Date();
  let effectiveDate = new Date(now.getTime());
  const hourNow = parseInt(Utilities.formatDate(now, TIMEZONE, "HH"), 10);

  // ข้อกำหนด Section 3.2: การเช็กเอาต์หลังเที่ยงคืนจนถึง 02.59 น. ให้นับเป็นวันทำงานก่อนหน้า
  if (type === "ออกงาน" && hourNow >= 0 && hourNow < 3) {
    effectiveDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  }

  const dateStr = Utilities.formatDate(effectiveDate, TIMEZONE, "dd/MM/yyyy");
  const timeStr = Utilities.formatDate(now, TIMEZONE, "HH:mm:ss");
  const gpsStr = userLat.toFixed(6) + "," + userLng.toFixed(6);

  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
  const rows = logSheet.getDataRange().getValues();

  // ตรวจสอบการลงเวลาซ้ำในวันเดียวกัน และตรวจว่ามี Check-in ของวันนี้หรือยัง (Section 5.1)
  let hasCheckinToday = false;
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][3]).trim() === emp.empId && formatSheetDate(rows[i][1]) === dateStr) {
      const existingType = String(rows[i][5]).trim();
      if (existingType === "เข้างาน") hasCheckinToday = true;
      if (existingType === type) {
        return { status: "error", message: "วันนี้คุณได้บันทึก '" + type + "' ไปแล้วเมื่อเวลา " + formatSheetTime(rows[i][2]) + " น." };
      }
    }
  }

  const missingCheckin = (type === "ออกงาน" && !hasCheckinToday);

  logSheet.appendRow([now, "'" + dateStr, "'" + timeStr, emp.empId, emp.name, type, branch, gpsStr, workType]);

  const updatedStats = getEmployeeMonthlyStats(emp.empId);
  const smartMessage = buildSmartAttendanceMessage(type, timeStr, updatedStats, missingCheckin);

  // ส่งข้อความ Smart Messaging ยืนยันเข้า LINE ของพนักงาน
  if (emp.userId) {
    sendLinePushMessage(emp.userId, [{ type: "text", text: smartMessage }]);
  }

  return {
    status: "success",
    message: "บันทึก" + type + "สำเร็จ (" + emp.name + ")",
    smartMessage: smartMessage,
    missingCheckin: missingCheckin,
    date: dateStr,
    time: timeStr,
    distance: distanceMeters
  };
}

function getEmployeeMonthlyStats(empId) {
  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
  const rows = logSheet.getDataRange().getValues();
  const now = new Date();
  const currentMonthYear = Utilities.formatDate(now, TIMEZONE, "MM/yyyy");

  const uniqueDays = new Set();
  const empLogs = [];
  let lateCount = 0;
  let lateMinutes = 0;
  let extraEffortCount = 0;

  for (let i = rows.length - 1; i >= 1; i--) {
    const rowEmpId = String(rows[i][3]).trim();
    if (rowEmpId !== empId) continue;

    const dateVal = formatSheetDate(rows[i][1]);
    const timeVal = formatSheetTime(rows[i][2]);
    const typeVal = String(rows[i][5]).trim();
    const workTypeVal = String(rows[i][8] || "Office").trim();

    if (dateVal.endsWith(currentMonthYear)) {
      if (typeVal === "เข้างาน") {
        uniqueDays.add(dateVal);
        if (timeVal > SCHEDULE_RULES.GRACE_UNTIL) {
          lateCount++;
          lateMinutes += calcLateMinutes(timeVal);
        }
      } else if (typeVal === "ออกงาน") {
        if (timeVal >= SCHEDULE_RULES.EXTRA_EFFORT_FROM || timeVal < "03:00:00") {
          extraEffortCount++;
        }
      }
    }

    if (empLogs.length < 5) {
      empLogs.push({
        date: dateVal,
        time: timeVal,
        type: typeVal,
        branch: String(rows[i][6] || "").trim(),
        workType: workTypeVal
      });
    }
  }

  return {
    totalDays: uniqueDays.size,
    lateCount: lateCount,
    lateMinutes: lateMinutes,
    extraEffortCount: extraEffortCount,
    recentLogs: empLogs
  };
}

// ============================================================================
// 3. ระบบแจ้งแก้ไขเวลาทำงาน / ลืมลงเวลา / ขออนุญาต WFH (Section 05)
// ============================================================================

function handleGetCorrections(userId) {
  const emp = findEmployeeByUserId(userId);
  if (!emp) return { status: "unregistered" };

  const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt"]);
  const rows = sheet.getDataRange().getValues();
  const list = [];

  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][1]).trim() !== emp.empId) continue;
    list.push({
      reqId: String(rows[i][0]).trim(),
      reqType: String(rows[i][3]).trim(),
      targetDate: formatSheetDateISO(rows[i][4]),
      targetTime: formatSheetTime(rows[i][5]),
      workType: String(rows[i][6] || "Office").trim(),
      reason: String(rows[i][7] || "").trim(),
      status: String(rows[i][8] || "Pending").trim()
    });
  }

  return {
    status: "success",
    emp: { empId: emp.empId, name: emp.name },
    corrections: list
  };
}

function handleSubmitCorrection(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp) return { status: "error", message: "กรุณาลงทะเบียนพนักงานก่อนส่งคำร้อง" };

  const reqType = String(body.reqType || "ขอแก้ไขเวลา").trim();
  const targetDate = String(body.targetDate || "").trim();
  const targetTime = String(body.targetTime || "10:00").trim();
  const workType = String(body.workType || "Office").trim();
  const reason = String(body.reason || "").trim();

  const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt"]);
  const reqId = "CR" + Utilities.formatDate(new Date(), TIMEZONE, "yyMMddHHmmss");
  const nowStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");

  sheet.appendRow([reqId, emp.empId, emp.name, reqType, "'" + targetDate, "'" + targetTime, workType, reason, "Pending", nowStr]);

  // ส่ง LINE Push แจ้งเตือน Admin
  const baseUrl = getAppBaseUrl();
  const approveUrl = baseUrl + "/admin.html?quickAction=approve&reqId=" + encodeURIComponent(reqId);
  const adminIds = getAdminLineUserIds();
  adminIds.forEach(function(uid) {
    sendLinePushMessage(uid, [{
      type: "text",
      text: "🛠️ มีคำร้องใหม่ (#" + reqId + ")\nพนักงาน: " + emp.name + " (" + emp.empId + ")\nประเภท: " + reqType + "\nวันที่: " + targetDate + " เวลา: " + targetTime + "\nเหตุผล: " + reason + "\n\nกดอนุมัติทันที: " + approveUrl
    }]);
  });

  return {
    status: "success",
    reqId: reqId,
    message: "ส่งคำร้อง " + reqType + " ให้ Admin ตรวจสอบเรียบร้อยแล้ว"
  };
}

function handleUpdateCorrectionStatus(body) {
  const reqId = String(body.reqId || "").trim();
  const newStatus = String(body.status || "").trim();
  if (!reqId || !newStatus) return { status: "error", message: "ข้อมูลไม่ครบถ้วน" };

  const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === reqId) {
      sheet.getRange(i + 1, 9).setValue(newStatus);

      const empId = String(rows[i][1]).trim();
      const empName = String(rows[i][2]).trim();
      const reqType = String(rows[i][3]).trim();
      const isoDate = formatSheetDateISO(rows[i][4]);
      const targetTime = formatSheetTime(rows[i][5]);
      const workType = String(rows[i][6] || "Office").trim();

      // หากอนุมัติคำร้องลืมเช็กอิน/ลืมเช็กเอาต์/แก้ไขเวลา ให้บันทึกลงแท็บ Logs อัตโนมัติ (Section 5.4)
      if (newStatus === "Approved" && reqType.indexOf("WFH") === -1) {
        const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
        const parts = isoDate.split("-");
        const formattedDate = parts.length === 3 ? (parts[2] + "/" + parts[1] + "/" + parts[0]) : isoDate;
        const logType = reqType.indexOf("เช็กเอาต์") !== -1 ? "ออกงาน" : "เข้างาน";
        const fullTime = targetTime.length === 5 ? (targetTime + ":00") : targetTime;
        logSheet.appendRow([new Date(), "'" + formattedDate, "'" + fullTime, empId, empName, logType, "Corrected_By_Admin", "-", workType]);
      }

      const targetEmp = findEmployeeByEmpId(empId);
      if (targetEmp && targetEmp.userId) {
        sendLinePushMessage(targetEmp.userId, [{
          type: "text",
          text: "📢 แจ้งผลการพิจารณาคำร้อง (#" + reqId + ")\nประเภท: " + reqType + "\nวันที่: " + isoDate + " เวลา: " + targetTime + "\nสถานะ: " + (newStatus === "Approved" ? "✅ อนุมัติแล้ว" : "❌ ไม่อนุมัติ")
        }]);
      }

      return { status: "success", message: "อัปเดตคำร้อง #" + reqId + " เป็น " + newStatus + " เรียบร้อยแล้ว" };
    }
  }

  return { status: "error", message: "ไม่พบรหัสคำร้อง " + reqId };
}

// ============================================================================
// 4. ระบบลางาน & แจ้งเตือนหัวหน้าทาง LINE OA (Section 06)
// ============================================================================

function notifyAdminsNewLeaveRequest(leaveInfo) {
  const adminIds = getAdminLineUserIds();
  if (adminIds.length === 0 || !getLineAccessToken()) return 0;

  const baseUrl = getAppBaseUrl();
  const approveUrl = baseUrl + "/admin.html?quickAction=approve&leaveId=" + encodeURIComponent(leaveInfo.leaveId);
  const rejectUrl = baseUrl + "/admin.html?quickAction=reject&leaveId=" + encodeURIComponent(leaveInfo.leaveId);

  const flexMsg = {
    type: "flex",
    altText: "📝 คำขออนุมัติ" + leaveInfo.leaveType + " จาก " + leaveInfo.name + " (" + leaveInfo.empId + ")",
    contents: {
      type: "bubble",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#0F172A",
        paddingAll: "16px",
        contents: [
          { type: "text", text: "MESATI LEAVE REQUEST • แจ้งเตือนหัวหน้า", color: "#34D399", size: "xxs", weight: "bold" },
          { type: "text", text: leaveInfo.leaveType + " (" + leaveInfo.days + " วัน)", color: "#FFFFFF", size: "lg", weight: "bold", margin: "xs" }
        ]
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        paddingAll: "16px",
        contents: [
          {
            type: "box",
            layout: "baseline",
            contents: [
              { type: "text", text: "พนักงาน", color: "#94A3B8", size: "xs", flex: 2 },
              { type: "text", text: leaveInfo.name + " (" + leaveInfo.empId + ")", color: "#1E293B", size: "xs", weight: "bold", flex: 5, wrap: true }
            ]
          },
          {
            type: "box",
            layout: "baseline",
            contents: [
              { type: "text", text: "วันที่ลา", color: "#94A3B8", size: "xs", flex: 2 },
              { type: "text", text: leaveInfo.startDate + " ถึง " + leaveInfo.endDate, color: "#1E293B", size: "xs", weight: "bold", flex: 5, wrap: true }
            ]
          },
          {
            type: "box",
            layout: "baseline",
            contents: [
              { type: "text", text: "เหตุผล", color: "#94A3B8", size: "xs", flex: 2 },
              { type: "text", text: leaveInfo.reason || "-", color: "#475569", size: "xs", flex: 5, wrap: true }
            ]
          }
        ]
      },
      footer: {
        type: "box",
        layout: "horizontal",
        spacing: "sm",
        paddingAll: "12px",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#10B981",
            height: "sm",
            action: { type: "uri", label: "✅ อนุมัติทันที", uri: approveUrl }
          },
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: { type: "uri", label: "❌ ไม่อนุมัติ", uri: rejectUrl }
          }
        ]
      }
    }
  };

  let sentCount = 0;
  adminIds.forEach(function(uid) {
    if (sendLinePushMessage(uid, [flexMsg])) sentCount++;
  });
  return sentCount;
}

function handleGetLeaves(userId) {
  const emp = findEmployeeByUserId(userId);
  if (!emp) return { status: "unregistered" };

  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const rows = leaveSheet.getDataRange().getValues();

  const quota = Object.assign({}, DEFAULT_QUOTA);
  const myLeaves = [];

  for (let i = rows.length - 1; i >= 1; i--) {
    const rowEmpId = String(rows[i][1]).trim();
    if (rowEmpId !== emp.empId) continue;

    const leaveId = String(rows[i][0]).trim();
    const leaveType = String(rows[i][3]).trim();
    const startDate = formatSheetDateISO(rows[i][4]);
    const endDate = formatSheetDateISO(rows[i][5]);
    const status = String(rows[i][6] || "Pending").trim();
    const reason = String(rows[i][7] || "").trim();

    if ((status === "Approved" || status === "อนุมัติ") && quota[leaveType] !== undefined) {
      const isHalfDay = reason.indexOf("ครึ่งวัน") !== -1;
      const days = isHalfDay ? 0.5 : countWorkingDays(startDate, endDate);
      quota[leaveType] = Math.max(0, quota[leaveType] - days);
    }

    myLeaves.push({
      leaveId: leaveId,
      leaveType: leaveType,
      startDate: startDate,
      endDate: endDate,
      status: status,
      reason: reason
    });
  }

  return {
    status: "success",
    emp: { empId: emp.empId, name: emp.name, role: emp.role },
    quota: quota,
    leaves: myLeaves
  };
}

function handleSubmitLeave(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp) return { status: "error", message: "กรุณาลงทะเบียนพนักงานก่อนยื่นใบลา" };

  const leaveType = String(body.leaveType || "ลาป่วย").trim();
  const startDate = String(body.startDate || "").trim();
  const endDate = String(body.endDate || "").trim();
  const reason = String(body.reason || "").trim();
  const days = Number(body.days) || countWorkingDays(startDate, endDate);

  if (!startDate || !endDate) {
    return { status: "error", message: "กรุณาระบุวันที่ลาให้ครบถ้วน" };
  }

  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const rows = leaveSheet.getDataRange().getValues();

  // ป้องกันการยื่นวันลาซ้ำซ้อน (Section 6.6)
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim() === emp.empId) {
      const st = String(rows[i][6]).trim();
      if (st === "Pending" || st === "Approved" || st === "อนุมัติ") {
        const exStart = formatSheetDateISO(rows[i][4]);
        const exEnd = formatSheetDateISO(rows[i][5]);
        if (startDate <= exEnd && endDate >= exStart) {
          return { status: "error", message: "คุณมีรายการลาในช่วงวันที่ " + exStart + " ถึง " + exEnd + " อยู่แล้ว (ป้องกันการยื่นลาซ้ำซ้อน)" };
        }
      }
    }
  }

  const leaveId = "LV" + Utilities.formatDate(new Date(), TIMEZONE, "yyMMddHHmmss");
  leaveSheet.appendRow([leaveId, emp.empId, emp.name, leaveType, "'" + startDate, "'" + endDate, "Pending", reason]);

  const notifiedAdmins = notifyAdminsNewLeaveRequest({
    leaveId: leaveId,
    empId: emp.empId,
    name: emp.name,
    leaveType: leaveType,
    startDate: startDate,
    endDate: endDate,
    days: days,
    reason: reason
  });

  return {
    status: "success",
    leaveId: leaveId,
    notifiedAdmins: notifiedAdmins,
    message: "ส่งคำขอ" + leaveType + "เรียบร้อยแล้ว รอหัวหน้าอนุมัติ"
  };
}

function handleUpdateLeaveStatus(body) {
  const leaveId = String(body.leaveId || "").trim();
  const newStatus = String(body.status || "").trim();
  const rejectReason = String(body.rejectReason || "").trim();

  if (!leaveId || !newStatus) return { status: "error", message: "ข้อมูลไม่ครบถ้วน" };

  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const rows = leaveSheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === leaveId) {
      leaveSheet.getRange(i + 1, 7).setValue(newStatus);

      const empId = String(rows[i][1]).trim();
      const empName = String(rows[i][2]).trim();
      const leaveType = String(rows[i][3]).trim();
      const startDate = formatSheetDateISO(rows[i][4]);
      const endDate = formatSheetDateISO(rows[i][5]);

      const targetEmp = findEmployeeByEmpId(empId);
      let employeeNotified = false;
      if (targetEmp && targetEmp.userId) {
        let statusText = "⏳ " + newStatus;
        if (newStatus === "Approved" || newStatus === "อนุมัติ") statusText = "✅ อนุมัติแล้ว (Approved)";
        if (newStatus === "Rejected" || newStatus === "ไม่อนุมัติ") statusText = "❌ ไม่อนุมัติ (Rejected)" + (rejectReason ? "\nเหตุผลจากหัวหน้า: " + rejectReason : "");
        if (newStatus === "Cancelled" || newStatus === "ยกเลิก") statusText = "🚫 ยกเลิกใบลาและคืนสิทธิ์วันลาเรียบร้อยแล้ว";

        employeeNotified = sendLinePushMessage(targetEmp.userId, [{
          type: "text",
          text: "📢 แจ้งผลการพิจารณาใบลา (#" + leaveId + ")\n" +
                "พนักงาน: " + empName + " (" + empId + ")\n" +
                "ประเภท: " + leaveType + "\n" +
                "วันที่: " + startDate + " ถึง " + endDate + "\n" +
                "สถานะ: " + statusText
        }]);
      }

      return {
        status: "success",
        employeeNotified: employeeNotified,
        message: "อัปเดตสถานะใบลา #" + leaveId + " เป็น " + newStatus + " เรียบร้อยแล้ว"
      };
    }
  }

  return { status: "error", message: "ไม่พบรหัสใบลา " + leaveId };
}

// ============================================================================
// 5. ระบบ HR Admin Dashboard & สลิปเงินเดือน e-Slip (Section 08 & 09)
// ============================================================================

function handleGetAdminData() {
  const empSheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance", "Department"]);
  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const corrSheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt"]);

  const empRows = empSheet.getDataRange().getValues();
  const employees = [];
  for (let i = 1; i < empRows.length; i++) {
    if (!empRows[i][1]) continue;
    employees.push({
      bound: Boolean(String(empRows[i][0]).trim()),
      userId: String(empRows[i][0] || "").trim(),
      empId: String(empRows[i][1]).trim(),
      name: String(empRows[i][2]).trim(),
      role: String(empRows[i][3] || "Staff").trim(),
      pin: String(empRows[i][4] || "1234").replace(/^'/, "").trim(),
      baseSalary: Number(empRows[i][5] || 18000),
      allowance: Number(empRows[i][6] || 0),
      department: String(empRows[i][7] || "General").trim()
    });
  }

  const logRows = logSheet.getDataRange().getValues();
  const logs = [];
  for (let i = logRows.length - 1; i >= 1 && logs.length < 300; i--) {
    logs.push({
      date: formatSheetDate(logRows[i][1]),
      time: formatSheetTime(logRows[i][2]),
      empId: String(logRows[i][3]).trim(),
      name: String(logRows[i][4]).trim(),
      type: String(logRows[i][5]).trim(),
      branch: String(logRows[i][6] || "").trim(),
      gps: String(logRows[i][7] || "").trim(),
      workType: String(logRows[i][8] || "Office").trim()
    });
  }

  const leaveRows = leaveSheet.getDataRange().getValues();
  const leaves = [];
  for (let i = leaveRows.length - 1; i >= 1; i--) {
    if (!leaveRows[i][0]) continue;
    leaves.push({
      leaveId: String(leaveRows[i][0]).trim(),
      empId: String(leaveRows[i][1]).trim(),
      name: String(leaveRows[i][2]).trim(),
      leaveType: String(leaveRows[i][3]).trim(),
      startDate: formatSheetDateISO(leaveRows[i][4]),
      endDate: formatSheetDateISO(leaveRows[i][5]),
      status: String(leaveRows[i][6] || "Pending").trim(),
      reason: String(leaveRows[i][7] || "").trim()
    });
  }

  const corrRows = corrSheet.getDataRange().getValues();
  const corrections = [];
  for (let i = corrRows.length - 1; i >= 1; i--) {
    if (!corrRows[i][0]) continue;
    corrections.push({
      reqId: String(corrRows[i][0]).trim(),
      empId: String(corrRows[i][1]).trim(),
      name: String(corrRows[i][2]).trim(),
      reqType: String(corrRows[i][3]).trim(),
      targetDate: formatSheetDateISO(corrRows[i][4]),
      targetTime: formatSheetTime(corrRows[i][5]),
      workType: String(corrRows[i][6] || "Office").trim(),
      reason: String(corrRows[i][7] || "").trim(),
      status: String(corrRows[i][8] || "Pending").trim()
    });
  }

  return {
    status: "success",
    todayDate: Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy"),
    geofence: getBranchGeofence("Office"),
    lineTokenConfigured: Boolean(getLineAccessToken()),
    employees: employees,
    logs: logs,
    leaves: leaves,
    corrections: corrections
  };
}

function handleVerifyPin(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp) return { status: "error", message: "ไม่พบข้อมูลพนักงานที่ผูกกับบัญชี LINE นี้" };

  const inputPin = String(body.pin || "").trim();
  if (inputPin !== emp.pin) {
    return { status: "error", message: "รหัส PIN ไม่ถูกต้อง กรุณาลองอีกครั้ง" };
  }

  const stats = getEmployeeMonthlyStats(emp.empId);
  const leaveData = handleGetLeaves(body.userId);
  const approvedLeaves = (leaveData.leaves || []).filter(function(l) { return l.status === "Approved" || l.status === "อนุมัติ"; }).length;

  const baseSalary = emp.baseSalary > 0 ? emp.baseSalary : 18000;
  const allowance = emp.allowance > 0 ? emp.allowance : (stats.totalDays * 100);
  const sso = Math.min(750, Math.round(baseSalary * 0.05));
  const tax = 0;
  const netPay = baseSalary + allowance - sso - tax;

  const thaiMonths = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  const now = new Date();
  const periodStr = thaiMonths[now.getMonth()] + " " + (now.getFullYear() + 543);

  const adminIds = getAdminLineUserIds();
  adminIds.forEach(function(uid) {
    sendLinePushMessage(uid, [{
      type: "text",
      text: "💳 แจ้งเตือนการเปิดดูสลิปเงินเดือน (e-Slip)\nพนักงาน: " + emp.name + " (" + emp.empId + ")\nงวดประจำเดือน: " + periodStr
    }]);
  });

  return {
    status: "success",
    slip: {
      empId: emp.empId,
      name: emp.name,
      role: emp.role,
      period: periodStr,
      workDays: stats.totalDays,
      leaveCount: approvedLeaves,
      baseSalary: baseSalary,
      allowance: allowance,
      sso: sso,
      tax: tax,
      netPay: netPay
    }
  };
}

// ============================================================================
// Helper Functions
// ============================================================================

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.appendRow(headers);
    }
  }
  return sheet;
}

function formatSheetDate(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "dd/MM/yyyy");
  }
  return String(val || "").replace(/^'/, "").trim();
}

function formatSheetDateISO(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "yyyy-MM-dd");
  }
  return String(val || "").replace(/^'/, "").trim();
}

function formatSheetTime(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "HH:mm:ss");
  }
  return String(val || "").replace(/^'/, "").trim();
}

function countWorkingDays(startStr, endStr) {
  const s = new Date(startStr);
  const e = new Date(endStr);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 1;
  let workDays = 0;
  const cur = new Date(s.getTime());
  while (cur <= e) {
    const d = cur.getDay();
    if (d !== 0 && d !== 6) workDays++;
    cur.setDate(cur.getDate() + 1);
  }
  return workDays > 0 ? workDays : 1;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
