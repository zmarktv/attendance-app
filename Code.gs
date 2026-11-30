/**
 * ============================================================================
 * 🕒 LINE LIFF Attendance & Mini-HR System - Google Apps Script Backend (Code.gs)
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
const QR_TOKEN_TTL_SECONDS = 90; // อนุโลมเวลาให้รหัส QR มีอายุ 90 วินาที (หน้าจอรีเฟรชทุก 30 วินาที)
const DEFAULT_QUOTA = {
  "ลาป่วย": 30,
  "ลากิจ": 6,
  "ลาพักร้อน": 6
};

/**
 * ฟังก์ชันช่วยสร้างแท็บและหัวตารางอัตโนมัติตามโครงสร้างมาตรฐาน
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const schema = {
    "Employees": ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"],
    "QR_Tokens": ["Token", "ExpireTime", "Branch"],
    "Logs": ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS"],
    "Leaves": ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"],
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
        sheet.appendRow(["", "EMP01", "ณัฐพนธ์ ใจดี", "Admin", "1234", 25000, 1500]);
        sheet.appendRow(["", "EMP02", "กานดา รักงาน", "Staff", "1234", 18000, 1000]);
      }
    }
  });
}

/**
 * รองรับ GET Request:
 * - ?action=getUserInfo&userId=...&branch=...
 * - ?action=getToken&branch=... (หรือ generateQR)
 * - ?action=getLeaves&userId=...
 * - ?action=getAdminData
 */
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
    if (action === "getAdminData") {
      return jsonResponse(handleGetAdminData());
    }

    return jsonResponse({ status: "ok", message: "Attendance & Mini-HR API is running" });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.message });
  }
}

/**
 * รองรับ POST Request:
 * - action: 'bind'
 * - action: 'checkin'
 * - action: 'saveGeofence'
 * - action: 'saveLineToken'
 * - action: 'saveEmployee'
 * - action: 'deleteEmployee'
 * - action: 'unbindEmployee'
 * - action: 'submitLeave'
 * - action: 'updateLeaveStatus'
 * - action: 'verifyPin'
 */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    const action = body.action || "";

    if (action === "bind") {
      return jsonResponse(handleBindAccount(body));
    }
    if (action === "checkin") {
      return jsonResponse(handleCheckin(body));
    }
    if (action === "saveGeofence") {
      return jsonResponse(handleSaveGeofence(body));
    }
    if (action === "saveLineToken") {
      return jsonResponse(handleSaveLineToken(body));
    }
    if (action === "saveEmployee") {
      return jsonResponse(handleSaveEmployee(body));
    }
    if (action === "deleteEmployee") {
      return jsonResponse(handleDeleteEmployee(body));
    }
    if (action === "unbindEmployee") {
      return jsonResponse(handleUnbindEmployee(body));
    }
    if (action === "submitLeave") {
      return jsonResponse(handleSubmitLeave(body));
    }
    if (action === "updateLeaveStatus") {
      return jsonResponse(handleUpdateLeaveStatus(body));
    }
    if (action === "verifyPin") {
      return jsonResponse(handleVerifyPin(body));
    }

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

/**
 * ดึงรายชื่อ LINE UserID ของหัวหน้าทั้งหมดที่มี Role เป็น Admin
 */
function getAdminLineUserIds() {
  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
  const rows = sheet.getDataRange().getValues();
  const adminIds = [];

  for (let i = 1; i < rows.length; i++) {
    const uid = String(rows[i][0] || "").trim();
    const role = String(rows[i][3] || "").trim().toLowerCase();
    if (uid && role === "admin" && adminIds.indexOf(uid) === -1) {
      adminIds.push(uid);
    }
  }
  return adminIds;
}

/**
 * ส่งข้อความ Push Message ผ่าน LINE Messaging API ไปยัง LINE UserID ที่ระบุ
 */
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

/**
 * บันทึก LINE Channel Access Token จากหน้า Admin Dashboard และส่งข้อความทดสอบหา Admin
 */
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
      text: "✅ เชื่อมต่อระบบแจ้งเตือน LINE OA สำเร็จ!\nเมื่อพนักงานกดยื่นใบลาหรือเปิดดูสลิปเงินเดือน ระบบจะแจ้งเตือนเข้าแชทนี้พร้อมปุ่มกดอนุมัติทันทีครับ"
    }]);
    if (ok) sentCount++;
  });

  return {
    status: "success",
    message: "บันทึก LINE OA Token เรียบร้อยแล้ว" + (sentCount > 0 ? " (ส่งข้อความทดสอบหา Admin " + sentCount + " ท่านแล้ว)" : " (อย่าลืมตั้ง Role เป็น Admin และผูกบัญชี LINE เพื่อรับแจ้งเตือน)")
  };
}

/**
 * สร้างการ์ด Flex Message ใบลาพร้อมปุ่ม "✅ อนุมัติทันที" และ "❌ ไม่อนุมัติ" ส่งหาหัวหน้า (Admin)
 */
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
          { type: "text", text: "LEAVE REQUEST • แจ้งเตือนหัวหน้า", color: "#34D399", size: "xxs", weight: "bold" },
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
          },
          {
            type: "box",
            layout: "baseline",
            contents: [
              { type: "text", text: "รหัสใบลา", color: "#94A3B8", size: "xs", flex: 2 },
              { type: "text", text: "#" + leaveInfo.leaveId, color: "#64748B", size: "xs", flex: 5 }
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
            action: {
              type: "uri",
              label: "✅ อนุมัติทันที",
              uri: approveUrl
            }
          },
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: {
              type: "uri",
              label: "❌ ไม่อนุมัติ",
              uri: rejectUrl
            }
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

// ============================================================================
// 📍 ระบบตั้งค่าและตรวจสอบพิกัด GPS (Geofencing)
// ============================================================================

function getBranchGeofence(branchName) {
  const targetBranch = String(branchName || "Main_Branch").trim();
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
  const branch = String(body.branch || "Main_Branch").trim();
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
    if (String(rows[i][0]).trim() === branch) {
      sheet.getRange(i + 1, 2, 1, 5).setValues([[enabled, lat, lng, radius, nowStr]]);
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
  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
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
        allowance: Number(rows[i][6] || 0)
      };
    }
  }
  return null;
}

function findEmployeeByEmpId(empId) {
  if (!empId) return null;
  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim().toUpperCase() === String(empId).trim().toUpperCase()) {
      return {
        userId: String(rows[i][0] || "").trim(),
        empId: String(rows[i][1]).trim(),
        name: String(rows[i][2]).trim(),
        role: String(rows[i][3] || "Staff").trim()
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
      role: emp.role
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

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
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
  const role = String(body.role || "Staff").trim();
  const pin = String(body.pin || "1234").trim();
  const baseSalary = Number(body.baseSalary || 0);
  const allowance = Number(body.allowance || 0);

  if (!empId || !name) {
    return { status: "error", message: "กรุณากรอกรหัสพนักงานและชื่อ-นามสกุลให้ครบถ้วน" };
  }

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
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
    sheet.getRange(targetRowIndex, 1, 1, 7).setValues([[
      existingUserId,
      empId,
      name,
      role,
      "'" + pin,
      baseSalary,
      allowance
    ]]);
    return { status: "success", message: "อัปเดตข้อมูลพนักงาน " + empId + " (" + name + ") เรียบร้อยแล้ว" };
  }

  sheet.appendRow(["", empId, name, role, "'" + pin, baseSalary, allowance]);
  return { status: "success", message: "เพิ่มพนักงานใหม่ " + empId + " (" + name + ") เรียบร้อยแล้ว" };
}

function handleUnbindEmployee(body) {
  const empId = String(body.empId || "").trim().toUpperCase();
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงาน" };

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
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

  const sheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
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
// 2. ระบบสร้าง Dynamic QR Code & ลงเวลาเข้า-ออกงาน (QR_Tokens & Logs)
// ============================================================================

function handleGenerateQR(branch, clientToken) {
  const sheet = getOrCreateSheet("QR_Tokens", ["Token", "ExpireTime", "Branch"]);
  const branchName = String(branch || "Main_Branch").trim();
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

function handleCheckin(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp) {
    return { status: "error", message: "ไม่พบข้อมูลพนักงาน กรุณาลงทะเบียนก่อน" };
  }

  const type = String(body.type || "เข้างาน").trim();
  const branch = String(body.branch || "Main_Branch").trim();
  const token = body.token ? String(body.token).trim() : "";

  const userLat = parseFloat(body.lat);
  const userLng = parseFloat(body.lng);
  if (isNaN(userLat) || isNaN(userLng)) {
    return {
      status: "error",
      message: "กรุณาเปิด GPS และอนุญาตการเข้าถึงตำแหน่ง (Location) ก่อนกด" + type
    };
  }

  let distanceMeters = null;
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

  if (token && !validateDynamicToken(token)) {
    return { status: "error", message: "รหัส QR Code หมดอายุแล้ว กรุณาสแกนใหม่อีกครั้งที่หน้าจอ" };
  }

  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, "dd/MM/yyyy");
  const timeStr = Utilities.formatDate(now, TIMEZONE, "HH:mm:ss");
  const gpsStr = userLat.toFixed(6) + "," + userLng.toFixed(6);

  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS"]);
  logSheet.appendRow([now, "'" + dateStr, "'" + timeStr, emp.empId, emp.name, type, branch, gpsStr]);

  return {
    status: "success",
    message: "บันทึก" + type + "สำเร็จ (" + emp.name + ")",
    date: dateStr,
    time: timeStr,
    distance: distanceMeters
  };
}

function getEmployeeMonthlyStats(empId) {
  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS"]);
  const rows = logSheet.getDataRange().getValues();
  const now = new Date();
  const currentMonthYear = Utilities.formatDate(now, TIMEZONE, "MM/yyyy");

  const uniqueDays = new Set();
  const empLogs = [];

  for (let i = rows.length - 1; i >= 1; i--) {
    const rowEmpId = String(rows[i][3]).trim();
    if (rowEmpId !== empId) continue;

    const dateVal = formatSheetDate(rows[i][1]);
    const timeVal = formatSheetTime(rows[i][2]);
    const typeVal = String(rows[i][5]).trim();

    if (typeVal === "เข้างาน" && dateVal.endsWith(currentMonthYear)) {
      uniqueDays.add(dateVal);
    }

    if (empLogs.length < 5) {
      empLogs.push({
        date: dateVal,
        time: timeVal,
        type: typeVal,
        branch: String(rows[i][6] || "").trim()
      });
    }
  }

  return {
    totalDays: uniqueDays.size,
    recentLogs: empLogs
  };
}

// ============================================================================
// 3. ระบบลางาน & แจ้งเตือนหัวหน้าทาง LINE OA (เฟส 2 - แท็บ Leaves)
// ============================================================================

function handleGetLeaves(userId) {
  const emp = findEmployeeByUserId(userId);
  if (!emp) {
    return { status: "unregistered" };
  }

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

    if ((status === "Approved" || status === "อนุมัติ") && quota[leaveType] !== undefined) {
      const days = countInclusiveDays(startDate, endDate);
      quota[leaveType] = Math.max(0, quota[leaveType] - days);
    }

    myLeaves.push({
      leaveId: leaveId,
      leaveType: leaveType,
      startDate: startDate,
      endDate: endDate,
      status: status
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
  if (!emp) {
    return { status: "error", message: "กรุณาลงทะเบียนพนักงานก่อนยื่นใบลา" };
  }

  const leaveType = String(body.leaveType || "ลาป่วย").trim();
  const startDate = String(body.startDate || "").trim();
  const endDate = String(body.endDate || "").trim();
  const reason = String(body.reason || "").trim();
  const days = countInclusiveDays(startDate, endDate);

  if (!startDate || !endDate) {
    return { status: "error", message: "กรุณาระบุวันที่ลาให้ครบถ้วน" };
  }

  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const leaveId = "LV" + Utilities.formatDate(new Date(), TIMEZONE, "yyMMddHHmmss");

  leaveSheet.appendRow([
    leaveId,
    emp.empId,
    emp.name,
    leaveType,
    "'" + startDate,
    "'" + endDate,
    "Pending",
    reason
  ]);

  // ส่ง Push Message การ์ดใบลาพร้อมปุ่มกดอนุมัติทันทีไปหาหัวหน้า (Admin) ทุกคน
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

  if (!leaveId || !newStatus) {
    return { status: "error", message: "ข้อมูลไม่ครบถ้วน" };
  }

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

      // ส่ง LINE Push Message แจ้งผลการอนุมัติกลับไปหาพนักงานทันที
      const targetEmp = findEmployeeByEmpId(empId);
      let employeeNotified = false;
      if (targetEmp && targetEmp.userId) {
        const isApproved = (newStatus === "Approved" || newStatus === "อนุมัติ");
        const statusText = isApproved ? "✅ อนุมัติแล้ว (Approved)" : "❌ ไม่อนุมัติ (Rejected)";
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
        message: "อัปเดตสถานะใบลา #" + leaveId + " เป็น " + newStatus + " เรียบร้อยแล้ว" + (employeeNotified ? " (แจ้งผลเข้า LINE พนักงานแล้ว)" : "")
      };
    }
  }

  return { status: "error", message: "ไม่พบรหัสใบลา " + leaveId };
}

// ============================================================================
// 4. ระบบ HR Admin Dashboard & สลิปเงินเดือน e-Slip (เฟส 3)
// ============================================================================

function handleGetAdminData() {
  const empSheet = getOrCreateSheet("Employees", ["UserID", "EmpID", "Name", "Role", "PIN", "BaseSalary", "Allowance"]);
  const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS"]);
  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);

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
      allowance: Number(empRows[i][6] || 0)
    });
  }

  const logRows = logSheet.getDataRange().getValues();
  const logs = [];
  for (let i = logRows.length - 1; i >= 1 && logs.length < 100; i--) {
    logs.push({
      date: formatSheetDate(logRows[i][1]),
      time: formatSheetTime(logRows[i][2]),
      empId: String(logRows[i][3]).trim(),
      name: String(logRows[i][4]).trim(),
      type: String(logRows[i][5]).trim(),
      branch: String(logRows[i][6] || "").trim(),
      gps: String(logRows[i][7] || "").trim()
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

  return {
    status: "success",
    todayDate: Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy"),
    geofence: getBranchGeofence("Main_Branch"),
    lineTokenConfigured: Boolean(getLineAccessToken()),
    employees: employees,
    logs: logs,
    leaves: leaves
  };
}

function handleVerifyPin(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp) {
    return { status: "error", message: "ไม่พบข้อมูลพนักงานที่ผูกกับบัญชี LINE นี้" };
  }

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

  // ส่งแจ้งเตือนเข้า LINE ของหัวหน้า (Admin) เมื่อพนักงานเปิดดูสลิปเงินเดือน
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

function countInclusiveDays(startStr, endStr) {
  const s = new Date(startStr);
  const e = new Date(endStr);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 1;
  return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
