/**
 * ============================================================================
 * 🕒 MESATI — Smart HR System - Google Apps Script Backend (Code.gs)
 * Final Development Requirement Brief Edition (Simple, Friendly & Flexible)
 * ============================================================================
 * วิธีติดตั้ง:
 * 1. เปิดไฟล์ Google Sheets (`Attendance_System`)
 * 2. ไปที่เมนู Extensions (ส่วนขยาย) > Apps Script
 * 3. นำโค้ดทั้งหมดในไฟล์นี้ไปวางแทนที่ใน `Code.gs`
 * 4. (แนะนำ) กดรันฟังก์ชัน `setupSheets()` 1 ครั้งเพื่อสร้างแท็บและหัวคอลัมน์อัตโนมัติ
 * 5. (แนะนำ) กดรันฟังก์ชัน `setupDailyTriggers()` 1 ครั้งเพื่อเปิดระบบแจ้งเตือน 13.01 น. และ 21.00 น.
 * 6. กด Deploy > New deployment (หรือ Manage deployments > Edit > New version)
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 7. คัดลอก Web App URL (/exec) ไปใส่ในไฟล์ `js/config.js`
 * ============================================================================
 */

const TIMEZONE = "Asia/Bangkok";
const APP_BASE_URL_DEFAULT = "https://zmarktv.github.io/attendance-app";
const QR_TOKEN_TTL_SECONDS = 30;
const LOCATION_QR_TOKEN_TTL_SECONDS = 60;
const LOCATION_QR_MAX_RADIUS_METERS = 100;

// เงื่อนไขเวลาทำงานปกติของบริษัท (Section 03: Working Hours & Conditions)
const SCHEDULE_RULES = {
  WORK_START: "10:00:00",
  EARLY_BIRD_BEFORE: "09:30:00",
  GRACE_UNTIL: "10:15:00",
  WORK_END: "18:00:00",
  EARLY_OUT_BEFORE: "18:00:00",
  EXTRA_EFFORT_FROM: "19:00:00"
};

const EMPLOYEES_HEADERS = [
  "Line_User_ID", "EmpID", "Name", "Nickname", "Role", "PIN", "Salary", "Allowance",
  "Department", "Start_Date", "Status", "Personal_Leave_Bal", "Sick_Leave_Bal", "Annual_Leave_Bal"
];

const ADMIN_USERS_HEADERS = [
  "Username", "Password", "Display_Name", "Role", "Status"
];

const PROJECTS_HEADERS = [
  "Project_ID", "Project_Date", "Project_Name", "Call_Time", "Leader_EmpID", "Status"
];

const QR_TOKENS_HEADERS = [
  "Token", "ExpireTime", "Branch", "Work_Type", "Project_Name", "Project_Start_Time", "Created_By", "GPS"
];

const PAYROLL_HEADERS = [
  "Year_Month", "EmpID", "Name", "Department", "Base_Salary", "Allowance", "OT_Bonus", "Other_Income",
  "Late_Minutes", "Late_Deduction", "Absent_Deduction", "SSO", "Tax", "Other_Deduction",
  "Net_Pay", "Status", "Published_At", "Note", "Updated_By"
];

const AUDIT_LOG_HEADERS = [
  "Timestamp", "Actor", "ActorRole", "Action", "Target", "Before", "After", "Reason"
];

const SYSTEM_ERRORS_HEADERS = [
  "Timestamp", "Context", "Message", "Stack"
];

const EXEC_TOKEN_PREFIX = "EXEC_TOKEN_";
const EXEC_TOKEN_TTL = 21600; // 6 hours

const MONTHLY_LOG_HEADERS = [
  "Business_Date", "EmpID", "Name", "Work_Type", "Project_Name",
  "Check_In", "Check_Out", "Status", "Late_Minutes", "Is_Early_Bird", "Is_Extra_Effort", "Location_Note"
];

const MONTHLY_SUMMARY_HEADERS = [
  "Year_Month", "EmpID", "Working_Days", "Early_Bird_Count", "Late_Count",
  "Total_Late_Mins", "Extra_Effort_Count", "Missing_In_Count", "Missing_Out_Count"
];

// สิทธิ์วันลาเริ่มต้นตามตัวอย่าง Section 7.4
const DEFAULT_QUOTA = {
  "ลากิจ": 7,
  "ลาป่วย": 30,
  "ลาพักร้อน": 6
};

const THAI_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/**
 * ฟังก์ชันช่วยสร้างแท็บและหัวตารางอัตโนมัติครบตามโครงสร้าง MESATI Smart HR (Preserves existing tabs & data)
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const schema = {
    "Employees": EMPLOYEES_HEADERS,
    "Admin_Users": ADMIN_USERS_HEADERS,
    "Projects": PROJECTS_HEADERS,
    "QR_Tokens": QR_TOKENS_HEADERS,
    "Logs": ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"],
    "Monthly_Summary": MONTHLY_SUMMARY_HEADERS,
    "Leaves": ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"],
    "Corrections": ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"],
    "Requests": ["ReqID", "UserID", "EmpID", "EmpName", "Type", "Detail", "Status", "Approved_By"],
    "Holidays": ["HolidayID", "Date", "Name", "Type", "CreatedAt"],
    "Settings": ["Branch", "Enabled", "Lat", "Lng", "RadiusMeters", "UpdatedAt"],
    "Payroll_Monthly": PAYROLL_HEADERS,
    "Audit_Log": AUDIT_LOG_HEADERS,
    "System_Errors": SYSTEM_ERRORS_HEADERS
  };

  Object.keys(schema).forEach(function(sheetName) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    const targetHeaders = schema[sheetName];
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(targetHeaders);
      sheet.setFrozenRows(1);
      if (sheetName === "Employees") {
        sheet.appendRow(["", "EMP01", "ณัฐพนธ์ ใจดี", "มาร์ค", "Super Admin", "'" + hashSecret_("1234"), 25000, 0, "Management", "", "Active", 7, 30, 6]);
        sheet.appendRow(["", "EMP02", "กานดา รักงาน", "กาน", "Project Leader", "'" + hashSecret_("1234"), 20000, 0, "Production", "", "Active", 7, 30, 6]);
        sheet.appendRow(["", "EMP03", "ธนพล คนขยัน", "พล", "Employee", "'" + hashSecret_("1234"), 18000, 0, "Creative", "", "Active", 7, 30, 6]);
      }
    } else {
      if (sheetName === "Employees") {
        ensureEmployeesNicknameColumn_(sheet);
      }
      // อัปเกรดหัวคอลัมน์ที่ขาดโดยไม่ลบข้อมูลเดิม
      const currentCols = sheet.getLastColumn();
      if (currentCols < targetHeaders.length) {
        for (let c = currentCols + 1; c <= targetHeaders.length; c++) {
          sheet.getRange(1, c).setValue(targetHeaders[c - 1]);
        }
      }
    }
  });

  // สร้างแท็บ Logs_YYYY_MM ของเดือนปัจจุบันอัตโนมัติ
  getMonthlyLogSheet(new Date());

  try {
    setupDailyTriggers();
  } catch (e) {
    logSystemError_("setupSheets.setupDailyTriggers", e);
  }
}

/**
 * ตั้งเวลา Trigger แจ้งเตือนลืมเช็กอิน (13:01:00 น.) และลืมเช็กเอาต์ (21:00:00 น.) อัตโนมัติแม่นยำรายนาที (Section 6.1 & 6.3)
 */
function setupDailyTriggers() {
  const legacyNames = [
    "cronCheckMissingCheckins1301",
    "cronCheckMissingCheckouts2100",
    "cronCheckMissingCheckIn",
    "cronCheckMissingCheckOut",
    "cronCheckExactSchedule",
    "cronRun1301Reminder",
    "cronRun2100Reminder",
    "autoBackupSpreadsheet"
  ];
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function(t) {
    if (legacyNames.indexOf(t.getHandlerFunction()) !== -1) {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger("cronRun1301Reminder")
    .timeBased()
    .everyDays(1)
    .atHour(13)
    .nearMinute(1)
    .create();

  ScriptApp.newTrigger("cronRun2100Reminder")
    .timeBased()
    .everyDays(1)
    .atHour(21)
    .nearMinute(0)
    .create();

  ScriptApp.newTrigger("autoBackupSpreadsheet")
    .timeBased()
    .onMonthDay(1)
    .atHour(3)
    .create();
}

function cronRun1301Reminder() {
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("LAST_REMIND_1301_DATE") === todayIso) return { status: "skipped", reason: "already_sent" };
  const res = handleSendMissingCheckinReminders();
  if (res && res.status === "success") {
    withScriptLock_(function () {
      props.setProperty("LAST_REMIND_1301_DATE", todayIso);
    });
  }
  return res;
}

function cronRun2100Reminder() {
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("LAST_REMIND_2100_DATE") === todayIso) return { status: "skipped", reason: "already_sent" };
  const res = handleSendMissingCheckoutReminders();
  if (res && res.status === "success") {
    withScriptLock_(function () {
      props.setProperty("LAST_REMIND_2100_DATE", todayIso);
    });
  }
  return res;
}

function cronCheckExactSchedule() {
  const hhmm = Utilities.formatDate(new Date(), TIMEZONE, "HH:mm");
  if (hhmm >= "13:01" && hhmm <= "13:15") return cronRun1301Reminder();
  if (hhmm >= "21:00" && hhmm <= "21:15") return cronRun2100Reminder();
}

function cronCheckMissingCheckIn() {
  return cronRun1301Reminder();
}

function cronCheckMissingCheckOut() {
  return cronRun2100Reminder();
}

function cronCheckMissingCheckins1301() {
  return cronRun1301Reminder();
}

function cronCheckMissingCheckouts2100() {
  return cronRun2100Reminder();
}

// ============================================================================
// HTTP GET & POST Routers
// ============================================================================

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || "").trim();

    if (action === "ping") {
      return jsonResponse({ status: "ok", ts: Date.now(), version: "20261228e" });
    }
    if (action === "getUserInfo") {
      const tokCheck = verifyLiffIdToken_(params);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      return jsonResponse(handleGetUserInfo(tokCheck.sub || params.userId, params.branch));
    }
    if (action === "getToken" || action === "generateQR") {
      const kioskKeyCfg = String(PropertiesService.getScriptProperties().getProperty("KIOSK_API_KEY") || "").trim();
      if (kioskKeyCfg) {
        const providedKey = String(params.kioskKey || "").trim();
        if (!providedKey || !timingSafeEqualStr_(providedKey, kioskKeyCfg)) {
          const auth = verifyAdminAuth(params, "HR");
          if (!auth.authorized) return jsonResponse(auth);
        }
      }
      // Forbid ad-hoc On Location QR creation via public getToken
      if (normalizeWorkType_(params.workType) === "On Location") {
        return jsonResponse({ status: "error", message: "กรุณาสร้าง QR ออกกองผ่านหน้า Location QR เท่านั้น" });
      }
      return jsonResponse(handleGenerateQR(
        params.branch,
        params.token,
        "Office",
        params.projectName,
        ""
      ));
    }
    if (action === "getLeaves") {
      const tokCheck = verifyLiffIdToken_(params);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      return jsonResponse(handleGetLeaves(tokCheck.sub || params.userId));
    }
    if (action === "getCorrections") {
      const tokCheck = verifyLiffIdToken_(params);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      return jsonResponse(handleGetCorrections(tokCheck.sub || params.userId));
    }
    if (action === "verifyAdminToken") {
      return jsonResponse(handleVerifyAdminToken(params));
    }
    if (action === "getAdminData") {
      const auth = verifyAdminAuth(params, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetAdminData(auth));
    }
    if (action === "getProjects") {
      const auth = verifyAdminAuth(params, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetProjects(params));
    }
    if (action === "getAdminUsers") {
      const auth = verifyAdminAuth(params, "SUPER_ADMIN");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetAdminUsers());
    }
    if (action === "auditSheets") {
      const auth = verifyAdminAuth(params, "SUPER_ADMIN");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleAuditSheets());
    }
    if (action === "getMyActiveProjects") {
      const tokCheck = verifyLiffIdToken_(params);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      return jsonResponse(handleGetMyActiveProjects(tokCheck.sub || params.userId));
    }
    if (action === "generateLocationQR") {
      const tokCheck = verifyLiffIdToken_(params);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      if (tokCheck.sub) params.userId = tokCheck.sub;
      return jsonResponse(handleGenerateLocationQR(params));
    }
    if (action === "getHolidays") {
      return jsonResponse(handleGetHolidays());
    }
    if (action === "getLeaveRules") {
      return jsonResponse({ status: "success", leaveRules: getLeaveRules() });
    }
    if (action === "getMyAttendanceHistory") {
      const tokCheck = verifyLiffIdToken_(params);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      return jsonResponse(handleGetMyAttendanceHistory(tokCheck.sub || params.userId, params.yearMonth || params.month));
    }
    if (action === "getDailyOverview") {
      const auth = verifyAdminAuth(params, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetDailyOverview(params));
    }
    if (action === "getAttendanceLogs") {
      const auth = verifyAdminAuth(params, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetAttendanceLogs(params));
    }
    if (action === "getMonthlyReport") {
      const auth = verifyAdminAuth(params, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetMonthlyReport(params));
    }
    if (action === "getPayrollMonth") {
      const auth = verifyAdminAuth(params, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetPayrollMonth(params));
    }
    if (action === "getAuditLogs") {
      const auth = verifyAdminAuth(params, "SUPER_ADMIN");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(handleGetAuditLogs(params));
    }

    return jsonResponse({ status: "ok", message: "MESATI — Smart HR System API is running" });
  } catch (err) {
    logSystemError_("doGet:" + ((e && e.parameter && e.parameter.action) || ""), err);
    return jsonResponse({ status: "error", message: "เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง" });
  }
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const body = JSON.parse(rawBody);

    // 1. รองรับ LINE Messaging API Webhook Events (ตรวจสอบ WEBHOOK_SECRET หากตั้งค่าไว้)
    if (body.events && Array.isArray(body.events)) {
      const configuredSecret = String(PropertiesService.getScriptProperties().getProperty("WEBHOOK_SECRET") || "").trim();
      if (configuredSecret) {
        const providedSecret = String((e && e.parameter && e.parameter.webhookSecret) || "").trim();
        if (!providedSecret || !timingSafeEqualStr_(providedSecret, configuredSecret)) {
          logSystemError_("doPost.webhook.unauthorized", "Invalid webhookSecret");
          return jsonResponse({ status: "error", code: "UNAUTHORIZED", message: "Unauthorized webhook" });
        }
      }
      return jsonResponse(handleLineWebhookEvents(body.events));
    }

    const action = String(body.action || "").trim();

    // Executive (Non-LINE) Authentication endpoints
    if (action === "adminLogin") return jsonResponse(handleAdminLogin(body));
    if (action === "verifyAdminToken") return jsonResponse(handleVerifyAdminToken(body));
    if (action === "adminLogout") return jsonResponse(handleAdminLogout(body));

    // Employee-facing & Project Leader endpoints (verify LIFF ID token if present or if STRICT_LIFF_TOKEN=true)
    const employeeActions = {
      bind: function () { return handleBindAccount(body); },
      checkin: function () {
        // Strip internal trust flags from external HTTP payloads
        delete body._internalTrusted;
        delete body.skipGpsRequired;
        delete body.fromWebhook;
        delete body.projStart;
        return handleCheckin(body);
      },
      getMyActiveProjects: function () { return handleGetMyActiveProjects(body.userId); },
      generateLocationQR: function () { return handleGenerateLocationQR(body); },
      leaderSelfCheckin: function () { return handleLeaderSelfCheckin(body); },
      submitLeave: function () { return handleSubmitLeave(body); },
      submitCorrection: function () { return handleSubmitCorrection(body); },
      submitRequest: function () { return handleSubmitUnifiedRequest(body); },
      cancelRequest: function () { return handleCancelRequest(body); },
      sendLeaveBalanceMessage: function () { return handleSendLeaveBalanceMessage(body); },
      sendMyAttendanceMessage: function () { return handleSendMyAttendanceMessage(body); },
      sendRichMenuCard: function () { return handleSendRichMenuCard(body); },
      verifyPin: function () { return handleVerifyPin(body); },
      changeEmployeePin: function () { return handleChangeEmployeePin(body); }
    };

    if (employeeActions[action]) {
      const tokCheck = verifyLiffIdToken_(body);
      if (!tokCheck.valid) return jsonResponse(tokCheck);
      if (tokCheck.sub) body.userId = tokCheck.sub;
      return jsonResponse(employeeActions[action]());
    }

    // Employee cancel-request vs Admin approve/reject
    if (action === "updateLeaveStatus") {
      if (String(body.status || "").trim() === "CancelRequested") {
        const tokCheck = verifyLiffIdToken_(body);
        if (!tokCheck.valid) return jsonResponse(tokCheck);
        if (tokCheck.sub) body.userId = tokCheck.sub;
        return jsonResponse(handleRequestCancelApprovedLeave_(body));
      }
      const auth = verifyAdminAuth(body, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      body.approvedBy = auth.displayName || "Admin";
      body._auth = auth;
      return jsonResponse(handleUpdateLeaveStatus(body));
    }

    if (action === "updateCorrectionStatus") {
      const auth = verifyAdminAuth(body, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      body.approvedBy = auth.displayName || "Admin";
      body._auth = auth;
      return jsonResponse(handleUpdateCorrectionStatus(body));
    }

    // HR / Admin Tier Endpoints
    const hrActions = {
      saveEmployee: function (auth) { return handleSaveEmployee(body, auth); },
      unbindEmployee: function (auth) { return handleUnbindEmployee(body, auth); },
      resetEmployeePin: function (auth) { return handleResetEmployeePin(body, auth); },
      getProjects: function () { return handleGetProjects(body); },
      saveProject: function (auth) { return handleSaveProject(body, auth); },
      cancelProject: function (auth) { return handleCancelProject(body, auth); },
      saveHoliday: function (auth) { return handleSaveHoliday(body, auth); },
      deleteHoliday: function (auth) { return handleDeleteHoliday(body, auth); },
      seedThaiHolidays: function (auth) { return handleSeedThaiHolidays(body, auth); },
      sendMissingCheckinReminders: function () { return handleSendMissingCheckinReminders(); },
      sendMissingCheckoutReminders: function () { return handleSendMissingCheckoutReminders(); },
      getDailyOverview: function () { return handleGetDailyOverview(body); },
      getAttendanceLogs: function () { return handleGetAttendanceLogs(body); },
      getMonthlyReport: function () { return handleGetMonthlyReport(body); },
      adjustAttendanceLog: function (auth) { return handleAdjustAttendanceLog(body, auth); },
      adjustLeaveBalance: function (auth) { return handleAdjustLeaveBalance(body, auth); },
      getPayrollMonth: function () { return handleGetPayrollMonth(body); },
      generatePayrollMonth: function (auth) { return handleGeneratePayrollMonth(body, auth); },
      savePayrollRow: function (auth) { return handleSavePayrollRow(body, auth); },
      importPayrollRows: function (auth) { return handleImportPayrollRows(body, auth); },
      publishPayrollMonth: function (auth) { return handlePublishPayrollMonth(body, auth); }
    };

    if (hrActions[action]) {
      const auth = verifyAdminAuth(body, "HR");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(hrActions[action](auth));
    }

    // Super Admin Tier Endpoints
    const superAdminActions = {
      saveGeofence: function (auth) { return handleSaveGeofence(body, auth); },
      saveLineToken: function (auth) { return handleSaveLineToken(body, auth); },
      createRichMenu: function () { return handleCreateLineRichMenu(); },
      deleteEmployee: function (auth) { return handleDeleteEmployee(body, auth); },
      auditSheets: function () { return handleAuditSheets(); },
      cleanupSheets: function (auth) { return handleCleanupSheets(body, auth); },
      saveLeaveRules: function (auth) { return handleSaveLeaveRules(body, auth); },
      saveSystemSettings: function (auth) { return handleSaveSystemSettings(body, auth); },
      getAdminUsers: function () { return handleGetAdminUsers(); },
      saveAdminUser: function (auth) { return handleSaveAdminUser(body, auth); },
      deleteAdminUser: function (auth) { return handleDeleteAdminUser(body, auth); },
      getAuditLogs: function () { return handleGetAuditLogs(body); }
    };

    if (superAdminActions[action]) {
      const auth = verifyAdminAuth(body, "SUPER_ADMIN");
      if (!auth.authorized) return jsonResponse(auth);
      return jsonResponse(superAdminActions[action](auth));
    }

    return jsonResponse({ status: "error", message: "Unknown action: " + action });
  } catch (err) {
    logSystemError_("doPost", err);
    return jsonResponse({ status: "error", message: "เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง" });
  }
}

// ============================================================================
// 💬 ระบบส่งแจ้งเตือน & โต้ตอบในแชท LINE OA (LINE Messaging API & Rich Menu)
// ============================================================================

function getLineAccessToken() {
  return PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_ACCESS_TOKEN") || "";
}

function getAppBaseUrl() {
  return PropertiesService.getScriptProperties().getProperty("APP_BASE_URL") || APP_BASE_URL_DEFAULT;
}

function getAdminLineUserIds() {
  const list = getCachedEmployeesList_();
  const adminIds = [];

  for (let i = 0; i < list.length; i++) {
    const uid = String(list[i].userId || "").trim();
    if (!uid || !isActiveEmployee_(list[i])) continue;
    if (isEmployeeAdminRole_(list[i].role) && adminIds.indexOf(uid) === -1) {
      adminIds.push(uid);
    }
  }
  return adminIds;
}

function isLineUserAdmin(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return false;
  return getAdminLineUserIds().indexOf(uid) !== -1;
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
    const code = res.getResponseCode();
    if (code >= 200 && code < 300) return true;
    logSystemError_("LINE.push", code + " " + String(res.getContentText() || "").slice(0, 200));
    return false;
  } catch (err) {
    logSystemError_("LINE.push", err);
    return false;
  }
}

/**
 * ตอบกลับข้อความเข้าห้องแชท LINE OA ทันทีด้วย replyToken (ฟรี ไม่เสียโควตา Push Message)
 */
function sendLineReplyMessage(replyToken, messagesArray) {
  const token = getLineAccessToken();
  if (!token || !replyToken) return false;

  try {
    const res = UrlFetchApp.fetch("https://api.line.me/v2/bot/message/reply", {
      method: "post",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      payload: JSON.stringify({
        replyToken: replyToken,
        messages: messagesArray
      }),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code >= 200 && code < 300) return true;
    logSystemError_("LINE.reply", code + " " + String(res.getContentText() || "").slice(0, 200));
    return false;
  } catch (err) {
    logSystemError_("LINE.reply", err);
    return false;
  }
}

function sendLineReplyWithPushFallback_(replyToken, userId, messagesArray) {
  if (replyToken && sendLineReplyMessage(replyToken, messagesArray)) return true;
  if (userId) return sendLinePushMessage(userId, messagesArray);
  return false;
}

/**
 * ส่งข้อความหาผู้รับหลายคนพร้อมกันแบบ Real-time ด้วย UrlFetchApp.fetchAll ไปยัง /message/push
 * (แบ่ง batch ละ 20 คน เพื่อรองรับองค์กรขนาด 50–100+ คนอย่างปลอดภัย)
 */
function sendLineMulticastMessage(userIdsArray, messagesArray) {
  const token = getLineAccessToken();
  if (!token || !Array.isArray(userIdsArray) || userIdsArray.length === 0) return 0;
  const uniqueIds = [];
  const seen = {};
  for (let i = 0; i < userIdsArray.length; i++) {
    const uid = String(userIdsArray[i] || "").trim();
    if (uid && !seen[uid]) {
      seen[uid] = true;
      uniqueIds.push(uid);
    }
  }
  if (uniqueIds.length === 0) return 0;

  let sentCount = 0;
  const CHUNK_SIZE = 20;
  for (let start = 0; start < uniqueIds.length; start += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(start, start + CHUNK_SIZE);
    try {
      const requests = chunk.map(function (uid) {
        return {
          url: "https://api.line.me/v2/bot/message/push",
          method: "post",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
          },
          payload: JSON.stringify({
            to: uid,
            messages: messagesArray
          }),
          muteHttpExceptions: true
        };
      });
      const responses = UrlFetchApp.fetchAll(requests);
      for (let i = 0; i < responses.length; i++) {
        const code = responses[i].getResponseCode();
        if (code >= 200 && code < 300) sentCount++;
        else logSystemError_("LINE.multicast", code + " " + String(responses[i].getContentText() || "").slice(0, 150));
      }
    } catch (err) {
      logSystemError_("LINE.multicast", err);
    }
  }
  return sentCount;
}

/**
 * ส่ง Reply หา Admin และ Push หาพนักงานพร้อมกันแบบขนานด้วย UrlFetchApp.fetchAll (ลดเวลาตอบกลับลงครึ่งหนึ่ง)
 */
function sendLineReplyAndPushParallel(replyToken, replyMessages, pushUserId, pushMessages) {
  const token = getLineAccessToken();
  if (!token) return { replied: false, pushed: false };

  const requests = [];
  let replyIdx = -1;
  let pushIdx = -1;

  if (replyToken && Array.isArray(replyMessages) && replyMessages.length > 0) {
    replyIdx = requests.length;
    requests.push({
      url: "https://api.line.me/v2/bot/message/reply",
      method: "post",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      payload: JSON.stringify({
        replyToken: replyToken,
        messages: replyMessages
      }),
      muteHttpExceptions: true
    });
  }

  if (pushUserId && Array.isArray(pushMessages) && pushMessages.length > 0) {
    pushIdx = requests.length;
    requests.push({
      url: "https://api.line.me/v2/bot/message/push",
      method: "post",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      payload: JSON.stringify({
        to: String(pushUserId).trim(),
        messages: pushMessages
      }),
      muteHttpExceptions: true
    });
  }

  if (requests.length === 0) return { replied: false, pushed: false };

  try {
    const responses = UrlFetchApp.fetchAll(requests);
    const replied = replyIdx !== -1 && responses[replyIdx] && responses[replyIdx].getResponseCode() >= 200 && responses[replyIdx].getResponseCode() < 300;
    const pushed = pushIdx !== -1 && responses[pushIdx] && responses[pushIdx].getResponseCode() >= 200 && responses[pushIdx].getResponseCode() < 300;
    return { replied: replied, pushed: pushed };
  } catch (err) {
    return { replied: false, pushed: false };
  }
}

/**
 * เก็บสถานะการสนทนาของพนักงานแต่ละคนในแชท LINE (เช่น รอแชร์ Location WFH, รอพิมพ์เหตุผล WFH, รอพิมพ์เวลาที่ลืมลงเวลา)
 */
function setUserChatState(userId, stateObj) {
  if (!userId) return;
  const cache = CacheService.getScriptCache();
  if (!stateObj) {
    cache.remove("CHAT_STATE_" + userId);
  } else {
    cache.put("CHAT_STATE_" + userId, JSON.stringify(stateObj), 1800); // อายุ 30 นาที
  }
}

function getUserChatState(userId) {
  if (!userId) return null;
  const raw = CacheService.getScriptCache().get("CHAT_STATE_" + userId);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

// ============================================================================
// 🎨 สร้างการ์ด Smart Message (Flex Message) ทั้ง 6 ปุ่มให้แสดงในแชท LINE OA
// ============================================================================

/**
 * ปุ่มที่ 2: การ์ด Work From Home (3 ตัวเลือกในแชท LINE)
 * - WFH check-in + Location
 * - WFH Check-out
 * - ขออนุญาต WFH
 */
function buildUnregisteredGuardCard_(title) {
  return {
    type: "flex",
    altText: title || "กรุณาลงทะเบียนพนักงานก่อนใช้งาน",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "sm",
        contents: [
          { type: "text", text: "MESATI Smart HR", weight: "bold", size: "xs", color: "#F4B400" },
          { type: "text", text: title || "ยังไม่ได้ผูกบัญชีพนักงาน", weight: "bold", size: "md", color: "#222222", wrap: true },
          { type: "text", text: "กรุณาเปิดหน้าลงทะเบียนและระบุรหัสพนักงาน + PIN เพื่อเชื่อมต่อบัญชี LINE ก่อนใช้งานครับ", size: "xs", color: "#64748B", wrap: true }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button",
          style: "primary",
          color: "#F4B400",
          action: { type: "uri", label: "ลงทะเบียน / เปิดระบบพนักงาน", uri: getLiffUrl_("") }
        }]
      }
    }
  };
}

function buildWfhSmartCard() {
  return {
    type: "flex",
    altText: "Work From Home — ลงเวลาทำงานนอกสถานที่",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "text", text: "Work From Home", weight: "bold", size: "md", color: "#0F172A" },
          {
            type: "box",
            layout: "vertical",
            spacing: "sm",
            contents: [
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "postback", label: "WFH Check-in + Location", data: "action=wfh_checkin_start", displayText: "WFH Check-in + Location" },
                contents: [{ type: "text", text: "📍 WFH Check-in + Location", size: "sm", color: "#0F172A" }]
              },
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "postback", label: "WFH Check-out", data: "action=wfh_checkout_now", displayText: "WFH Check-out" },
                contents: [{ type: "text", text: "🏁 WFH Check-out", size: "sm", color: "#0F172A" }]
              },
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "postback", label: "ขออนุญาต WFH", data: "action=wfh_request_start", displayText: "ขออนุญาต WFH" },
                contents: [{ type: "text", text: "🏠 ขออนุญาต WFH", size: "sm", color: "#0F172A" }]
              }
            ]
          }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button", style: "secondary", height: "sm",
          action: { type: "uri", label: "เปิดหน้าเว็บ WFH", uri: getLiffUrl_("wfh") }
        }]
      }
    }
  };
}

/**
 * ปุ่มที่ 3: การ์ด Leave Request (เลือกประเภทการลา 3 ตัวเลือกในแชท LINE -> กดแล้วเปิดหน้าเว็บกรอกรายละเอียด)
 */
function buildLeaveRequestSmartCard() {
  return {
    type: "flex",
    altText: "Leave Request — เลือกประเภทการลาที่ต้องการยื่นคำร้อง",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "text", text: "Leave Request", weight: "bold", size: "md", color: "#0F172A" },
          { type: "text", text: "เลือกประเภทการลาที่ต้องการยื่นคำร้อง", size: "xs", color: "#64748B" },
          {
            type: "box",
            layout: "vertical",
            spacing: "sm",
            contents: [
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "uri", label: "ลากิจ", uri: getLiffUrl_("leave") + "&type=" + encodeURIComponent("ลากิจ") },
                contents: [{ type: "text", text: "ลากิจ — Personal Leave", size: "sm", color: "#0F172A" }]
              },
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "uri", label: "ลาป่วย", uri: getLiffUrl_("leave") + "&type=" + encodeURIComponent("ลาป่วย") },
                contents: [{ type: "text", text: "ลาป่วย — Sick Leave", size: "sm", color: "#0F172A" }]
              },
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "uri", label: "ลาพักร้อน", uri: getLiffUrl_("leave") + "&type=" + encodeURIComponent("ลาพักร้อน") },
                contents: [{ type: "text", text: "ลาพักร้อน — Annual Leave", size: "sm", color: "#0F172A" }]
              }
            ]
          }
        ]
      }
    }
  };
}

/**
 * ปุ่มที่ 4: การ์ด My Leave Balance (โครงสร้างเดียวกับ My Attendance + guard ผู้ใช้ยังไม่ผูก/พ้นสภาพ)
 */
function buildLeaveBalanceSmartCard(userId) {
  const emp = findEmployeeByUserId(userId);
  if (!emp) return buildUnregisteredGuardCard_("กรุณาลงทะเบียนก่อนตรวจสอบวันลา");
  if (!isActiveEmployee_(emp)) {
    return { type: "text", text: "⛔ บัญชีพนักงานของคุณถูกระงับหรือพ้นสภาพแล้ว หากมีข้อสงสัยกรุณาติดต่อฝ่ายบุคคลครับ" };
  }

  const leaveData = handleGetLeaves(userId);
  const now = new Date();
  const thaiYear = now.getFullYear() + 543;
  const baseQ = (leaveData && leaveData.baseQuota) ? leaveData.baseQuota : DEFAULT_QUOTA;
  const q = (leaveData && leaveData.quota) ? leaveData.quota : baseQ;
  const elig = (leaveData && leaveData.eligibility) ? leaveData.eligibility : {};
  const tenure = (leaveData && leaveData.tenure) ? leaveData.tenure : null;

  const personalLeft = q["ลากิจ"] !== undefined ? q["ลากิจ"] : baseQ["ลากิจ"];
  const sickLeft = q["ลาป่วย"] !== undefined ? q["ลาป่วย"] : baseQ["ลาป่วย"];
  const annualLeft = q["ลาพักร้อน"] !== undefined ? q["ลาพักร้อน"] : baseQ["ลาพักร้อน"];
  const annualElig = elig["ลาพักร้อน"] || { eligible: true, reason: "" };

  const pendingDays = (leaveData && leaveData.leaves ? leaveData.leaves : [])
    .filter(function(l) { return l.status === "Pending" || l.status === "รออนุมัติ"; })
    .reduce(function(sum, l) {
      const isHalf = String(l.reason || "").indexOf("ครึ่งวัน") !== -1;
      return sum + (isHalf ? 0.5 : countWorkingDays(l.startDate, l.endDate));
    }, 0);

  const headerContents = [
    { type: "text", text: "My Leave Balance", weight: "bold", size: "md", color: "#0F172A" },
    { type: "text", text: "สิทธิ์วันลาประจำปี " + thaiYear, size: "xs", color: "#64748B" }
  ];
  if (tenure && tenure.label) {
    headerContents.push({ type: "text", text: "อายุงาน: " + tenure.label, size: "xs", color: "#0284C7", weight: "bold" });
  }

  const quotaRows = [
    { type: "box", layout: "horizontal", contents: [
      { type: "text", text: "ลากิจ", size: "xs", color: "#0F172A", flex: 3 },
      { type: "text", text: personalLeft + " / " + baseQ["ลากิจ"] + " วัน", size: "sm", weight: "bold", color: "#15803D", align: "end", flex: 2 }
    ]},
    { type: "box", layout: "horizontal", contents: [
      { type: "text", text: "ลาป่วยที่ได้รับค่าจ้าง", size: "xs", color: "#0F172A", flex: 3 },
      { type: "text", text: sickLeft + " / " + baseQ["ลาป่วย"] + " วัน", size: "sm", weight: "bold", color: "#15803D", align: "end", flex: 2 }
    ]},
    { type: "box", layout: "horizontal", contents: [
      { type: "text", text: "ลาพักร้อน", size: "xs", color: "#0F172A", flex: 3 },
      { type: "text", text: annualElig.eligible ? (annualLeft + " / " + baseQ["ลาพักร้อน"] + " วัน") : "ยังไม่ครบกำหนด", size: "sm", weight: "bold", color: annualElig.eligible ? "#15803D" : "#DC2626", align: "end", flex: 2 }
    ]}
  ];

  if (!annualElig.eligible && annualElig.reason) {
    quotaRows.push({ type: "text", text: "หมายเหตุลาพักร้อน: " + annualElig.reason, size: "xxs", color: "#DC2626", wrap: true });
  }

  return {
    type: "flex",
    altText: "My Leave Balance — สิทธิ์วันลาประจำปี " + thaiYear,
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "box", layout: "vertical", spacing: "xs", contents: headerContents },
          { type: "separator", color: "#F1F5F9" },
          { type: "box", layout: "vertical", spacing: "md", contents: quotaRows },
          { type: "separator", color: "#F1F5F9" },
          { type: "box", layout: "vertical", contents: [
            { type: "text", text: "รออนุมัติ", size: "xs", color: "#475569" },
            { type: "text", text: pendingDays + " วัน", size: "sm", weight: "bold", color: "#0F172A" }
          ]}
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button", style: "secondary", height: "sm",
          action: { type: "uri", label: "ยื่นลา / ดูประวัติบนเว็บ", uri: getLiffUrl_("leave") }
        }]
      }
    }
  };
}

/**
 * ปุ่มที่ 5: การ์ด My Attendance (แสดงสถิติรายเดือนในแชท LINE ทันที + guard ผู้ใช้ยังไม่ผูก/พ้นสภาพ)
 */
function buildMyAttendanceSmartCard(userId) {
  const emp = findEmployeeByUserId(userId);
  if (!emp) return buildUnregisteredGuardCard_("กรุณาลงทะเบียนก่อนตรวจสอบสถิติ");
  if (!isActiveEmployee_(emp)) {
    return { type: "text", text: "⛔ บัญชีพนักงานของคุณถูกระงับหรือพ้นสภาพแล้ว หากมีข้อสงสัยกรุณาติดต่อฝ่ายบุคคลครับ" };
  }
  const stats = getEmployeeMonthlyStats(emp.empId);
  const now = new Date();
  const monthLabel = THAI_MONTHS[now.getMonth()] + " " + (now.getFullYear() + 543);

  return {
    type: "flex",
    altText: "My Attendance — " + monthLabel,
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "box", layout: "vertical", spacing: "xs", contents: [
            { type: "text", text: "My Attendance", weight: "bold", size: "md", color: "#0F172A" },
            { type: "text", text: monthLabel, size: "xs", color: "#64748B" }
          ]},
          { type: "separator", color: "#F1F5F9" },
          { type: "box", layout: "vertical", spacing: "md", contents: [
            { type: "box", layout: "vertical", contents: [
              { type: "text", text: "วันทำงานที่มีข้อมูลลงเวลา", size: "xs", color: "#475569" },
              { type: "text", text: stats.totalDays + " วัน", size: "sm", weight: "bold", color: "#0F172A" }
            ]},
            { type: "box", layout: "vertical", contents: [
              { type: "text", text: "Early Bird", size: "xs", color: "#475569" },
              { type: "text", text: stats.earlyBirdCount + " ครั้ง", size: "sm", weight: "bold", color: "#0F172A" }
            ]},
            { type: "box", layout: "vertical", contents: [
              { type: "text", text: "Late Check-in", size: "xs", color: "#475569" },
              { type: "text", text: stats.lateCount + " ครั้ง", size: "sm", weight: "bold", color: "#0F172A" }
            ]},
            { type: "box", layout: "vertical", contents: [
              { type: "text", text: "Extra Effort", size: "xs", color: "#475569" },
              { type: "text", text: stats.extraEffortCount + " ครั้ง", size: "sm", weight: "bold", color: "#0F172A" }
            ]},
            { type: "box", layout: "vertical", contents: [
              { type: "text", text: "Missing Check-in", size: "xs", color: "#475569" },
              { type: "text", text: stats.missingCheckinCount + " ครั้ง", size: "sm", weight: "bold", color: "#0F172A" }
            ]},
            { type: "box", layout: "vertical", contents: [
              { type: "text", text: "Missing Check-out", size: "xs", color: "#475569" },
              { type: "text", text: stats.missingCheckoutCount + " ครั้ง", size: "sm", weight: "bold", color: "#0F172A" }
            ]}
          ]}
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button", style: "secondary", height: "sm",
          action: { type: "uri", label: "ดูประวัติลงเวลาย้อนหลัง", uri: getLiffUrl_("index") }
        }]
      }
    }
  };
}

/**
 * ปุ่มที่ 6: การ์ด Attendance Correction (3 ตัวเลือกแจ้งลืมลงเวลาในแชท LINE)
 */
function buildCorrectionSmartCard() {
  return {
    type: "flex",
    altText: "Attendance Correction — แจ้งแก้ไขข้อมูลเวลาทำงาน",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "text", text: "Attendance Correction", weight: "bold", size: "md", color: "#0F172A" },
          {
            type: "box",
            layout: "vertical",
            spacing: "sm",
            contents: [
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "postback", label: "แจ้งลืมเช็กอิน", data: "action=corr_missing_in", displayText: "แจ้งลืมเช็กอิน" },
                contents: [{ type: "text", text: "☀️ แจ้งลืมเช็กอิน", size: "sm", color: "#0F172A" }]
              },
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "postback", label: "แจ้งลืมเช็กเอาต์", data: "action=corr_missing_out", displayText: "แจ้งลืมเช็กเอาต์" },
                contents: [{ type: "text", text: "🌙 แจ้งลืมเช็กเอาต์", size: "sm", color: "#0F172A" }]
              },
              {
                type: "box", layout: "horizontal", paddingAll: "14px", cornerRadius: "10px", borderWidth: "1px", borderColor: "#E2E8F0",
                action: { type: "postback", label: "ขอแก้ไขข้อมูลย้อนหลัง", data: "action=corr_retro", displayText: "ขอแก้ไขข้อมูลย้อนหลัง" },
                contents: [{ type: "text", text: "✏️ ขอแก้ไขข้อมูลย้อนหลัง", size: "sm", color: "#0F172A" }]
              }
            ]
          }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button", style: "secondary", height: "sm",
          action: { type: "uri", label: "เปิดหน้าเว็บแก้เวลา", uri: getLiffUrl_("correction") }
        }]
      }
    }
  };
}

// ============================================================================
// 🤖 ระบบจัดการ Webhook Events ในห้องแชท LINE OA ของพนักงานแต่ละคน
// ============================================================================

function makeCancelQuickReply_(extraItems) {
  const items = Array.isArray(extraItems) ? extraItems.slice() : [];
  items.push({ type: "action", action: { type: "message", label: "❌ ยกเลิก", text: "ยกเลิก" } });
  return { items: items };
}

/**
 * Pure-JS UTC+7 Thai date & time parser (works identically in Apps Script & Node unit tests).
 * Strips matched date tokens BEFORE running time regexes so 29.11.2026 / 29/11 is never misparsed as a time.
 */
function parseThaiDateAndTimes_(text, nowDate) {
  const raw = String(text || "").trim();
  const baseMs = (nowDate instanceof Date && !isNaN(nowDate.getTime())) ? nowDate.getTime() : Date.now();
  const bkkNow = new Date(baseMs + 7 * 3600 * 1000);
  const toIso = function (y, m, d) {
    return String(y) + "-" + ("0" + m).slice(-2) + "-" + ("0" + d).slice(-2);
  };
  const shiftDays = function (delta) {
    const dt = new Date(Date.UTC(bkkNow.getUTCFullYear(), bkkNow.getUTCMonth(), bkkNow.getUTCDate() + delta));
    return toIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  };

  let dateIso = shiftDays(0);
  let dateMatched = false;
  let working = raw;

  const thaiMonthsMap = {
    "ม.ค.": 1, "ม.ค": 1, "มกราคม": 1, "มกรา": 1,
    "ก.พ.": 2, "ก.พ": 2, "กุมภาพันธ์": 2, "กุมภา": 2,
    "มี.ค.": 3, "มี.ค": 3, "มีนาคม": 3, "มีนา": 3,
    "เม.ย.": 4, "เม.ย": 4, "เมษายน": 4, "เมษา": 4,
    "พ.ค.": 5, "พ.ค": 5, "พฤษภาคม": 5, "พฤษภา": 5,
    "มิ.ย.": 6, "มิ.ย": 6, "มิถุนายน": 6, "มิถุนา": 6,
    "ก.ค.": 7, "ก.ค": 7, "กรกฎาคม": 7, "กรกฎา": 7,
    "ส.ค.": 8, "ส.ค": 8, "สิงหาคม": 8, "สิงหา": 8,
    "ก.ย.": 9, "ก.ย": 9, "กันยายน": 9, "กันยา": 9,
    "ต.ค.": 10, "ต.ค": 10, "ตุลาคม": 10, "ตุลา": 10,
    "พ.ย.": 11, "พ.ย": 11, "พฤศจิกายน": 11, "พฤศจิกา": 11,
    "ธ.ค.": 12, "ธ.ค": 12, "ธันวาคม": 12, "ธันวา": 12
  };
  const normalizeYear = function (yrStr) {
    if (!yrStr) return bkkNow.getUTCFullYear();
    let y = parseInt(yrStr, 10);
    if (isNaN(y)) return bkkNow.getUTCFullYear();
    if (y > 2400) return y - 543;
    if (y < 100) return (y >= 60) ? (2500 + y - 543) : (2000 + y);
    return y;
  };

  // 1. Relative Thai dates
  const relRules = [
    { re: /มะรืน(?:นี้)?/, delta: 2 },
    { re: /พรุ่งนี้/, delta: 1 },
    { re: /เมื่อวาน(?:นี้)?/, delta: -1 },
    { re: /วันนี้/, delta: 0 }
  ];
  for (let i = 0; i < relRules.length; i++) {
    if (relRules[i].re.test(working)) {
      dateIso = shiftDays(relRules[i].delta);
      dateMatched = true;
      working = working.replace(relRules[i].re, " ");
      break;
    }
  }

  // 2. ISO YYYY-MM-DD
  if (!dateMatched) {
    const mIso = working.match(/\b(20\d{2}|25\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
    if (mIso) {
      dateIso = toIso(normalizeYear(mIso[1]), parseInt(mIso[2], 10), parseInt(mIso[3], 10));
      dateMatched = true;
      working = working.replace(mIso[0], " ");
    }
  }

  // 3. DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY (or DD/MM)
  if (!dateMatched) {
    const mDmy = working.match(/\b(0?[1-9]|[12]\d|3[01])([/.\-])(0?[1-9]|1[0-2])(?:\2(\d{2,4}))?\b/);
    if (mDmy) {
      const sep = mDmy[2];
      // Guard: skip bare "9.30" where sep is "." and there is no year AND second group looks like minutes > 12 (already filtered <=12 above)
      // Still handle explicit 4/2 digit year or slash/dash reliably
      if (mDmy[4] || sep === "/" || sep === "-") {
        dateIso = toIso(normalizeYear(mDmy[4]), parseInt(mDmy[3], 10), parseInt(mDmy[1], 10));
        dateMatched = true;
        working = working.replace(mDmy[0], " ");
      }
    }
  }

  // 4. Thai month names: e.g. "15 ม.ค. 69", "29 พฤศจิกายน 2569", "5 ก.พ."
  if (!dateMatched) {
    const monthKeys = Object.keys(thaiMonthsMap).sort(function (a, b) { return b.length - a.length; });
    const mEsc = monthKeys.map(function (k) { return k.replace(/\./g, "\\."); }).join("|");
    const mThai = working.match(new RegExp("(0?[1-9]|[12]\\d|3[01])\\s*(" + mEsc + ")(?:\\s*(\\d{2,4}))?"));
    if (mThai) {
      const day = parseInt(mThai[1], 10);
      const mon = thaiMonthsMap[mThai[2]] || 1;
      const yr = normalizeYear(mThai[3]);
      dateIso = toIso(yr, mon, day);
      dateMatched = true;
      working = working.replace(mThai[0], " ");
    }
  }

  // Extract times cleanly from `working` (with dates already stripped!)
  const found = [];
  const pushTime = function (idx, hh, mm) {
    const h = parseInt(hh, 10);
    const m = parseInt(mm, 10);
    if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return;
    found.push({ idx: idx, val: ("0" + h).slice(-2) + ":" + ("0" + m).slice(-2) });
  };

  let timeWorking = working;
  let match;

  // a) บ่าย X [โมง] [ครึ่ง]
  const reBai = /บ่าย\s*([1-6])(?:\s*โมง)?(\s*ครึ่ง)?/g;
  while ((match = reBai.exec(timeWorking)) !== null) {
    pushTime(match.index, parseInt(match[1], 10) + 12, match[2] ? 30 : 0);
  }
  timeWorking = timeWorking.replace(/บ่าย\s*[1-6](?:\s*โมง)?(?:\s*ครึ่ง)?/g, function (s) { return s.replace(/./g, " "); });

  // b) X ทุ่ม [ครึ่ง]
  const reThum = /([1-5])\s*ทุ่ม(\s*ครึ่ง)?/g;
  while ((match = reThum.exec(timeWorking)) !== null) {
    pushTime(match.index, parseInt(match[1], 10) + 18, match[2] ? 30 : 0);
  }
  timeWorking = timeWorking.replace(/[1-5]\s*ทุ่ม(?:\s*ครึ่ง)?/g, function (s) { return s.replace(/./g, " "); });

  // c) X โมง [เย็น] [ครึ่ง]
  const reMong = /([01]?\d)\s*โมง(\s*เย็น)?(\s*ครึ่ง)?/g;
  while ((match = reMong.exec(timeWorking)) !== null) {
    let h = parseInt(match[1], 10);
    if (match[2] && h >= 1 && h <= 6) h += 12;
    pushTime(match.index, h, match[3] ? 30 : 0);
  }
  timeWorking = timeWorking.replace(/[01]?\d\s*โมง(?:\s*เย็น)?(?:\s*ครึ่ง)?/g, function (s) { return s.replace(/./g, " "); });

  // d) HH:mm or HH.mm
  const reHm = /(?:^|\s|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?=$|\s|[^\d])/g;
  while ((match = reHm.exec(timeWorking)) !== null) {
    pushTime(match.index, match[1], match[2]);
  }
  timeWorking = timeWorking.replace(/([01]?\d|2[0-3])[:.]([0-5]\d)/g, function (s) { return s.replace(/./g, " "); });

  // e) HH น.
  const reNor = /([01]?\d|2[0-3])\s*น\./g;
  while ((match = reNor.exec(timeWorking)) !== null) {
    pushTime(match.index, match[1], 0);
  }

  found.sort(function (a, b) { return a.idx - b.idx; });
  const times = [];
  for (let i = 0; i < found.length; i++) {
    if (times.indexOf(found[i].val) === -1) times.push(found[i].val);
  }
  const timeIn = times[0] || "";
  const timeOut = times.length >= 2 ? times[1] : "";
  const targetTime = (timeIn && timeOut) ? (timeIn + " - " + timeOut) : timeIn;

  return {
    dateIso: dateIso,
    dateMatched: dateMatched,
    times: times,
    timeIn: timeIn,
    timeOut: timeOut,
    targetTime: targetTime,
    cleanReason: working.replace(/\s+/g, " ").trim() || raw
  };
}

function parsePostbackData(dataStr) {
  const raw = String(dataStr || "").trim();
  const result = { _raw: raw };
  if (raw.indexOf("=") === -1) {
    result.action = raw;
    return result;
  }
  const safeDecode = function (s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  };
  raw.split("&").forEach(function (pair) {
    const idx = pair.indexOf("=");
    if (idx !== -1) {
      const k = safeDecode(pair.substring(0, idx)).trim();
      const v = safeDecode(pair.substring(idx + 1)).trim();
      result[k] = v;
    }
  });
  return result;
}

function buildWelcomeFollowFlexCard_() {
  return {
    type: "flex",
    altText: "ยินดีต้อนรับสู่ MESATI Smart HR",
    contents: {
      type: "bubble",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#222222",
        paddingAll: "18px",
        contents: [
          { type: "text", text: "MESATI SMART HR", color: "#F4B400", weight: "bold", size: "xs" },
          { type: "text", text: "ยินดีต้อนรับครับ 👋", color: "#FFFFFF", weight: "bold", size: "lg", margin: "xs" }
        ]
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "18px",
        spacing: "sm",
        contents: [
          { type: "text", text: "ระบบลงเวลาทำงาน ขอลางาน WFH แจ้งแก้ไขเวลา และดูสลิปเงินเดือน (e-Slip) ผ่าน LINE OA", size: "xs", color: "#52525B", wrap: true },
          { type: "text", text: "กดปุ่มด้านล่างเพื่อผูกบัญชีพนักงานด้วยรหัสพนักงานและ PIN ครั้งแรกครั้งเดียวครับ", size: "xs", color: "#52525B", wrap: true }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button",
          style: "primary",
          color: "#F4B400",
          action: { type: "uri", label: "ลงทะเบียน / เปิดระบบพนักงาน", uri: getLiffUrl_("") }
        }]
      }
    }
  };
}

function checkWebhookActiveEmployee_(userId, replyToken) {
  const emp = findEmployeeByUserId(userId);
  if (!emp) {
    sendLineReplyWithPushFallback_(replyToken, userId, [buildUnregisteredGuardCard_()]);
    return null;
  }
  if (!isActiveEmployee_(emp)) {
    sendLineReplyWithPushFallback_(replyToken, userId, [{
      type: "text",
      text: "⛔ บัญชีพนักงานของคุณถูกระงับหรือพ้นสภาพแล้ว หากมีข้อสงสัยกรุณาติดต่อฝ่ายบุคคลครับ"
    }]);
    return null;
  }
  return emp;
}

function handleLineWebhookEvents(events) {
  if (!Array.isArray(events)) return { status: "ok" };

  events.forEach(function (ev) {
    try {
      const replyToken = ev.replyToken;
      const userId = (ev.source && ev.source.userId) || "";
      if (!userId) return;

      // 0. Welcome card when user adds friend / follows LINE OA
      if (ev.type === "follow") {
        if (replyToken) sendLineReplyWithPushFallback_(replyToken, userId, [buildWelcomeFollowFlexCard_()]);
        return;
      }

      if (!replyToken) return;

      // 1. Postback from Rich Menu / Flex Cards
      if (ev.type === "postback" && ev.postback && ev.postback.data) {
        const pb = parsePostbackData(ev.postback.data);
        const rawAct = String(pb.action || pb.menu || pb.menuKey || pb.type || pb._raw || "").trim();
        const act = rawAct.toLowerCase();
        const actNorm = act.replace(/[\s_-]+/g, "");

        // Rich Menu primary cards
        if (actNorm === "wfh" || actNorm === "wfhmenu" || act === "ทำงานนอกสถานที่") {
          setUserChatState(userId, null);
          sendLineReplyWithPushFallback_(replyToken, userId, [buildWfhSmartCard()]);
          return;
        }
        if (actNorm === "leaverequest" || act.indexOf("leave_request") !== -1 || act.indexOf("leave-request") !== -1 || act.indexOf("แจ้งลา") !== -1) {
          setUserChatState(userId, null);
          sendLineReplyWithPushFallback_(replyToken, userId, [buildLeaveRequestSmartCard()]);
          return;
        }
        if (actNorm === "leavebalance" || act.indexOf("leave_balance") !== -1 || act.indexOf("leave-balance") !== -1 || act.indexOf("วันลาคงเหลือ") !== -1) {
          setUserChatState(userId, null);
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          sendLineReplyWithPushFallback_(replyToken, userId, [buildLeaveBalanceSmartCard(userId)]);
          return;
        }
        if (actNorm === "myattendance" || act.indexOf("my_attendance") !== -1 || act.indexOf("my-attendance") !== -1 || act.indexOf("สถิติ") !== -1) {
          setUserChatState(userId, null);
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          sendLineReplyWithPushFallback_(replyToken, userId, [buildMyAttendanceSmartCard(userId)]);
          return;
        }
        if (actNorm === "correction" || actNorm === "correctionmenu" || actNorm === "attendancecorrection" || act.indexOf("แก้ไข") !== -1) {
          setUserChatState(userId, null);
          sendLineReplyWithPushFallback_(replyToken, userId, [buildCorrectionSmartCard()]);
          return;
        }

        // WFH sub-actions (require active employee)
        if (act === "wfh_checkin_start") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          setUserChatState(userId, { mode: "AWAIT_WFH_LOCATION" });
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "📍 กรุณากดปุ่มด้านล่างเพื่อแชร์ตำแหน่งที่ตั้ง (Location) สำหรับลงเวลา WFH Check-in ครับ\n(กด 'ยกเลิก' หากต้องการออกจากขั้นตอนนี้)",
            quickReply: makeCancelQuickReply_([{ type: "action", action: { type: "location", label: "📍 ส่ง Location ที่ทำงาน" } }])
          }]);
          return;
        }
        if (act === "wfh_checkout_now") {
          setUserChatState(userId, null);
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          const res = handleCheckin({
            userId: userId, type: "ออกงาน", workType: "WFH", branch: "WFH",
            skipGpsRequired: true, fromWebhook: true, _internalTrusted: true
          });
          if (res.status === "success" && res.flexMessage) {
            sendLineReplyWithPushFallback_(replyToken, userId, [res.flexMessage]);
          } else {
            sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: res.status === "success" ? res.smartMessage : ("❌ " + res.message) }]);
          }
          return;
        }
        if (act === "wfh_request_start") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          setUserChatState(userId, { mode: "AWAIT_WFH_REASON" });
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "🏠 ขออนุญาต WFH\nกรุณาพิมพ์ วันที่ และ เหตุผลที่ขอ WFH ส่งเข้ามาในแชทนี้ได้เลยครับ\n(เช่น: พรุ่งนี้ ขอ WFH เนื่องจากตัดต่อวิดีโอที่บ้าน)",
            quickReply: makeCancelQuickReply_()
          }]);
          return;
        }

        // Correction sub-actions (require active employee)
        if (act === "corr_missing_in" || act === "corr_missing_out" || act === "corr_retro") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          const reqType = act === "corr_missing_in" ? "แจ้งลืมเช็กอิน" : (act === "corr_missing_out" ? "แจ้งลืมเช็กเอาต์" : "ขอแก้ไขข้อมูลย้อนหลัง");
          const promptEx = act === "corr_missing_in"
            ? "☀️ แจ้งลืมเช็กอิน\nกรุณาพิมพ์ เวลาเข้างานจริง และ เหตุผล\n(เช่น: วันนี้ 09:50 รีบเข้าห้องประชุมตอนเช้า)"
            : act === "corr_missing_out"
              ? "🌙 แจ้งลืมเช็กเอาต์\nกรุณาพิมพ์ เวลาเลิกงานจริง และ เหตุผล\n(เช่น: วันนี้ 18:30 ออกกองถ่ายแบตมือถือหมด)"
              : "✏️ ขอแก้ไขข้อมูลย้อนหลัง\nกรุณาพิมพ์ วันที่ เวลาจริง และ รายละเอียด\n(เช่น: 29/11/2569 เข้า 10:00 ออก 18:00 ลืมสแกน QR)";
          setUserChatState(userId, { mode: "AWAIT_CORR_TEXT", reqType: reqType });
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: promptEx,
            quickReply: makeCancelQuickReply_()
          }]);
          return;
        }

        if (act === "still_working") {
          setUserChatState(userId, null);
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "💪 รับทราบครับ! ขอบคุณสำหรับความทุ่มเทในการทำงานนะครับ เมื่อเลิกงานแล้วอย่าลืมกดเช็กเอาต์นะครับ"
          }]);
          return;
        }

        // Admin Approval Actions
        const isUnifiedApproval = (act === "approve" || act === "reject") && pb.reqId;
        if (
          isUnifiedApproval ||
          act === "admin_approve_leave" ||
          act === "admin_reject_leave" ||
          act === "admin_cancel_leave" ||
          act === "admin_deny_cancel_leave" ||
          act === "admin_approve_corr" ||
          act === "admin_reject_corr"
        ) {
          if (!isLineUserAdmin(userId)) {
            sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: "⛔ เฉพาะผู้ดูแลระบบ (Admin / HR) เท่านั้นที่สามารถกดอนุมัติคำขอได้ครับ" }]);
            return;
          }
        }

        const adminEmp = findEmployeeByUserId(userId);
        const approvedBy = adminEmp ? (adminEmp.name + " (" + adminEmp.empId + ")") : userId;

        const replyAdminResult = function (r, fallbackMsg) {
          if (r && r.replySent) return;
          if (r && r.alreadyProcessed) {
            const msgs = [{ type: "text", text: "⚠️ ดำเนินการไปแล้ว (" + r.message + ")" }];
            if (r.summaryFlexCard) msgs.push(r.summaryFlexCard);
            sendLineReplyWithPushFallback_(replyToken, userId, msgs);
          } else if (r && r.summaryFlexCard) {
            sendLineReplyWithPushFallback_(replyToken, userId, [r.summaryFlexCard]);
          } else {
            sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: (r && r.message) || fallbackMsg }]);
          }
        };

        if (isUnifiedApproval) {
          const reqId = String(pb.reqId).trim();
          const targetStatus = act === "approve" ? "Approved" : "Rejected";
          if (reqId.indexOf("LV") === 0 || reqId.indexOf("LEV") === 0) {
            replyAdminResult(handleUpdateLeaveStatus({ leaveId: reqId, status: targetStatus, approvedBy: approvedBy, replyToken: replyToken }), "ดำเนินการใบลาเรียบร้อยแล้ว");
          } else if (reqId.indexOf("CR") === 0 || reqId.indexOf("COR") === 0) {
            replyAdminResult(handleUpdateCorrectionStatus({ reqId: reqId, status: targetStatus, approvedBy: approvedBy, replyToken: replyToken }), "ดำเนินการคำร้องเรียบร้อยแล้ว");
          } else {
            // REQ-* unified request sheet routing + requester push notification
            let requesterUid = "";
            let reqTypeTxt = "";
            let alreadyDone = "";
            withScriptLock_(function () {
              const rs = getOrCreateSheet("Requests", ["ReqID", "UserID", "EmpID", "EmpName", "Type", "Detail", "Status", "Approved_By"]);
              const rRows = rs.getDataRange().getValues();
              for (let ri = 1; ri < rRows.length; ri++) {
                if (String(rRows[ri][0] || "").trim() === reqId) {
                  const curSt = String(rRows[ri][6] || "Pending").trim();
                  if (curSt !== "Pending" && curSt !== "รออนุมัติ") {
                    alreadyDone = curSt;
                    return;
                  }
                  requesterUid = String(rRows[ri][1] || "").trim();
                  reqTypeTxt = String(rRows[ri][4] || "คำขอทั่วไป").trim();
                  rs.getRange(ri + 1, 7, 1, 2).setValues([[targetStatus, approvedBy]]);
                  return;
                }
              }
            });
            if (alreadyDone) {
              sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: "⚠️ คำขอ #" + reqId + " ถูกดำเนินการไปแล้ว (" + alreadyDone + ")" }]);
            } else {
              const stTh = targetStatus === "Approved" ? "อนุมัติแล้ว ✅" : "ไม่อนุมัติ ❌";
              sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: "ดำเนินการคำขอ #" + reqId + " → " + stTh }]);
              if (requesterUid) {
                sendLinePushMessage(requesterUid, [{
                  type: "text",
                  text: "📢 แจ้งผลคำขอ #" + reqId + " (" + reqTypeTxt + ")\nสถานะ: " + stTh + "\nผู้พิจารณา: " + approvedBy
                }]);
              }
            }
          }
          return;
        }

        if (act === "admin_approve_leave" && pb.leaveId) {
          replyAdminResult(handleUpdateLeaveStatus({ leaveId: pb.leaveId, status: "Approved", approvedBy: approvedBy, replyToken: replyToken }), "อนุมัติใบลาเรียบร้อยแล้ว");
          return;
        }
        if (act === "admin_reject_leave" && pb.leaveId) {
          replyAdminResult(handleUpdateLeaveStatus({ leaveId: pb.leaveId, status: "Rejected", approvedBy: approvedBy, replyToken: replyToken }), "ไม่อนุมัติใบลาเรียบร้อยแล้ว");
          return;
        }
        if (act === "admin_cancel_leave" && pb.leaveId) {
          replyAdminResult(handleUpdateLeaveStatus({ leaveId: pb.leaveId, status: "Cancelled", approvedBy: approvedBy, replyToken: replyToken }), "ยกเลิกใบลาเรียบร้อยแล้ว");
          return;
        }
        if (act === "admin_deny_cancel_leave" && pb.leaveId) {
          replyAdminResult(handleUpdateLeaveStatus({ leaveId: pb.leaveId, status: "Approved", approvedBy: approvedBy, replyToken: replyToken }), "ปฏิเสธคำขอยกเลิกใบลาเรียบร้อยแล้ว (คงสถานะอนุมัติเดิม)");
          return;
        }
        if (act === "admin_approve_corr" && pb.reqId) {
          replyAdminResult(handleUpdateCorrectionStatus({ reqId: pb.reqId, status: "Approved", approvedBy: approvedBy, replyToken: replyToken }), "อนุมัติคำร้องเรียบร้อยแล้ว");
          return;
        }
        if (act === "admin_reject_corr" && pb.reqId) {
          replyAdminResult(handleUpdateCorrectionStatus({ reqId: pb.reqId, status: "Rejected", approvedBy: approvedBy, replyToken: replyToken }), "ไม่อนุมัติคำร้องเรียบร้อยแล้ว");
          return;
        }
      }

      // 2. Location message (strictly require active AWAIT_WFH_LOCATION state)
      if (ev.type === "message" && ev.message && ev.message.type === "location") {
        const locState = getUserChatState(userId);
        if (!locState || locState.mode !== "AWAIT_WFH_LOCATION") {
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "📍 หากต้องการลงเวลา WFH Check-in กรุณากดเมนู WFH → 'WFH Check-in + Location' ก่อนแชร์ตำแหน่งนะครับ"
          }]);
          return;
        }
        setUserChatState(userId, null);
        if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
        const lat = ev.message.latitude;
        const lng = ev.message.longitude;
        const locTitle = [ev.message.title, ev.message.address].filter(Boolean).join(" — ");
        const res = handleCheckin({
          userId: userId, type: "เข้างาน", workType: "WFH", branch: "WFH",
          lat: lat, lng: lng, locationNote: locTitle,
          fromWebhook: true, _internalTrusted: true
        });
        if (res.status === "success" && res.flexMessage) {
          sendLineReplyWithPushFallback_(replyToken, userId, [res.flexMessage]);
        } else {
          sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: res.status === "success" ? res.smartMessage : ("❌ " + res.message) }]);
        }
        return;
      }

      // 3. Text message
      if (ev.type === "message" && ev.message && ev.message.type === "text") {
        const text = String(ev.message.text || "").trim();
        const lower = text.toLowerCase();
        const norm = lower.replace(/[\s_-]+/g, "");

        // Explicit cancel command ALWAYS clears active chat state
        if (lower === "ยกเลิก" || lower === "cancel" || lower === "ออก") {
          const curSt = getUserChatState(userId);
          setUserChatState(userId, null);
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: curSt ? "✅ ยกเลิกรายการที่กำลังทำอยู่เรียบร้อยแล้วครับ" : "ไม่มีรายการที่กำลังดำเนินการอยู่ครับ"
          }]);
          return;
        }

        // Check active chat state BEFORE menu keywords so typed reasons containing "WFH"/"ขอลา" never hijack!
        const activeState = getUserChatState(userId);
        if (activeState && activeState.mode === "AWAIT_WFH_REASON") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) { setUserChatState(userId, null); return; }
          const parsed = parseThaiDateAndTimes_(text, new Date());
          setUserChatState(userId, null);
          const r = handleSubmitCorrection({
            userId: userId,
            reqType: "ขออนุญาต WFH",
            targetDate: parsed.dateIso,
            targetTime: parsed.targetTime || "10:00 - 18:00",
            workType: "WFH",
            reason: text
          });
          if (r.status === "success" && r.employeeFlexMessage) {
            sendLineReplyWithPushFallback_(replyToken, userId, [r.employeeFlexMessage]);
          } else {
            sendLineReplyWithPushFallback_(replyToken, userId, [{
              type: "text",
              text: r.status === "success"
                ? ("✅ ส่งคำร้องขออนุญาต WFH (#" + r.reqId + ") วันที่ " + parsed.dateIso + " เรียบร้อยแล้วครับ")
                : ("❌ " + r.message)
            }]);
          }
          return;
        }

        if (activeState && activeState.mode === "AWAIT_CORR_TEXT") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) { setUserChatState(userId, null); return; }
          const parsed = parseThaiDateAndTimes_(text, new Date());
          if (!parsed.targetTime) {
            // Keep state active and re-prompt instead of silently saving "10:00"!
            sendLineReplyWithPushFallback_(replyToken, userId, [{
              type: "text",
              text: "⏰ ไม่พบเวลาในข้อความครับ กรุณาพิมพ์เวลาจริงอีกครั้งพร้อมเหตุผล\nตัวอย่าง: วันนี้ 09:45 ลืมสแกนตอนเช้า\nหรือ: 29/11/2569 เข้า 10:00 ออก 18:00 ลืมสแกน QR",
              quickReply: makeCancelQuickReply_()
            }]);
            return;
          }
          setUserChatState(userId, null);
          const r = handleSubmitCorrection({
            userId: userId,
            reqType: activeState.reqType,
            targetDate: parsed.dateIso,
            targetTime: parsed.targetTime,
            workType: "Office",
            reason: text
          });
          if (r.status === "success" && r.employeeFlexMessage) {
            sendLineReplyWithPushFallback_(replyToken, userId, [r.employeeFlexMessage]);
          } else {
            sendLineReplyWithPushFallback_(replyToken, userId, [{
              type: "text",
              text: r.status === "success"
                ? ("✅ บันทึกคำร้อง '" + activeState.reqType + "' (#" + r.reqId + ") วันที่ " + parsed.dateIso + " เวลา " + parsed.targetTime + " น. เรียบร้อยแล้วครับ")
                : ("❌ " + r.message)
            }]);
          }
          return;
        }

        // Admin pending queue command
        if (lower === "รายการรออนุมัติ" || lower === "รออนุมัติ" || lower === "อนุมัติคำขอ" || lower === "pending" || lower === "admin pending") {
          if (!isLineUserAdmin(userId)) {
            sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: "⛔ คำสั่งนี้สำหรับผู้ดูแลระบบ (Admin / HR) เท่านั้นครับ" }]);
            return;
          }
          const pendingCards = buildAdminPendingApprovalCards();
          if (pendingCards.length === 0) {
            sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: "✅ ไม่มีคำขอที่รออนุมัติค้างอยู่ในขณะนี้ครับ" }]);
          } else if (pendingCards.length <= 5) {
            sendLineReplyWithPushFallback_(replyToken, userId, pendingCards);
          } else {
            const remain = pendingCards.length - 4;
            const outMsgs = pendingCards.slice(0, 4);
            outMsgs.push({
              type: "text",
              text: "📋 และยังมีคำขอรออนุมัติอีก " + remain + " รายการ\nดูทั้งหมดและกดอนุมัติได้ที่หน้า Admin Dashboard:\n" + getLiffUrl_("admin")
            });
            sendLineReplyWithPushFallback_(replyToken, userId, outMsgs);
          }
          return;
        }

        // Rich Menu primary text keywords
        if (lower === "wfh" || lower === "ทำงานนอกสถานที่" || lower === "ลงเวลา wfh") {
          sendLineReplyWithPushFallback_(replyToken, userId, [buildWfhSmartCard()]);
          return;
        }
        if (norm === "leaverequest" || lower.indexOf("leave request") !== -1 || lower === "แจ้งลา" || lower === "ยื่นใบลา" || lower === "ขอลา" || lower === "ลางาน" || lower === "วันนี้ฉันลา") {
          sendLineReplyWithPushFallback_(replyToken, userId, [buildLeaveRequestSmartCard()]);
          return;
        }
        if (norm === "leavebalance" || lower.indexOf("leave balance") !== -1 || lower.indexOf("วันลาคงเหลือ") !== -1 || lower.indexOf("ตรวจสอบวันลา") !== -1 || lower.indexOf("เช็กวันลา") !== -1 || lower.indexOf("เช็ควันลา") !== -1) {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          sendLineReplyWithPushFallback_(replyToken, userId, [buildLeaveBalanceSmartCard(userId)]);
          return;
        }
        if (norm === "myattendance" || lower.indexOf("my attendance") !== -1 || lower.indexOf("สถิติการทำงาน") !== -1 || lower.indexOf("สถิติรายเดือน") !== -1 || lower.indexOf("ตรวจสอบสถิติ") !== -1) {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          sendLineReplyWithPushFallback_(replyToken, userId, [buildMyAttendanceSmartCard(userId)]);
          return;
        }
        if (norm === "correction" || norm === "attendancecorrection" || lower.indexOf("แจ้งแก้ไขข้อมูล") !== -1 || lower.indexOf("แจ้งเตือนลืมลงเวลา") !== -1) {
          sendLineReplyWithPushFallback_(replyToken, userId, [buildCorrectionSmartCard()]);
          return;
        }

        // Sub-menu text shortcuts
        if (text === "WFH Check-in + Location") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          setUserChatState(userId, { mode: "AWAIT_WFH_LOCATION" });
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "📍 กรุณากดปุ่มด้านล่างเพื่อแชร์ตำแหน่งที่ตั้ง (Location) สำหรับลงเวลา WFH Check-in ครับ",
            quickReply: makeCancelQuickReply_([{ type: "action", action: { type: "location", label: "📍 ส่ง Location ที่ทำงาน" } }])
          }]);
          return;
        }
        if (text === "WFH Check-out" || text === "เช็กเอาต์ตอนนี้") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          const res = handleCheckin({ userId: userId, type: "ออกงาน", workType: "WFH", branch: "WFH", skipGpsRequired: true, fromWebhook: true, _internalTrusted: true });
          sendLineReplyWithPushFallback_(replyToken, userId, res.status === "success" && res.flexMessage ? [res.flexMessage] : [{ type: "text", text: res.status === "success" ? res.smartMessage : ("❌ " + res.message) }]);
          return;
        }
        if (text === "ขออนุญาต WFH") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          setUserChatState(userId, { mode: "AWAIT_WFH_REASON" });
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "🏠 ขออนุญาต WFH\nกรุณาพิมพ์ วันที่ และ เหตุผลที่ขอ WFH ส่งเข้ามาในแชทนี้ได้เลยครับ",
            quickReply: makeCancelQuickReply_()
          }]);
          return;
        }
        if (text === "ยังทำงานอยู่") {
          sendLineReplyWithPushFallback_(replyToken, userId, [{ type: "text", text: "💪 รับทราบครับ! ขอบคุณสำหรับความทุ่มเทในการทำงานนะครับ เมื่อเลิกงานแล้วอย่าลืมกดเช็กเอาต์นะครับ" }]);
          return;
        }
        if (text === "แจ้งลืมเช็กอิน" || text === "ลืมเช็กอิน" || text === "แจ้งลืมเช็กเอาต์" || text === "ลืมเช็กเอาต์" || text === "ขอแก้ไขข้อมูลย้อนหลัง" || text === "ขอแก้ไขข้อมูล") {
          if (!checkWebhookActiveEmployee_(userId, replyToken)) return;
          const mappedReqType =
            (text === "ลืมเช็กอิน" || text === "แจ้งลืมเช็กอิน") ? "แจ้งลืมเช็กอิน" :
            (text === "ลืมเช็กเอาต์" || text === "แจ้งลืมเช็กเอาต์") ? "แจ้งลืมเช็กเอาต์" :
            "ขอแก้ไขข้อมูลย้อนหลัง";
          setUserChatState(userId, { mode: "AWAIT_CORR_TEXT", reqType: mappedReqType });
          sendLineReplyWithPushFallback_(replyToken, userId, [{
            type: "text",
            text: "🛠️ " + mappedReqType + "\nกรุณาพิมพ์ เวลาจริง และ เหตุผล ส่งมาในแชทนี้ได้เลยครับ\n(เช่น: วันนี้ 09:50 รีบเข้าห้องประชุม)",
            quickReply: makeCancelQuickReply_()
          }]);
          return;
        }
      }
    } catch (err) {
      logSystemError_("webhook.event", err);
    }
  });

  return { status: "ok" };
}

/**
 * สร้างและผูก LINE Rich Menu 6 ปุ่มเข้ากับ LINE OA โดยอัตโนมัติผ่าน LINE Messaging API
 * - ปุ่ม 1: URI เปิดหน้าเว็บ Check-in / Check-out (LIFF: https://liff.line.me/2013099942-yViZrXCF) สำหรับกดเข้า-ออกงานโดยไม่ต้องสแกน QR
 * - ปุ่ม 2: Postback WFH (แสดง Smart Message 3 ตัวเลือกในแชท)
 * - ปุ่ม 3: Postback Leave Request (แสดง Smart Message เลือกประเภทลา 3 ตัวเลือกในแชท -> กดแล้วเปิดเว็บใบลา)
 * - ปุ่ม 4: Postback Leave Balance (แสดง Smart Message วันลาคงเหลือในแชท)
 * - ปุ่ม 5: Postback My Attendance (แสดง Smart Message สถิติรายเดือนในแชท)
 * - ปุ่ม 6: Postback Correction (แสดง Smart Message แจ้งลืมลงเวลา 3 ตัวเลือกในแชท)
 */
function handleCreateLineRichMenu() {
  const token = getLineAccessToken();
  if (!token) {
    return { status: "error", message: "กรุณาบันทึก LINE OA Channel Access Token ก่อนสร้าง Rich Menu" };
  }

  const richMenuPayload = {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: "MESATI Smart HR Menu",
    chatBarText: "Employee Menu",
    areas: [
      {
        // ปุ่มที่ 1: CHECK-IN / OUT -> เปิดหน้าเว็บ LIFF สำหรับกด Check-in / Check-out (หากต้องการสแกน QR ให้ใช้กล้อง LINE โดยตรง)
        bounds: { x: 0, y: 0, width: 833, height: 843 },
        action: { type: "uri", label: "CHECK-IN / OUT", uri: getLiffUrl_("") }
      },
      {
        // ปุ่มที่ 2: WFH -> ขึ้น Smart Message 3 ตัวเลือกในแชท
        bounds: { x: 833, y: 0, width: 834, height: 843 },
        action: { type: "postback", label: "WFH", data: "action=wfh", displayText: "WFH" }
      },
      {
        // ปุ่มที่ 3: LEAVE REQUEST -> ขึ้น Smart Message เลือกประเภทการลาในแชท
        bounds: { x: 1667, y: 0, width: 833, height: 843 },
        action: { type: "postback", label: "LEAVE REQUEST", data: "action=leave_request", displayText: "Leave Request" }
      },
      {
        // ปุ่มที่ 4: LEAVE BALANCE -> ขึ้น Smart Message วันลาคงเหลือในแชท
        bounds: { x: 0, y: 843, width: 833, height: 843 },
        action: { type: "postback", label: "LEAVE BALANCE", data: "action=leave_balance", displayText: "Leave Balance" }
      },
      {
        // ปุ่มที่ 5: MY ATTENDANCE -> ขึ้น Smart Message สถิติรายเดือนในแชท
        bounds: { x: 833, y: 843, width: 834, height: 843 },
        action: { type: "postback", label: "MY ATTENDANCE", data: "action=my_attendance", displayText: "My Attendance" }
      },
      {
        // ปุ่มที่ 6: CORRECTION -> ขึ้น Smart Message แจ้งลืมลงเวลา 3 ตัวเลือกในแชท
        bounds: { x: 1667, y: 843, width: 833, height: 843 },
        action: { type: "postback", label: "CORRECTION", data: "action=correction", displayText: "Correction" }
      }
    ]
  };

  try {
    const createRes = UrlFetchApp.fetch("https://api.line.me/v2/bot/richmenu", {
      method: "post",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      payload: JSON.stringify(richMenuPayload),
      muteHttpExceptions: true
    });

    const data = JSON.parse(createRes.getContentText() || "{}");
    if (!data.richMenuId) {
      return { status: "error", message: "สร้างโครงสร้าง Rich Menu ไม่สำเร็จ: " + createRes.getContentText() };
    }

    PropertiesService.getScriptProperties().setProperty("LAST_RICH_MENU_ID", data.richMenuId);
    return {
      status: "success",
      richMenuId: data.richMenuId,
      message: "สร้างโครงสร้าง LINE Rich Menu 6 ปุ่มสำเร็จ (RichMenuID: " + data.richMenuId + ")"
    };
  } catch (err) {
    return { status: "error", message: err.message };
  }
}

function handleSaveLineToken(body, auth) {
  const lineToken = String(body.lineToken || "").trim();
  const appBaseUrl = String(body.appBaseUrl || APP_BASE_URL_DEFAULT).trim();

  if (!lineToken) {
    return { status: "error", message: "กรุณาระบุ LINE Channel Access Token" };
  }

  PropertiesService.getScriptProperties().setProperty("LINE_CHANNEL_ACCESS_TOKEN", lineToken);
  PropertiesService.getScriptProperties().setProperty("APP_BASE_URL", appBaseUrl);
  invalidateCache(["CACHE_ADMIN_DATA"]);
  appendAuditLog_(auth, "UPDATE_LINE_TOKEN", "LINE_CHANNEL_ACCESS_TOKEN", "", { appBaseUrl: appBaseUrl, tokenUpdated: true }, "");

  try {
    setupDailyTriggers();
  } catch (e) {
    logSystemError_("handleSaveLineToken.setupDailyTriggers", e);
  }

  const adminIds = getAdminLineUserIds();
  let sentCount = 0;
  adminIds.forEach(function(uid) {
    const ok = sendLinePushMessage(uid, [{
      type: "text",
      text: "✅ เชื่อมต่อระบบแจ้งเตือน MESATI — Smart HR System สำเร็จ!\nระบบพร้อมตอบกลับ Rich Menu ทั้ง 6 ปุ่ม และตั้งเวลาแจ้งเตือนลืมลงเวลาอัตโนมัติ (13.01 น. และ 21.00 น.) เรียบร้อยแล้วครับ"
    }]);
    if (ok) sentCount++;
  });

  return {
    status: "success",
    message: "บันทึก LINE OA Token และเปิดระบบแจ้งเตือนอัตโนมัติ 13:01 / 21:00 น. เรียบร้อยแล้ว" + (sentCount > 0 ? " (ส่งข้อความทดสอบหา Admin " + sentCount + " ท่านแล้ว)" : "")
  };
}

/**
 * ตรวจสอบว่าพนักงานได้รับอนุมัติลาในวันนี้หรือไม่ (Section 6.6: Notification Exceptions)
 */
function isEmployeeOnApprovedLeaveToday(empId, todayIsoStr) {
  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const rows = leaveSheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim() !== empId) continue;
    const status = String(rows[i][6]).trim();
    if (status === "Approved" || status === "อนุมัติ") {
      const s = formatSheetDateISO(rows[i][4]);
      const e = formatSheetDateISO(rows[i][5]);
      if (todayIsoStr >= s && todayIsoStr <= e) {
        return true;
      }
    }
  }
  return false;
}

/**
 * การ์ดแจ้งเตือนลืมเช็กอินอัตโนมัติ เวลา 13:01 น. (สไตล์ Attendance Correction ตรงตามรูปตัวอย่างที่ 1)
 * - 🕒
 * - ลืมเช็กอินหรือเปล่า?
 * - วันนี้เรายังไม่พบข้อมูลการเข้างานของคุณ
 * - ปุ่ม 1: ลืมเช็กอิน (สีเขียว #15803D) -> แจ้งลืมเช็กอินในแชททันที
 * - ปุ่ม 2: วันนี้ฉันลา -> แสดงการ์ดเลือกประเภทการลา (Leave Request)
 * - ปุ่ม 3: ขอแก้ไขข้อมูล -> ขอแก้ไขข้อมูลย้อนหลังในแชททันที
 */
function buildMissingCheckinSmartCard() {
  return {
    type: "flex",
    altText: "ลืมเช็กอินหรือเปล่า? — วันนี้เรายังไม่พบข้อมูลการเข้างานของคุณ",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "text", text: "🕒", size: "lg" },
          {
            type: "box",
            layout: "vertical",
            spacing: "xs",
            contents: [
              { type: "text", text: "ลืมเช็กอินหรือเปล่า?", weight: "bold", size: "md", color: "#0F172A" },
              { type: "text", text: "วันนี้เรายังไม่พบข้อมูลการเข้างานของคุณ", size: "xs", color: "#0F172A", wrap: true }
            ]
          },
          {
            type: "box",
            layout: "vertical",
            spacing: "sm",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                paddingAll: "14px",
                cornerRadius: "10px",
                borderWidth: "1px",
                borderColor: "#E2E8F0",
                action: { type: "postback", label: "ลืมเช็กอิน", data: "action=corr_missing_in", displayText: "ลืมเช็กอิน" },
                contents: [
                  { type: "text", text: "ลืมเช็กอิน", size: "sm", color: "#15803D", align: "center", weight: "bold" }
                ]
              },
              {
                type: "box",
                layout: "horizontal",
                paddingAll: "14px",
                cornerRadius: "10px",
                borderWidth: "1px",
                borderColor: "#E2E8F0",
                action: { type: "postback", label: "วันนี้ฉันลา", data: "action=leave_request", displayText: "วันนี้ฉันลา" },
                contents: [
                  { type: "text", text: "วันนี้ฉันลา", size: "sm", color: "#0F172A", align: "center" }
                ]
              },
              {
                type: "box",
                layout: "horizontal",
                paddingAll: "14px",
                cornerRadius: "10px",
                borderWidth: "1px",
                borderColor: "#E2E8F0",
                action: { type: "postback", label: "ขอแก้ไขข้อมูล", data: "action=corr_retro", displayText: "ขอแก้ไขข้อมูล" },
                contents: [
                  { type: "text", text: "ขอแก้ไขข้อมูล", size: "sm", color: "#0F172A", align: "center" }
                ]
              }
            ]
          }
        ]
      }
    }
  };
}

/**
 * การ์ดแจ้งเตือนลืมเช็กเอาต์อัตโนมัติ เวลา 21:00 น. (สไตล์ Attendance Correction ตรงตามรูปตัวอย่างที่ 2)
 * - 🕒
 * - ลืมเช็กเอาต์หรือเปล่า?
 * - ตอนนี้ยังทำงานอยู่หรือลืมลงเวลาออกงานเอ่ย?
 * - ปุ่ม 1: ลืมเช็กเอาต์ (สีเขียว #15803D) -> แจ้งลืมเช็กเอาต์ในแชททันที
 * - ปุ่ม 2: ยังทำงานอยู่ -> รับทราบว่ายังทำงานล่วงเวลาอยู่
 * - ปุ่ม 3: เช็กเอาต์ตอนนี้ -> บันทึกเวลาเช็กเอาต์ปัจจุบันทันทีพร้อมส่ง Smart Card Check-out
 */
function buildMissingCheckoutSmartCard() {
  return {
    type: "flex",
    altText: "ลืมเช็กเอาต์หรือเปล่า? — ตอนนี้ยังทำงานอยู่หรือลืมลงเวลาออกงานเอ่ย?",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "text", text: "🕒", size: "lg" },
          {
            type: "box",
            layout: "vertical",
            spacing: "xs",
            contents: [
              { type: "text", text: "ลืมเช็กเอาต์หรือเปล่า?", weight: "bold", size: "md", color: "#0F172A" },
              { type: "text", text: "ตอนนี้ยังทำงานอยู่หรือลืมลงเวลาออกงานเอ่ย?", size: "xs", color: "#0F172A", wrap: true }
            ]
          },
          {
            type: "box",
            layout: "vertical",
            spacing: "sm",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                paddingAll: "14px",
                cornerRadius: "10px",
                borderWidth: "1px",
                borderColor: "#E2E8F0",
                action: { type: "postback", label: "ลืมเช็กเอาต์", data: "action=corr_missing_out", displayText: "ลืมเช็กเอาต์" },
                contents: [
                  { type: "text", text: "ลืมเช็กเอาต์", size: "sm", color: "#15803D", align: "center", weight: "bold" }
                ]
              },
              {
                type: "box",
                layout: "horizontal",
                paddingAll: "14px",
                cornerRadius: "10px",
                borderWidth: "1px",
                borderColor: "#E2E8F0",
                action: { type: "postback", label: "ยังทำงานอยู่", data: "action=still_working", displayText: "ยังทำงานอยู่" },
                contents: [
                  { type: "text", text: "ยังทำงานอยู่", size: "sm", color: "#0F172A", align: "center" }
                ]
              },
              {
                type: "box",
                layout: "horizontal",
                paddingAll: "14px",
                cornerRadius: "10px",
                borderWidth: "1px",
                borderColor: "#E2E8F0",
                action: { type: "uri", label: "เช็กเอาต์ตอนนี้", uri: getLiffUrl_("") },
                contents: [
                  { type: "text", text: "เช็กเอาต์ตอนนี้", size: "sm", color: "#0F172A", align: "center" }
                ]
              }
            ]
          }
        ]
      }
    }
  };
}

/**
 * แจ้งเตือนลืมเช็กอิน เวลา 13.01 น. (Section 6.1 & 19)
 * ตรวจสอบวันหยุดและวันลาที่ได้รับอนุมัติ (ยกเว้นครึ่งวันบ่าย) ก่อนส่งการ์ดแจ้งเตือนแบบ Parallel Multicast
 */
function handleSendMissingCheckinReminders() {
  const now = new Date();
  const isoDayOfWeek = parseInt(Utilities.formatDate(now, TIMEZONE, "u"), 10); // 1=Mon ... 6=Sat, 7=Sun
  // ไม่ส่งแจ้งเตือนในวันหยุดเสาร์-อาทิตย์ (Section 6.6)
  if (isoDayOfWeek === 6 || isoDayOfWeek === 7) {
    return { status: "success", remindedCount: 0, message: "วันนี้เป็นวันหยุดสุดสัปดาห์ ระบบงดส่งแจ้งเตือนลืมเช็กอิน" };
  }

  const todayIso = Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd");
  const holidayName = isCompanyHolidayToday(todayIso);
  if (holidayName) {
    return { status: "success", remindedCount: 0, message: "วันนี้เป็นวันหยุด (" + holidayName + ") ระบบงดส่งแจ้งเตือนลืมเช็กอิน" };
  }

  const monthSheet = getMonthlyLogSheet(todayIso);
  const mRows = monthSheet.getDataRange().getValues();
  const hasRowToday = {};
  for (let i = 1; i < mRows.length; i++) {
    if (formatSheetDateISO(mRows[i][0]) === todayIso) {
      hasRowToday[String(mRows[i][1] || "").trim().toUpperCase()] = true;
    }
  }

  // อ่านชีต Leaves ครั้งเดียวเพื่อสร้าง map การลาในวันนี้ (ไม่ข้ามครึ่งวันบ่าย)
  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const leaveRows = leaveSheet.getDataRange().getValues();
  const skipLeaveMap = {};
  for (let i = 1; i < leaveRows.length; i++) {
    const lEmpId = String(leaveRows[i][1] || "").trim().toUpperCase();
    if (!lEmpId) continue;
    const st = String(leaveRows[i][6] || "").trim();
    if (st !== "Approved" && st !== "อนุมัติ") continue;
    const s = formatSheetDateISO(leaveRows[i][4]);
    const e = formatSheetDateISO(leaveRows[i][5]);
    if (todayIso >= s && todayIso <= e) {
      const reason = String(leaveRows[i][7] || "").trim();
      // ถ้าลาเฉพาะ "ครึ่งวันบ่าย" พนักงานยังต้องเช็กอินช่วงเช้า -> ห้ามข้ามแจ้งเตือน 13:01
      if (reason.indexOf("ครึ่งวันบ่าย") === -1) {
        skipLeaveMap[lEmpId] = true;
      }
    }
  }

  const emps = getCachedEmployeesList_();
  const seenUserIds = {};
  const uniqueUserIds = [];

  for (let i = 0; i < emps.length; i++) {
    const emp = emps[i];
    const userId = String(emp.userId || "").trim();
    const empId = String(emp.empId || "").trim();
    const empKey = empId.toUpperCase();
    if (!userId || !empId) continue;
    if (!isActiveEmployee_(emp)) continue;
    if (hasRowToday[empKey]) continue;
    if (skipLeaveMap[empKey]) continue;
    if (seenUserIds[userId]) continue;
    seenUserIds[userId] = true;
    uniqueUserIds.push(userId);
  }

  const flexMsg = buildMissingCheckinSmartCard();
  const remindedCount = uniqueUserIds.length > 0 ? sendLineMulticastMessage(uniqueUserIds, [flexMsg]) : 0;

  return {
    status: "success",
    remindedCount: remindedCount,
    targetCount: uniqueUserIds.length,
    message: "ตรวจสอบและส่งการ์ดแจ้งเตือนพนักงานที่ยังไม่เช็กอิน (13.01 น.) จำนวน " + remindedCount + " คนเรียบร้อยแล้ว"
  };
}

/**
 * แจ้งเตือนลืมเช็กเอาต์ เวลา 21.00 น. (Section 6.3 & 19)
 * ปลอดภัยต่อวันหยุด/เสาร์-อาทิตย์: จะแจ้งเฉพาะคนที่เช็กอินจริงในวันนี้และยังไม่ได้เช็กเอาต์ (0 คนถ้าไม่มีใครเข้างาน)
 */
function handleSendMissingCheckoutReminders() {
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const monthSheet = getMonthlyLogSheet(todayIso);
  const rows = monthSheet.getDataRange().getValues();

  const missingOutEmpKeys = {};
  for (let i = 1; i < rows.length; i++) {
    if (formatSheetDateISO(rows[i][0]) !== todayIso) continue;
    const empKey = String(rows[i][1] || "").trim().toUpperCase();
    const checkIn = formatSheetTime(rows[i][5]);
    const checkOut = formatSheetTime(rows[i][6]);
    if (empKey && checkIn && !checkOut) {
      missingOutEmpKeys[empKey] = true;
    }
  }

  const emps = getCachedEmployeesList_();
  const seenUserIds = {};
  const uniqueUserIds = [];

  for (let i = 0; i < emps.length; i++) {
    const emp = emps[i];
    const empKey = String(emp.empId || "").trim().toUpperCase();
    const userId = String(emp.userId || "").trim();
    if (!empKey || !missingOutEmpKeys[empKey]) continue;
    if (!userId || !isActiveEmployee_(emp)) continue;
    if (seenUserIds[userId]) continue;
    seenUserIds[userId] = true;
    uniqueUserIds.push(userId);
  }

  const flexMsg = buildMissingCheckoutSmartCard();
  const remindedCount = uniqueUserIds.length > 0 ? sendLineMulticastMessage(uniqueUserIds, [flexMsg]) : 0;

  return {
    status: "success",
    remindedCount: remindedCount,
    targetCount: uniqueUserIds.length,
    message: "ตรวจสอบและส่งการ์ดแจ้งเตือนพนักงานที่ลืม Check-out (21.00 น.) จำนวน " + remindedCount + " คนเรียบร้อยแล้ว"
  };
}

// ============================================================================
// 💬 Employee Self-Service via LINE Message (Section 7.4 & Section 08)
// ============================================================================

/**
 * ส่งการ์ด Smart Message "My Leave Balance" เข้าแชท LINE ของพนักงานโดยตรง
 */
function handleSendLeaveBalanceMessage(body) {
  const flexCard = buildLeaveBalanceSmartCard(body.userId);
  sendLinePushMessage(body.userId, [flexCard]);

  const leaveData = handleGetLeaves(body.userId);
  const now = new Date();
  const thaiYear = now.getFullYear() + 543;
  const baseQ = (leaveData && leaveData.baseQuota) ? leaveData.baseQuota : DEFAULT_QUOTA;
  const q = (leaveData && leaveData.quota) ? leaveData.quota : baseQ;
  const elig = (leaveData && leaveData.eligibility) ? leaveData.eligibility : {};
  const tenure = (leaveData && leaveData.tenure) ? leaveData.tenure : null;
  const annualElig = elig["ลาพักร้อน"] || { eligible: true, reason: "" };

  const pendingDays = (leaveData && leaveData.leaves ? leaveData.leaves : [])
    .filter(function(l) { return l.status === "Pending" || l.status === "รออนุมัติ"; })
    .reduce(function(sum, l) {
      const isHalf = String(l.reason || "").indexOf("ครึ่งวัน") !== -1;
      return sum + (isHalf ? 0.5 : countWorkingDays(l.startDate, l.endDate));
    }, 0);

  const textMsg =
    "My Leave Balance\n\n" +
    "สิทธิ์วันลาประจำปี " + thaiYear + "\n" +
    (tenure && tenure.label ? ("อายุงาน: " + tenure.label + "\n") : "") + "\n" +
    "ลากิจ: " + q["ลากิจ"] + " / " + baseQ["ลากิจ"] + " วัน\n" +
    "ลาป่วยที่ได้รับค่าจ้าง: " + q["ลาป่วย"] + " / " + baseQ["ลาป่วย"] + " วัน\n" +
    "ลาพักร้อน: " + (annualElig.eligible ? (q["ลาพักร้อน"] + " / " + baseQ["ลาพักร้อน"] + " วัน") : "ยังไม่ครบกำหนด") + "\n" +
    (!annualElig.eligible && annualElig.reason ? ("(" + annualElig.reason + ")\n") : "") +
    "\nรออนุมัติ: " + pendingDays + " วัน";

  return {
    status: "success",
    flexMessage: flexCard,
    textMessage: textMsg
  };
}

/**
 * ส่งการ์ด Smart Message "My Attendance" เข้าแชท LINE ของพนักงานโดยตรง
 */
function handleSendMyAttendanceMessage(body) {
  const flexCard = buildMyAttendanceSmartCard(body.userId);
  sendLinePushMessage(body.userId, [flexCard]);

  const emp = findEmployeeByUserId(body.userId);
  const stats = emp ? getEmployeeMonthlyStats(emp.empId) : {
    totalDays: 0, earlyBirdCount: 0, lateCount: 0, lateMinutes: 0, extraEffortCount: 0, missingCheckinCount: 0, missingCheckoutCount: 0
  };
  const now = new Date();
  const monthLabel = THAI_MONTHS[now.getMonth()] + " " + (now.getFullYear() + 543);

  const textMsg =
    "My Attendance — " + monthLabel + "\n\n" +
    "วันทำงานที่มีข้อมูลลงเวลา: " + stats.totalDays + " วัน\n" +
    "Early Bird: " + stats.earlyBirdCount + " ครั้ง\n" +
    "Late Check-in: " + stats.lateCount + " ครั้ง\n" +
    "Extra Effort: " + stats.extraEffortCount + " ครั้ง\n" +
    "Missing Check-in: " + stats.missingCheckinCount + " ครั้ง\n" +
    "Missing Check-out: " + stats.missingCheckoutCount + " ครั้ง";

  return {
    status: "success",
    flexMessage: flexCard,
    textMessage: textMsg
  };
}

/**
 * ส่งการ์ด Smart Message ของปุ่ม Rich Menu ทั้ง 6 ปุ่มเข้าแชท LINE (รองรับทั้ง Leave Request, Leave Balance, WFH, My Attendance, Correction)
 */
function handleSendRichMenuCard(body) {
  const userId = String(body.userId || "").trim();
  const menuKey = String(body.menuKey || body.menu || body.type || "").trim().toLowerCase();
  let flexCard = null;

  if (menuKey === "wfh" || menuKey.indexOf("นอกสถานที่") !== -1) {
    flexCard = buildWfhSmartCard();
  } else if (menuKey === "leaverequest" || menuKey === "leave_request" || menuKey === "leave-request" || menuKey === "leave request" || menuKey.indexOf("แจ้งลา") !== -1) {
    flexCard = buildLeaveRequestSmartCard();
  } else if (menuKey === "leavebalance" || menuKey === "leave_balance" || menuKey === "leave-balance" || menuKey === "leave balance" || menuKey.indexOf("คงเหลือ") !== -1) {
    flexCard = buildLeaveBalanceSmartCard(userId);
  } else if (menuKey === "myattendance" || menuKey === "my_attendance" || menuKey === "my-attendance" || menuKey === "my attendance" || menuKey.indexOf("สถิติ") !== -1) {
    flexCard = buildMyAttendanceSmartCard(userId);
  } else if (menuKey === "correction" || menuKey.indexOf("แก้ไข") !== -1) {
    flexCard = buildCorrectionSmartCard();
  }

  if (!flexCard) {
    return { status: "error", message: "ไม่พบรูปแบบการ์ดสำหรับหัวข้อ: " + menuKey };
  }

  if (userId) {
    sendLinePushMessage(userId, [flexCard]);
  }

  return {
    status: "success",
    flexMessage: flexCard
  };
}

// ============================================================================
// 🗂️ ระบบฐานข้อมูลรายเดือน (Logs_YYYY_MM), Monthly_Summary & Dynamic Settings
// ============================================================================

// ============================================================================
// 🚀 Backend CacheService Layer (Employees / Settings / Holidays)
// ============================================================================

function getCachedSheetData(cacheKey, fetchFn, ttlSeconds) {
  const ttl = typeof ttlSeconds === "number" && ttlSeconds > 0 ? ttlSeconds : 300;
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(cacheKey);
    if (cached !== null) {
      return JSON.parse(cached);
    }
    const freshData = fetchFn();
    try {
      const jsonStr = JSON.stringify(freshData);
      const byteLen = Utilities.newBlob(jsonStr).getBytes().length;
      if (byteLen < 95000) {
        cache.put(cacheKey, jsonStr, ttl);
      }
    } catch (putErr) {
      Logger.log("getCachedSheetData put skipped (" + cacheKey + "): " + putErr);
    }
    return freshData;
  } catch (e) {
    Logger.log("getCachedSheetData fallback (" + cacheKey + "): " + e);
    return fetchFn();
  }
}

function invalidateCache(keysArray) {
  if (!Array.isArray(keysArray) || keysArray.length === 0) return;
  try {
    const keys = keysArray.slice();
    if (keys.indexOf("CACHE_ADMIN_DATA") === -1) {
      keys.push("CACHE_ADMIN_DATA");
    }
    CacheService.getScriptCache().removeAll(keys);
  } catch (e) {
    Logger.log("invalidateCache warning: " + e);
  }
}

function invalidateUserInfoCache_(userId) {
  const uid = String(userId || "").trim();
  if (!uid) {
    invalidateCache(["CACHE_ADMIN_DATA"]);
    return;
  }
  invalidateCache([
    "CACHE_USERINFO_" + uid,
    "CACHE_LEAVES_" + uid,
    "CACHE_CORRECTIONS_" + uid,
    "CACHE_ADMIN_DATA"
  ]);
}

function getCachedEmployeesList_() {
  return getCachedSheetData("CACHE_EMPLOYEES", function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();
    const list = [];
    for (let i = 1; i < rows.length; i++) {
      const userId = String(rows[i][0] || "").trim();
      const empId = String(rows[i][1] || "").trim();
      if (!userId && !empId) continue;
      const name = String(rows[i][2] || "").trim();
      const nickname = String(rows[i][3] || "").trim();
      const startDate = formatSheetDateISO(rows[i][9]);
      const rawPin = rows[i][5];
      const pinStr = (rawPin === undefined || rawPin === null || String(rawPin).trim() === "")
        ? "1234"
        : String(rawPin).replace(/^'/, "").trim();
      const rawSalary = rows[i][6];
      const baseSalaryVal = (rawSalary === "" || rawSalary === undefined || rawSalary === null || isNaN(Number(rawSalary)))
        ? 0
        : Number(rawSalary);
      list.push({
        rowIndex: i + 1,
        userId: userId,
        empId: empId,
        name: name,
        nickname: nickname,
        displayName: formatEmpDisplayName(name, nickname),
        role: String(rows[i][4] || "Employee").trim(),
        pin: pinStr,
        baseSalary: baseSalaryVal,
        allowance: Number(rows[i][7] || 0),
        department: String(rows[i][8] || "General").trim(),
        startDate: startDate,
        status: String(rows[i][10] || "Active").trim() || "Active",
        personalLeaveBal: rows[i][11] !== "" && rows[i][11] !== undefined ? Number(rows[i][11]) : null,
        sickLeaveBal: rows[i][12] !== "" && rows[i][12] !== undefined ? Number(rows[i][12]) : null,
        annualLeaveBal: rows[i][13] !== "" && rows[i][13] !== undefined ? Number(rows[i][13]) : null
      });
    }
    return list;
  }, 300);
}

function getCachedSettingsRows_() {
  return getCachedSheetData("CACHE_SETTINGS", function () {
    const sheet = getOrCreateSheet("Settings", ["Branch", "Enabled", "Lat", "Lng", "RadiusMeters", "UpdatedAt"]);
    const rows = sheet.getDataRange().getValues();
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      out.push([
        String(rows[i][0] || "").trim(),
        rows[i][1],
        rows[i][2],
        rows[i][3],
        rows[i][4],
        String(rows[i][5] || "").trim()
      ]);
    }
    return out;
  }, 600);
}

function getSystemSettings() {
  const props = PropertiesService.getScriptProperties();
  const propAdv = props.getProperty("ANNUAL_LEAVE_MIN_ADVANCE_DAYS");
  const cfg = {
    WORK_START: SCHEDULE_RULES.WORK_START.slice(0, 5),
    GRACE_PERIOD_END: SCHEDULE_RULES.GRACE_UNTIL.slice(0, 5),
    EARLY_BIRD_END: SCHEDULE_RULES.EARLY_BIRD_BEFORE.slice(0, 5),
    WORK_END: (SCHEDULE_RULES.WORK_END || "18:00:00").slice(0, 5),
    EXTRA_EFFORT_START: SCHEDULE_RULES.EXTRA_EFFORT_FROM.slice(0, 5),
    ANNUAL_LEAVE_MIN_ADVANCE_DAYS: (propAdv !== null && propAdv !== "" && !isNaN(Number(propAdv))) ? Math.max(0, Number(propAdv)) : 21,
    LINE_ACCESS_TOKEN: props.getProperty("LINE_CHANNEL_ACCESS_TOKEN") || "",
    ADMIN_TARGET_ID: props.getProperty("ADMIN_TARGET_ID") || "",
    BACKUP_FOLDER_ID: props.getProperty("BACKUP_FOLDER_ID") || ""
  };

  try {
    const rows = getCachedSettingsRows_();
    for (let i = 0; i < rows.length; i++) {
      const k = String(rows[i][0] || "").trim().toUpperCase();
      const v = String(rows[i][1] || "").trim();
      if (!k || !v) continue;
      if (k === "WORK_START") cfg.WORK_START = v;
      else if (k === "GRACE_PERIOD_END" || k === "GRACE_UNTIL") cfg.GRACE_PERIOD_END = v;
      else if (k === "EARLY_BIRD_END" || k === "EARLY_BIRD_BEFORE") cfg.EARLY_BIRD_END = v;
      else if (k === "WORK_END" || k === "EARLY_OUT_BEFORE") cfg.WORK_END = v;
      else if (k === "EXTRA_EFFORT_START" || k === "EXTRA_EFFORT_FROM") cfg.EXTRA_EFFORT_START = v;
      else if (k === "ANNUAL_LEAVE_MIN_ADVANCE_DAYS" && !isNaN(Number(v))) cfg.ANNUAL_LEAVE_MIN_ADVANCE_DAYS = Math.max(0, Number(v));
      else if (k === "LINE_ACCESS_TOKEN" || k === "LINE_CHANNEL_ACCESS_TOKEN") cfg.LINE_ACCESS_TOKEN = v;
      else if (k === "ADMIN_TARGET_ID") cfg.ADMIN_TARGET_ID = v;
      else if (k === "BACKUP_FOLDER_ID") cfg.BACKUP_FOLDER_ID = v;
    }
  } catch (e) {}

  return cfg;
}

function getMonthlyLogSheet(dateOrIso) {
  let ym = "";
  if (typeof dateOrIso === "string" && /^\d{4}-\d{2}/.test(dateOrIso.trim())) {
    ym = dateOrIso.trim().slice(0, 7).replace("-", "_");
  } else {
    const dt = (dateOrIso instanceof Date) ? dateOrIso : new Date();
    ym = Utilities.formatDate(dt, TIMEZONE, "yyyy_MM");
  }
  const sheetName = "Logs_" + ym;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(MONTHLY_LOG_HEADERS);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(MONTHLY_LOG_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getBusinessDateAndYearMonth(dateObj) {
  const now = (dateObj instanceof Date) ? dateObj : new Date();
  const hourNow = parseInt(Utilities.formatDate(now, TIMEZONE, "HH"), 10);
  let effectiveDate = new Date(now.getTime());
  // Cross-Midnight Rule: 00:00 - 02:59 น. ให้นับ Business_Date เป็นวันก่อนหน้า
  if (hourNow >= 0 && hourNow < 3) {
    effectiveDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  }
  return {
    effectiveDate: effectiveDate,
    businessDateIso: Utilities.formatDate(effectiveDate, TIMEZONE, "yyyy-MM-dd"),
    businessDateSlash: Utilities.formatDate(effectiveDate, TIMEZONE, "dd/MM/yyyy"),
    yearMonth: Utilities.formatDate(effectiveDate, TIMEZONE, "yyyy-MM"),
    timeStr: Utilities.formatDate(now, TIMEZONE, "HH:mm:ss")
  };
}

function normalizeTimeHMS(timeVal, fallback) {
  const s = String(timeVal || "").trim();
  if (!s) return fallback || "";
  if (s.length === 5) return s + ":00";
  return s;
}

function evaluateCheckinMetrics(timeStr, customStartStr) {
  const cfg = getSystemSettings();
  const startBase = (customStartStr && customStartStr.length >= 5) ? customStartStr.slice(0, 5) : cfg.WORK_START.slice(0, 5);
  const startParts = startBase.split(":").map(Number);
  const startMins = startParts[0] * 60 + startParts[1];
  const graceMins = startMins + 15;

  const earlyParts = cfg.EARLY_BIRD_END.slice(0, 5).split(":").map(Number);
  const earlyEndMins = (customStartStr && customStartStr.length >= 5)
    ? Math.max(0, startMins - 30)
    : (earlyParts[0] * 60 + earlyParts[1]);

  const tParts = normalizeTimeHMS(timeStr, "10:00:00").split(":").map(Number);
  const curMins = tParts[0] * 60 + tParts[1];

  const isEarlyBird = curMins < earlyEndMins;
  const lateMinutes = curMins > graceMins ? Math.max(0, curMins - startMins) : 0;
  let status = "Normal Check-in";
  if (isEarlyBird) status = "Early Bird";
  else if (lateMinutes > 0) status = "Late Check-in";

  return {
    status: status,
    lateMinutes: lateMinutes,
    isEarlyBird: isEarlyBird
  };
}

function evaluateCheckoutMetrics(timeStr) {
  const cfg = getSystemSettings();
  const tHMS = normalizeTimeHMS(timeStr, "18:00:00");
  const workEndHMS = normalizeTimeHMS(cfg.WORK_END, "18:00:00");
  const extraFromHMS = normalizeTimeHMS(cfg.EXTRA_EFFORT_START, "19:00:00");

  const isExtraEffort = (tHMS >= extraFromHMS || tHMS < "03:00:00");
  let checkoutStatus = "Normal Check-out";
  if (tHMS < workEndHMS && tHMS >= "03:00:00") {
    checkoutStatus = "Early Check-out";
  } else if (isExtraEffort) {
    checkoutStatus = "Extra Effort";
  }
  return {
    checkoutStatus: checkoutStatus,
    isExtraEffort: isExtraEffort
  };
}

/**
 * Upsert 1 Row = 1 Employee per Business Day ใน Logs_YYYY_MM
 * mode: "CHECK_IN" | "CHECK_OUT" | "LEAVE" | "CORRECTION_IN" | "CORRECTION_OUT"
 */
function upsertMonthlyLogEvent(params) {
  const businessDateIso = String(params.businessDateIso || "").trim();
  const empId = String(params.empId || "").trim();
  const empName = String(params.name || "").trim();
  const mode = String(params.mode || "").trim();
  if (!businessDateIso || !empId || !mode) return { status: "error", message: "ข้อมูลไม่ครบถ้วน" };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getMonthlyLogSheet(businessDateIso);
    const rows = sheet.getDataRange().getValues();
    let rowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      const rDate = formatSheetDateISO(rows[i][0]);
      const rEmp = String(rows[i][1] || "").trim().toUpperCase();
      if (rDate === businessDateIso && rEmp === empId.toUpperCase()) {
        rowIndex = i + 1;
        break;
      }
    }

    const workType = String(params.workType || "Office").trim();
    const projectName = String(params.projectName || params.branch || workType).trim();
    const locationNote = String(params.locationNote || "").trim();

    if (mode === "CHECK_IN" || mode === "CORRECTION_IN") {
      const checkInTime = normalizeTimeHMS(params.timeStr, "10:00:00");
      const metrics = evaluateCheckinMetrics(checkInTime, params.projStart);

      if (rowIndex !== -1) {
        const existingCheckIn = formatSheetTime(rows[rowIndex - 1][5]);
        if (mode === "CHECK_IN" && existingCheckIn) {
          return { status: "duplicate", existingTime: existingCheckIn };
        }
        sheet.getRange(rowIndex, 4, 1, 9).setValues([[
          workType,
          projectName,
          "'" + checkInTime,
          rows[rowIndex - 1][6] ? ("'" + formatSheetTime(rows[rowIndex - 1][6])) : "",
          metrics.status,
          metrics.lateMinutes,
          metrics.isEarlyBird ? "TRUE" : "FALSE",
          rows[rowIndex - 1][10] || "FALSE",
          locationNote || String(rows[rowIndex - 1][11] || "")
        ]]);
      } else {
        sheet.appendRow([
          "'" + businessDateIso,
          empId,
          empName,
          workType,
          projectName,
          "'" + checkInTime,
          "",
          metrics.status,
          metrics.lateMinutes,
          metrics.isEarlyBird ? "TRUE" : "FALSE",
          "FALSE",
          locationNote
        ]);
      }
    } else if (mode === "CHECK_OUT" || mode === "CORRECTION_OUT") {
      const checkOutTime = normalizeTimeHMS(params.timeStr, "18:00:00");
      const outMetrics = evaluateCheckoutMetrics(checkOutTime);

      if (rowIndex !== -1) {
        const existingCheckOut = formatSheetTime(rows[rowIndex - 1][6]);
        if (mode === "CHECK_OUT" && existingCheckOut) {
          return { status: "duplicate", existingTime: existingCheckOut };
        }
        const existingCheckIn = formatSheetTime(rows[rowIndex - 1][5]);
        const existingStatus = String(rows[rowIndex - 1][7] || "").trim();
        let nextStatus = existingStatus;
        if (!existingCheckIn && existingStatus !== "Leave") {
          nextStatus = "Missing Check-in";
        } else if (outMetrics.isExtraEffort && existingStatus !== "Late Check-in") {
          nextStatus = "Extra Effort";
        } else if (!existingStatus) {
          nextStatus = outMetrics.checkoutStatus;
        }
        const prevNote = String(rows[rowIndex - 1][11] || "").trim();
        const combinedNote = locationNote ? (prevNote ? (prevNote + " | " + locationNote) : locationNote) : prevNote;

        sheet.getRange(rowIndex, 7, 1, 2).setValues([["'" + checkOutTime, nextStatus]]);
        sheet.getRange(rowIndex, 11, 1, 2).setValues([[outMetrics.isExtraEffort ? "TRUE" : "FALSE", combinedNote]]);
      } else {
        sheet.appendRow([
          "'" + businessDateIso,
          empId,
          empName,
          workType,
          projectName,
          "",
          "'" + checkOutTime,
          "Missing Check-in",
          0,
          "FALSE",
          outMetrics.isExtraEffort ? "TRUE" : "FALSE",
          locationNote
        ]);
      }
    } else if (mode === "LEAVE") {
      const leaveNote = String(params.leaveType || "Leave").trim() + (params.reason ? (" — " + params.reason) : "");
      if (rowIndex === -1) {
        sheet.appendRow([
          "'" + businessDateIso,
          empId,
          empName,
          "Leave",
          params.leaveType || "Leave",
          "",
          "",
          "Leave",
          0,
          "FALSE",
          "FALSE",
          leaveNote
        ]);
      } else {
        sheet.getRange(rowIndex, 8).setValue("Leave");
        sheet.getRange(rowIndex, 12).setValue(leaveNote);
      }
    }
  } finally {
    lock.releaseLock();
  }

  recalculateMonthlySummary(empId, businessDateIso.slice(0, 7));
  return { status: "success" };
}

function recalculateMonthlySummary(empId, yearMonth) {
  const cleanEmpId = String(empId || "").trim();
  const ym = String(yearMonth || Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM")).trim();
  if (!cleanEmpId || !ym) return null;

  const logSheet = getMonthlyLogSheet(ym + "-01");
  const rows = logSheet.getDataRange().getValues();
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");

  let workingDays = 0;
  let earlyBirdCount = 0;
  let lateCount = 0;
  let totalLateMins = 0;
  let extraEffortCount = 0;
  let missingInCount = 0;
  let missingOutCount = 0;

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || "").trim().toUpperCase() !== cleanEmpId.toUpperCase()) continue;
    const bDate = formatSheetDateISO(rows[i][0]);
    const checkIn = formatSheetTime(rows[i][5]);
    const checkOut = formatSheetTime(rows[i][6]);
    const status = String(rows[i][7] || "").trim();
    const lateMins = Number(rows[i][8] || 0);
    const isEarly = String(rows[i][9] || "").toUpperCase() === "TRUE" || rows[i][9] === true;
    const isExtra = String(rows[i][10] || "").toUpperCase() === "TRUE" || rows[i][10] === true;

    if (status === "Leave") continue;
    if (checkIn || checkOut) workingDays++;
    if (isEarly) earlyBirdCount++;
    if (lateMins > 0 || status === "Late Check-in") {
      lateCount++;
      totalLateMins += lateMins;
    }
    if (isExtra) extraEffortCount++;
    if (!checkIn && checkOut) missingInCount++;
    if (checkIn && !checkOut && bDate && bDate !== todayIso) missingOutCount++;
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sumSheet = getOrCreateSheet("Monthly_Summary", MONTHLY_SUMMARY_HEADERS);
    if (sumSheet.getFrozenRows() === 0) sumSheet.setFrozenRows(1);
    const sRows = sumSheet.getDataRange().getValues();
    let targetRow = -1;
    for (let i = 1; i < sRows.length; i++) {
      const rYm = String(sRows[i][0] || "").trim();
      const rEmp = String(sRows[i][1] || "").trim().toUpperCase();
      if (rYm === ym && rEmp === cleanEmpId.toUpperCase()) {
        targetRow = i + 1;
        break;
      }
    }
    const rowValues = [
      "'" + ym,
      cleanEmpId,
      workingDays,
      earlyBirdCount,
      lateCount,
      totalLateMins,
      extraEffortCount,
      missingInCount,
      missingOutCount
    ];
    if (targetRow !== -1) {
      sumSheet.getRange(targetRow, 1, 1, 9).setValues([rowValues]);
    } else {
      sumSheet.appendRow(rowValues);
    }
  } finally {
    lock.releaseLock();
  }

  return {
    yearMonth: ym,
    empId: cleanEmpId,
    totalDays: workingDays,
    earlyBirdCount: earlyBirdCount,
    lateCount: lateCount,
    lateMinutes: totalLateMins,
    extraEffortCount: extraEffortCount,
    missingCheckinCount: missingInCount,
    missingCheckoutCount: missingOutCount
  };
}

function getLeaveBalanceAdjustment_(empId, year) {
  const zero = { personal: 0, sick: 0, annual: 0 };
  const cleanEmp = String(empId || "").trim().toUpperCase();
  const cleanYear = String(year || Utilities.formatDate(new Date(), TIMEZONE, "yyyy")).trim();
  if (!cleanEmp || !cleanYear) return zero;
  try {
    const raw = PropertiesService.getScriptProperties().getProperty("LEAVE_BAL_ADJ_" + cleanYear + "_" + cleanEmp);
    if (!raw) return zero;
    const parsed = JSON.parse(raw);
    return {
      personal: Number(parsed.personal || 0) || 0,
      sick: Number(parsed.sick || 0) || 0,
      annual: Number(parsed.annual || 0) || 0
    };
  } catch (e) {
    return zero;
  }
}

function syncEmployeeLeaveBalances(empId, preloadedLeaveRows) {
  const emp = findEmployeeByEmpId(empId);
  if (!emp) return null;

  const rules = getLeaveRules();
  const tenure = calculateEmployeeTenure(emp.startDate);
  const annualBase = getAnnualQuotaByTenure(tenure, rules.annualQuota);
  const currentYear = Utilities.formatDate(new Date(), TIMEZONE, "yyyy");
  const adj = getLeaveBalanceAdjustment_(empId, currentYear);
  const baseQuota = {
    "ลากิจ": Math.max(0, Number(rules.personalQuota) + adj.personal),
    "ลาป่วย": Math.max(0, Number(rules.sickQuota) + adj.sick),
    "ลาพักร้อน": Math.max(0, annualBase + adj.annual)
  };
  let rows = preloadedLeaveRows;
  if (!Array.isArray(rows)) {
    const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
    rows = leaveSheet.getDataRange().getValues();
  }
  const quota = Object.assign({}, baseQuota);
  const targetEmpUpper = String(empId).trim().toUpperCase();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim().toUpperCase() !== targetEmpUpper) continue;
    const leaveType = String(rows[i][3]).trim();
    const status = String(rows[i][6] || "").trim();
    if ((status === "Approved" || status === "อนุมัติ") && quota[leaveType] !== undefined) {
      const startDate = formatSheetDateISO(rows[i][4]);
      const endDate = formatSheetDateISO(rows[i][5]);
      const reason = String(rows[i][7] || "").trim();
      const isHalfDay = reason.indexOf("ครึ่งวัน") !== -1;
      const workDaysInYr = countWorkingDaysInYear(startDate, endDate, currentYear);
      const days = isHalfDay ? (workDaysInYr > 0 ? 0.5 : 0) : workDaysInYr;
      quota[leaveType] = Math.max(0, quota[leaveType] - days);
    }
  }

  const empSheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
  if (emp.rowIndex && emp.rowIndex >= 2) {
    const checkEmpId = String(empSheet.getRange(emp.rowIndex, 2).getValue() || "").trim().toUpperCase();
    if (checkEmpId === targetEmpUpper) {
      empSheet.getRange(emp.rowIndex, 12, 1, 3).setValues([[quota["ลากิจ"], quota["ลาป่วย"], quota["ลาพักร้อน"]]]);
      invalidateCache(["CACHE_EMPLOYEES"]);
      return quota;
    }
  }

  const empRows = empSheet.getDataRange().getValues();
  for (let i = 1; i < empRows.length; i++) {
    if (String(empRows[i][1]).trim().toUpperCase() === targetEmpUpper) {
      empSheet.getRange(i + 1, 12, 1, 3).setValues([[quota["ลากิจ"], quota["ลาป่วย"], quota["ลาพักร้อน"]]]);
      invalidateCache(["CACHE_EMPLOYEES"]);
      break;
    }
  }
  return quota;
}

// ============================================================================
// 📍 ระบบตั้งค่าและตรวจสอบพิกัด GPS (Geofencing)
// ============================================================================

function getBranchGeofence(branchName) {
  const targetBranch = String(branchName || "Office").trim().toLowerCase();
  const rows = getCachedSettingsRows_();

  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim().toLowerCase() === targetBranch) {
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

function handleSaveGeofence(body, auth) {
  const branch = String(body.branch || "Office").trim();
  const enabled = body.enabled !== false;
  const lat = parseFloat(body.lat);
  const lng = parseFloat(body.lng);
  const radius = Math.max(10, parseInt(body.radius, 10) || 100);

  if (enabled && (isNaN(lat) || isNaN(lng))) {
    return { status: "error", message: "กรุณาระบุพิกัด Latitude และ Longitude ให้ถูกต้อง" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Settings", ["Branch", "Enabled", "Lat", "Lng", "RadiusMeters", "UpdatedAt"]);
    const rows = sheet.getDataRange().getValues();
    const nowStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");
    const targetLower = branch.toLowerCase();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim().toLowerCase() === targetLower) {
        const before = { enabled: rows[i][1], lat: rows[i][2], lng: rows[i][3], radius: rows[i][4] };
        sheet.getRange(i + 1, 1, 1, 6).setValues([[branch, enabled, lat, lng, radius, nowStr]]);
        invalidateCache(["CACHE_SETTINGS"]);
        appendAuditLog_(auth, "UPDATE_GEOFENCE", branch, before, { enabled: enabled, lat: lat, lng: lng, radius: radius }, "");
        return { status: "success", message: "บันทึกพิกัดจุดเช็กอินเรียบร้อยแล้ว" };
      }
    }

    sheet.appendRow([branch, enabled, lat, lng, radius, nowStr]);
    invalidateCache(["CACHE_SETTINGS"]);
    appendAuditLog_(auth, "CREATE_GEOFENCE", branch, "", { enabled: enabled, lat: lat, lng: lng, radius: radius }, "");
    return { status: "success", message: "บันทึกพิกัดจุดเช็กอินเรียบร้อยแล้ว" };
  });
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

function formatEmpDisplayName(name, nickname) {
  const n = String(name || "").trim();
  const nick = String(nickname || "").trim();
  return nick ? (n + " (" + nick + ")") : n;
}

function getFormattedEmployeeName(empId, fallbackName, nicknameOpt) {
  const nickDirect = String(nicknameOpt || "").trim();
  if (nickDirect) return formatEmpDisplayName(fallbackName || empId, nickDirect);
  const emp = empId ? findEmployeeByEmpId(empId) : null;
  if (emp) return formatEmpDisplayName(emp.name || fallbackName || empId, emp.nickname);
  return String(fallbackName || empId || "-").trim();
}

function findEmployeeByUserId(userId) {
  if (!userId) return null;
  const target = String(userId).trim();
  const list = getCachedEmployeesList_();
  for (let i = 0; i < list.length; i++) {
    if (list[i].userId === target) return list[i];
  }
  return null;
}

function findEmployeeByEmpId(empId) {
  if (!empId) return null;
  const target = String(empId).trim().toUpperCase();
  const list = getCachedEmployeesList_();
  for (let i = 0; i < list.length; i++) {
    if (String(list[i].empId || "").toUpperCase() === target) return list[i];
  }
  return null;
}

function getAnnualLeaveBalance(emp) {
  const rules = getLeaveRules();
  const eligInfo = evaluateLeaveEligibility(emp, rules);
  const annualBase = getAnnualQuotaByTenure(eligInfo.tenure, rules.annualQuota);
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const currentYear = todayIso.slice(0, 4);
  const adj = getLeaveBalanceAdjustment_(emp.empId, currentYear);
  const baseQuota = {
    "ลากิจ": Math.max(0, Number(rules.personalQuota) + adj.personal),
    "ลาป่วย": Math.max(0, Number(rules.sickQuota) + adj.sick),
    "ลาพักร้อน": Math.max(0, annualBase + adj.annual)
  };
  const quota = Object.assign({}, baseQuota);

  try {
    const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
    const rows = leaveSheet.getDataRange().getValues();
    const targetEmpId = String(emp.empId || "").trim().toUpperCase();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1] || "").trim().toUpperCase() !== targetEmpId) continue;
      const leaveType = String(rows[i][3] || "").trim();
      const status = String(rows[i][6] || "").trim();
      if ((status === "Approved" || status === "อนุมัติ") && quota[leaveType] !== undefined) {
        const startDate = formatSheetDateISO(rows[i][4]);
        const endDate = formatSheetDateISO(rows[i][5]);
        const reason = String(rows[i][7] || "").trim();
        const isHalfDay = reason.indexOf("ครึ่งวัน") !== -1;
        const workDaysInYr = countWorkingDaysInYear(startDate, endDate, currentYear);
        const days = isHalfDay ? (workDaysInYr > 0 ? 0.5 : 0) : workDaysInYr;
        quota[leaveType] = Math.max(0, quota[leaveType] - days);
      }
    }
  } catch (e) {}

  return {
    personal: quota["ลากิจ"],
    sick: quota["ลาป่วย"],
    annual: quota["ลาพักร้อน"],
    personalBase: baseQuota["ลากิจ"],
    sickBase: baseQuota["ลาป่วย"],
    annualBase: baseQuota["ลาพักร้อน"],
    quota: quota,
    baseQuota: baseQuota,
    eligibility: eligInfo.eligibility,
    tenure: eligInfo.tenure
  };
}

function handleGetUserInfo(userId, branch) {
  const uid = String(userId || "").trim();
  const geofence = getBranchGeofence(branch);
  if (!uid) {
    return { status: "unregistered", geofence: geofence };
  }

  const cacheKey = "CACHE_USERINFO_" + uid;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached);
      parsed.geofence = geofence;
      return parsed;
    }
  } catch (e) {}

  const emp = findEmployeeByUserId(uid);
  if (!emp) {
    return { status: "unregistered", geofence: geofence };
  }
  if (!isActiveEmployee_(emp)) {
    return {
      status: "inactive",
      message: "บัญชีพนักงาน " + emp.empId + " ถูกระงับหรือพ้นสภาพการทำงานแล้ว กรุณาติดต่อฝ่ายบุคคล (HR)",
      geofence: geofence
    };
  }

  const biz = getBusinessDateAndYearMonth(new Date());
  const stats = getEmployeeMonthlyStats(emp.empId, biz.yearMonth);
  const leaveBal = getAnnualLeaveBalance(emp);
  const props = PropertiesService.getScriptProperties();
  const wfhProp = props.getProperty("WFH_REQUIRE_APPROVAL");
  const wfhRequireApproval = (wfhProp === null || wfhProp === "") ? true : String(wfhProp).toLowerCase() === "true";
  const hybridDayName = isCompanyHybridWfhToday_(biz.businessDateIso);
  const wfhApprovedToday = isEmployeeAdminRole_(emp.role) || Boolean(hybridDayName) || hasApprovedWfhToday_(emp.empId, biz.businessDateIso);

  const result = {
    status: "success",
    businessDate: biz.businessDateIso,
    isHybridDay: Boolean(hybridDayName),
    hybridDayName: hybridDayName,
    wfhRequireApproval: wfhRequireApproval,
    wfhApprovedToday: wfhApprovedToday,
    emp: {
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: emp.displayName || emp.name,
      role: emp.role,
      department: emp.department,
      startDate: emp.startDate,
      empStatus: emp.status,
      tenure: leaveBal.tenure
    },
    leaveBalance: {
      personal: leaveBal.personal,
      sick: leaveBal.sick,
      annual: leaveBal.annual,
      personalBase: leaveBal.personalBase,
      sickBase: leaveBal.sickBase,
      annualBase: leaveBal.annualBase,
      quota: leaveBal.quota,
      baseQuota: leaveBal.baseQuota,
      eligibility: leaveBal.eligibility
    },
    stats: stats,
    geofence: geofence
  };

  try {
    const jsonStr = JSON.stringify(result);
    if (Utilities.newBlob(jsonStr).getBytes().length < 95000) {
      CacheService.getScriptCache().put(cacheKey, jsonStr, 120);
    }
  } catch (e) {}

  return result;
}

function handleBindAccount(body) {
  const userId = String((body && body.userId) || "").trim();
  const empIdInput = String((body && body.empId) || "").trim().toUpperCase();
  const pinInput = String((body && body.pin) !== undefined ? body.pin : "").trim();
  const newPinInput = String((body && body.newPin) !== undefined ? body.newPin : "").trim();

  if (!userId || !empIdInput) {
    return { status: "error", message: "กรุณากรอกรหัสพนักงานให้ครบถ้วน" };
  }
  if (!pinInput) {
    return { status: "error", message: "กรุณากรอกรหัส PIN เดิมเพื่อยืนยันการผูกบัญชี (ค่าเริ่มต้น 1234)" };
  }
  if (newPinInput && !/^\d{4,6}$/.test(newPinInput)) {
    return { status: "error", message: "รหัส PIN ใหม่ต้องเป็นตัวเลข 4–6 หลักเท่านั้น" };
  }

  const rlKey = "BIND_" + sha256Hex_(empIdInput + ":" + userId).slice(0, 20);
  const rl = checkRateLimit_(rlKey, 5, 600);
  if (rl.blocked) return { status: "error", message: rl.message };

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();

    let targetRow = -1;
    for (let i = 1; i < rows.length; i++) {
      const rowUserId = String(rows[i][0] || "").trim();
      const rowEmpId = String(rows[i][1] || "").trim().toUpperCase();
      if (rowUserId && rowUserId === userId && rowEmpId !== empIdInput) {
        return { status: "error", message: "บัญชี LINE นี้ผูกอยู่กับรหัสพนักงาน " + rowEmpId + " แล้ว" };
      }
      if (rowEmpId === empIdInput) {
        targetRow = i + 1;
      }
    }

    if (targetRow === -1) {
      recordFailedAttempt_(rlKey, 600);
      return { status: "error", message: "ไม่พบรหัสพนักงานหรือรหัส PIN ไม่ถูกต้อง" };
    }

    const row = rows[targetRow - 1];
    const rowUserId = String(row[0] || "").trim();
    const rowStatus = String(row[10] || "Active").trim().toLowerCase();
    if (rowStatus && rowStatus !== "active" && rowStatus !== "ทำงาน") {
      return { status: "error", message: "รหัสพนักงานนี้ถูกระงับหรือพ้นสภาพการทำงานแล้ว" };
    }
    if (rowUserId && rowUserId !== userId) {
      return { status: "error", message: "รหัสพนักงานนี้ถูกผูกกับบัญชี LINE อื่นไปแล้ว กรุณาติดต่อ HR เพื่อปลดการผูก" };
    }

    const rawStoredPin = row[5];
    const storedPin = (rawStoredPin === undefined || rawStoredPin === null || String(rawStoredPin).trim() === "") ? "1234" : String(rawStoredPin).replace(/^'/, "").trim();
    const pinCheck = verifySecret_(pinInput, storedPin);
    if (!pinCheck.valid) {
      recordFailedAttempt_(rlKey, 600);
      return { status: "error", message: "ไม่พบรหัสพนักงานหรือรหัส PIN ไม่ถูกต้อง" };
    }

    clearRateLimit_(rlKey);
    sheet.getRange(targetRow, 1).setValue(userId);
    const customPinSet = Boolean(newPinInput);
    if (customPinSet) {
      sheet.getRange(targetRow, 6).setValue("'" + hashSecret_(newPinInput));
    } else if (pinCheck.needsUpgrade) {
      sheet.getRange(targetRow, 6).setValue("'" + hashSecret_(pinInput));
    }
    if (!String(row[10] || "").trim()) {
      sheet.getRange(targetRow, 11).setValue("Active");
    }
    invalidateCache(["CACHE_EMPLOYEES"]);
    invalidateUserInfoCache_(userId);
    appendAuditLog_({ displayName: String(row[2] || empIdInput), role: "Employee" }, "BIND_LINE", empIdInput, "", { bound: true, customPinSet: customPinSet }, "");
    return {
      status: "success",
      customPinSet: customPinSet,
      message: customPinSet ? "ผูกบัญชีพนักงานและตั้งรหัส PIN ส่วนตัวใหม่เรียบร้อยแล้ว" : "ผูกบัญชีพนักงานสำเร็จ"
    };
  });
}

function handleSaveEmployee(body, auth) {
  const empId = String((body && body.empId) || "").trim().toUpperCase();
  const originalEmpId = String((body && body.originalEmpId) || empId).trim().toUpperCase();
  const hasName = body.name !== undefined;
  const name = String(body.name || "").trim();
  const hasNickname = body.nickname !== undefined;
  const nickname = String(body.nickname || "").trim();
  const hasDept = body.department !== undefined;
  const department = String(body.department || "").trim();
  const hasRole = body.role !== undefined && String(body.role).trim() !== "";
  const role = String(body.role || "Employee").trim();
  const rawPin = body.pin !== undefined && body.pin !== null ? String(body.pin).trim() : "";
  const hasSalary = body.baseSalary !== undefined && body.baseSalary !== null && body.baseSalary !== "";
  const baseSalary = hasSalary ? Number(body.baseSalary) : 0;
  const hasAllowance = body.allowance !== undefined && body.allowance !== null && body.allowance !== "";
  const allowance = hasAllowance ? Number(body.allowance) : 0;
  const hasStartDate = body.startDate !== undefined;
  const startDate = String(body.startDate || "").trim();
  const hasStatus = (body.empStatus !== undefined && body.empStatus !== "") || (body.status !== undefined && body.status !== "");
  const empStatus = String(body.empStatus || body.status || "Active").trim();

  if (!empId) {
    return { status: "error", message: "กรุณากรอกรหัสพนักงานให้ครบถ้วน" };
  }
  if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
    return { status: "error", message: "รหัส PIN ต้องเป็นตัวเลข 4–6 หลักเท่านั้น" };
  }
  if (hasSalary && (isNaN(baseSalary) || baseSalary < 0)) {
    return { status: "error", message: "เงินเดือนต้องเป็นตัวเลขที่ไม่ติดลบ" };
  }
  if (hasAllowance && (isNaN(allowance) || allowance < 0)) {
    return { status: "error", message: "เบี้ยขยันต้องเป็นตัวเลขที่ไม่ติดลบ" };
  }

  const callerIsSuper = Boolean(auth && auth.roleTier === "SUPER_ADMIN");
  if (hasRole && getRoleTier_(role) === "SUPER_ADMIN" && !callerIsSuper) {
    return { status: "error", code: "FORBIDDEN", message: "เฉพาะ Super Admin เท่านั้นที่กำหนดสิทธิ์ Super Admin ได้" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();

    let targetRowIndex = -1;
    let collisionRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      const currentId = String(rows[i][1] || "").trim().toUpperCase();
      if (!currentId) continue;
      if (originalEmpId && currentId === originalEmpId) {
        targetRowIndex = i + 1;
      } else if (currentId === empId) {
        collisionRowIndex = i + 1;
      }
    }

    // If not found by originalEmpId and body.isEdit isn't explicitly true, treat collision as update only if same empId and no rename
    if (targetRowIndex === -1 && collisionRowIndex !== -1 && originalEmpId === empId && body.isNew !== true) {
      targetRowIndex = collisionRowIndex;
      collisionRowIndex = -1;
    }

    if (collisionRowIndex !== -1 && collisionRowIndex !== targetRowIndex) {
      return { status: "error", message: "รหัสพนักงาน " + empId + " ซ้ำกับพนักงานที่มีอยู่แล้วในระบบ" };
    }

    const rules = getLeaveRules();
    if (targetRowIndex !== -1) {
      const existingRow = rows[targetRowIndex - 1];
      const existingRole = String(existingRow[4] || "Employee").trim();
      if (getRoleTier_(existingRole) === "SUPER_ADMIN" && !callerIsSuper) {
        return { status: "error", code: "FORBIDDEN", message: "เฉพาะ Super Admin เท่านั้นที่แก้ไขข้อมูลบัญชี Super Admin ได้" };
      }

      const existingUserId = String(existingRow[0] || "").trim();
      const finalName = hasName && name ? name : String(existingRow[2] || "").trim();
      if (!finalName) return { status: "error", message: "กรุณากรอกชื่อ-นามสกุลให้ครบถ้วน" };
      const finalNickname = hasNickname ? nickname : String(existingRow[3] || "").trim();
      const finalRole = hasRole ? role : existingRole;
      const existingPinRaw = String(existingRow[5] === undefined || existingRow[5] === null ? "" : existingRow[5]).replace(/^'/, "").trim();
      const finalPin = rawPin ? ("'" + hashSecret_(rawPin)) : (existingPinRaw ? ("'" + existingPinRaw) : ("'" + hashSecret_("1234")));
      const existingSalary = (existingRow[6] === "" || existingRow[6] === undefined || isNaN(Number(existingRow[6]))) ? 0 : Number(existingRow[6]);
      const finalSalary = hasSalary ? baseSalary : existingSalary;
      const finalAllowance = hasAllowance ? allowance : Number(existingRow[7] || 0);
      const finalDepartment = hasDept && department ? department : String(existingRow[8] || "General").trim();
      const existingStartDate = formatSheetDateISO(existingRow[9]);
      const finalStartDate = hasStartDate ? startDate : existingStartDate;
      const finalStatus = hasStatus ? empStatus : (String(existingRow[10] || "Active").trim() || "Active");

      const defaultAnnual = getAnnualQuotaByTenure(calculateEmployeeTenure(finalStartDate), rules.annualQuota);
      const balP = existingRow[11] !== "" && existingRow[11] !== undefined ? Number(existingRow[11]) : rules.personalQuota;
      const balS = existingRow[12] !== "" && existingRow[12] !== undefined ? Number(existingRow[12]) : rules.sickQuota;
      const balA = (existingRow[13] !== "" && existingRow[13] !== undefined && finalStartDate === existingStartDate)
        ? Number(existingRow[13])
        : defaultAnnual;

      sheet.getRange(targetRowIndex, 1, 1, 14).setValues([[
        existingUserId,                                // Col A (0): Line_User_ID
        empId,                                         // Col B (1): EmpID
        sanitizeSheetCell_(finalName),                 // Col C (2): Name
        sanitizeSheetCell_(finalNickname),             // Col D (3): Nickname
        sanitizeSheetCell_(finalRole),                 // Col E (4): Role
        finalPin,                                      // Col F (5): PIN (hashed or preserved)
        finalSalary,                                   // Col G (6): Salary
        finalAllowance,                                // Col H (7): Allowance
        sanitizeSheetCell_(finalDepartment),           // Col I (8): Department
        finalStartDate ? ("'" + finalStartDate) : "",  // Col J (9): Start_Date
        finalStatus,                                   // Col K (10): Status
        balP,                                          // Col L (11): Personal_Leave_Bal
        balS,                                          // Col M (12): Sick_Leave_Bal
        balA                                           // Col N (13): Annual_Leave_Bal
      ]]);
      invalidateCache(["CACHE_EMPLOYEES"]);
      invalidateUserInfoCache_(existingUserId);
      appendAuditLog_(auth, "UPDATE_EMPLOYEE", empId, { name: existingRow[2], role: existingRole, salary: existingSalary, allowance: existingRow[7], status: existingRow[10] }, { name: finalName, role: finalRole, salary: finalSalary, allowance: finalAllowance, status: finalStatus, pinChanged: Boolean(rawPin) }, "");
      return { status: "success", message: "อัปเดตข้อมูลพนักงาน " + empId + " (" + formatEmpDisplayName(finalName, finalNickname) + ") เรียบร้อยแล้ว" };
    }

    if (!name) {
      return { status: "error", message: "กรุณากรอกชื่อ-นามสกุลให้ครบถ้วน" };
    }
    const newPinVal = rawPin || "1234";
    const newAnnualQuota = getAnnualQuotaByTenure(calculateEmployeeTenure(startDate), rules.annualQuota);
    sheet.appendRow([
      "",                                  // Col A (0): Line_User_ID
      empId,                               // Col B (1): EmpID
      sanitizeSheetCell_(name),            // Col C (2): Name
      sanitizeSheetCell_(nickname),        // Col D (3): Nickname
      sanitizeSheetCell_(role),            // Col E (4): Role
      "'" + hashSecret_(newPinVal),        // Col F (5): PIN (salted SHA-256)
      baseSalary,                          // Col G (6): Salary
      allowance,                           // Col H (7): Allowance
      sanitizeSheetCell_(department || "General"), // Col I (8): Department
      startDate ? ("'" + startDate) : "",  // Col J (9): Start_Date
      empStatus,                           // Col K (10): Status
      rules.personalQuota,                 // Col L (11): Personal_Leave_Bal
      rules.sickQuota,                     // Col M (12): Sick_Leave_Bal
      newAnnualQuota                       // Col N (13): Annual_Leave_Bal
    ]);
    invalidateCache(["CACHE_EMPLOYEES"]);
    appendAuditLog_(auth, "CREATE_EMPLOYEE", empId, "", { name: name, role: role, department: department || "General", salary: baseSalary, allowance: allowance, status: empStatus }, "");
    return { status: "success", message: "เพิ่มพนักงานใหม่ " + empId + " (" + formatEmpDisplayName(name, nickname) + ") เรียบร้อยแล้ว" };
  });
}

function addMonthsToIso(isoDate, monthsToAdd) {
  if (!isoDate) return "";
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return "";
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (!y || isNaN(m) || !d) return "";
  const dt = new Date(y, m + Number(monthsToAdd || 0), d, 12, 0, 0);
  return Utilities.formatDate(dt, TIMEZONE, "yyyy-MM-dd");
}

function calculateEmployeeTenure(startDateIso) {
  const cleanStart = String(startDateIso || "").trim();
  if (!cleanStart || !/^\d{4}-\d{2}-\d{2}$/.test(cleanStart)) {
    return {
      startDate: "",
      years: 0,
      months: 0,
      days: 0,
      totalMonths: 0,
      totalDays: 0,
      label: "ยังไม่ระบุวันเริ่มงาน",
      annualEligibleDateIso: ""
    };
  }

  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const sParts = cleanStart.split("-").map(Number);
  const tParts = todayIso.split("-").map(Number);
  const sDate = new Date(sParts[0], sParts[1] - 1, sParts[2], 12, 0, 0);
  const tDate = new Date(tParts[0], tParts[1] - 1, tParts[2], 12, 0, 0);
  const annualEligibleDateIso = addMonthsToIso(cleanStart, 12);

  if (tDate.getTime() < sDate.getTime()) {
    return {
      startDate: cleanStart,
      years: 0,
      months: 0,
      days: 0,
      totalMonths: 0,
      totalDays: 0,
      label: "ยังไม่เริ่มงาน",
      annualEligibleDateIso: annualEligibleDateIso
    };
  }

  let years = tParts[0] - sParts[0];
  let months = tParts[1] - sParts[1];
  let days = tParts[2] - sParts[2];

  if (days < 0) {
    const prevMonthLastDay = new Date(tParts[0], tParts[1] - 1, 0).getDate();
    days += prevMonthLastDay;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  const totalMonths = years * 12 + months;
  const totalDays = Math.floor((tDate.getTime() - sDate.getTime()) / (24 * 60 * 60 * 1000));

  const labelParts = [];
  if (years > 0) labelParts.push(years + " ปี");
  if (months > 0) labelParts.push(months + " เดือน");
  if (years === 0 && months === 0) labelParts.push(days + " วัน");
  else if (years === 0 && days > 0) labelParts.push(days + " วัน");

  return {
    startDate: cleanStart,
    years: years,
    months: months,
    days: days,
    totalMonths: totalMonths,
    totalDays: totalDays,
    label: labelParts.join(" "),
    annualEligibleDateIso: annualEligibleDateIso
  };
}

function getLeaveRules() {
  const sysCfg = getSystemSettings();
  const defaults = {
    annualMinMonths: 0,
    annualMinAdvanceDays: sysCfg.ANNUAL_LEAVE_MIN_ADVANCE_DAYS,
    personalMinMonths: 0,
    sickMinMonths: 0,
    personalQuota: DEFAULT_QUOTA["ลากิจ"] !== undefined ? DEFAULT_QUOTA["ลากิจ"] : 7,
    sickQuota: DEFAULT_QUOTA["ลาป่วย"] !== undefined ? DEFAULT_QUOTA["ลาป่วย"] : 30,
    annualQuota: DEFAULT_QUOTA["ลาพักร้อน"] !== undefined ? DEFAULT_QUOTA["ลาพักร้อน"] : 6
  };
  try {
    const raw = PropertiesService.getScriptProperties().getProperty("LEAVE_RULES_JSON");
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      annualMinMonths: parsed.annualMinMonths !== undefined ? Number(parsed.annualMinMonths) : defaults.annualMinMonths,
      annualMinAdvanceDays: sysCfg.ANNUAL_LEAVE_MIN_ADVANCE_DAYS,
      personalMinMonths: parsed.personalMinMonths !== undefined ? Number(parsed.personalMinMonths) : defaults.personalMinMonths,
      sickMinMonths: parsed.sickMinMonths !== undefined ? Number(parsed.sickMinMonths) : defaults.sickMinMonths,
      personalQuota: parsed.personalQuota !== undefined ? Number(parsed.personalQuota) : defaults.personalQuota,
      sickQuota: parsed.sickQuota !== undefined ? Number(parsed.sickQuota) : defaults.sickQuota,
      annualQuota: parsed.annualQuota !== undefined ? Number(parsed.annualQuota) : defaults.annualQuota
    };
  } catch (err) {
    return defaults;
  }
}

function handleSaveLeaveRules(body, auth) {
  if (body.annualMinAdvanceDays !== undefined) {
    PropertiesService.getScriptProperties().setProperty(
      "ANNUAL_LEAVE_MIN_ADVANCE_DAYS",
      String(Math.max(0, Number(body.annualMinAdvanceDays)))
    );
  }
  const sysCfg = getSystemSettings();
  const rules = {
    annualMinMonths: Math.max(0, Number(body.annualMinMonths !== undefined ? body.annualMinMonths : 0)),
    annualMinAdvanceDays: sysCfg.ANNUAL_LEAVE_MIN_ADVANCE_DAYS,
    personalMinMonths: Math.max(0, Number(body.personalMinMonths !== undefined ? body.personalMinMonths : 0)),
    sickMinMonths: Math.max(0, Number(body.sickMinMonths !== undefined ? body.sickMinMonths : 0)),
    personalQuota: Math.max(0, Number(body.personalQuota !== undefined ? body.personalQuota : 7)),
    sickQuota: Math.max(0, Number(body.sickQuota !== undefined ? body.sickQuota : 30)),
    annualQuota: Math.max(0, Number(body.annualQuota !== undefined ? body.annualQuota : 6))
  };
  PropertiesService.getScriptProperties().setProperty("LEAVE_RULES_JSON", JSON.stringify(rules));
  invalidateCache(["CACHE_SETTINGS"]);
  appendAuditLog_(auth, "UPDATE_LEAVE_RULES", "LEAVE_RULES_JSON", "", rules, "");
  return {
    status: "success",
    message: "บันทึกเงื่อนไขสิทธิ์การลาและโควตาเรียบร้อยแล้ว",
    leaveRules: rules
  };
}

function addDaysToIso(isoDate, daysToAdd) {
  const parts = String(isoDate || "").split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return "";
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + Number(daysToAdd || 0), 12, 0, 0);
  return Utilities.formatDate(dt, TIMEZONE, "yyyy-MM-dd");
}

function getAnnualQuotaByTenure(tenure, fallbackQuota) {
  const startIso = tenure && tenure.startDate ? String(tenure.startDate).trim() : "";
  if (!startIso) return Number(fallbackQuota || 1);
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  if (todayIso < addMonthsToIso(startIso, 6)) return 1;
  if (todayIso < addMonthsToIso(startIso, 12)) return 4;
  if (todayIso < addMonthsToIso(startIso, 24)) return 6;
  if (todayIso < addMonthsToIso(startIso, 36)) return 7;
  if (todayIso < addMonthsToIso(startIso, 60)) return 9;
  return 12;
}

function countWorkingDaysInYear(startIso, endIso, targetYear) {
  const yr = String(targetYear || Utilities.formatDate(new Date(), TIMEZONE, "yyyy"));
  const yearStart = yr + "-01-01";
  const yearEnd = yr + "-12-31";
  const sIso = String(startIso || "").trim();
  const eIso = String(endIso || "").trim();
  if (!sIso || !eIso || eIso < yearStart || sIso > yearEnd) return 0;

  const effStart = sIso < yearStart ? yearStart : sIso;
  const effEnd = eIso > yearEnd ? yearEnd : eIso;
  const sParts = effStart.split("-").map(Number);
  const eParts = effEnd.split("-").map(Number);
  if (sParts.length !== 3 || eParts.length !== 3) return 0;

  const cur = new Date(sParts[0], sParts[1] - 1, sParts[2], 12, 0, 0);
  const endDt = new Date(eParts[0], eParts[1] - 1, eParts[2], 12, 0, 0);
  if (isNaN(cur.getTime()) || isNaN(endDt.getTime()) || endDt < cur) return 0;

  const holidayMap = getHolidayDateMap();
  let workDays = 0;
  while (cur.getTime() <= endDt.getTime()) {
    const d = cur.getDay();
    const iso = Utilities.formatDate(cur, TIMEZONE, "yyyy-MM-dd");
    if (d !== 0 && d !== 6 && !holidayMap[iso]) workDays++;
    cur.setDate(cur.getDate() + 1);
  }
  return workDays;
}

function validateAnnualLeaveAdvanceNotice(startDateIso, minAdvanceDays) {
  const reqDays = Math.max(0, Number(minAdvanceDays !== undefined ? minAdvanceDays : 21));
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const minAllowedDateIso = addDaysToIso(todayIso, reqDays);

  const sParts = String(startDateIso || "").split("-").map(Number);
  const tParts = todayIso.split("-").map(Number);
  if (sParts.length !== 3 || tParts.length !== 3) {
    return { valid: false, diffDays: 0, minAdvanceDays: reqDays, minAllowedDateIso: minAllowedDateIso, message: "รูปแบบวันที่ไม่ถูกต้อง" };
  }

  const sDate = new Date(sParts[0], sParts[1] - 1, sParts[2], 12, 0, 0);
  const tDate = new Date(tParts[0], tParts[1] - 1, tParts[2], 12, 0, 0);
  const diffDays = Math.round((sDate.getTime() - tDate.getTime()) / (24 * 60 * 60 * 1000));

  if (diffDays < reqDays) {
    return {
      valid: false,
      diffDays: diffDays,
      minAdvanceDays: reqDays,
      minAllowedDateIso: minAllowedDateIso,
      todayIso: todayIso,
      message: "ลาพักร้อนต้องยื่นล่วงหน้าอย่างน้อย " + reqDays + " วัน (สามารถเลือกวันปกติได้ตั้งแต่วันที่ " + formatThaiShortDate(minAllowedDateIso) + " เป็นต้นไป) — หากจำเป็นเร่งด่วน กรุณาติ๊กเลือก 'ขออนุมัติเป็นกรณีพิเศษ' พร้อมระบุเหตุผล"
    };
  }

  return {
    valid: true,
    diffDays: diffDays,
    minAdvanceDays: reqDays,
    minAllowedDateIso: minAllowedDateIso,
    todayIso: todayIso
  };
}

function evaluateLeaveEligibility(emp, leaveRules) {
  const rules = leaveRules || getLeaveRules();
  const startDate = emp && emp.startDate ? String(emp.startDate).trim() : "";
  const tenure = calculateEmployeeTenure(startDate);
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");

  function checkType(requiredMonths) {
    const reqM = Math.max(0, Number(requiredMonths || 0));
    if (reqM <= 0) {
      return { eligible: true, requiredMonths: 0, unlockDate: "", reason: "ใช้สิทธิ์ได้ทันที" };
    }
    if (!startDate) {
      return {
        eligible: false,
        requiredMonths: reqM,
        unlockDate: "",
        reason: "ยังไม่ได้ระบุวันเริ่มงาน กรุณาติดต่อ HR เพื่อบันทึกวันเริ่มงาน"
      };
    }
    const unlockDate = addMonthsToIso(startDate, reqM);
    if (unlockDate && todayIso >= unlockDate) {
      return {
        eligible: true,
        requiredMonths: reqM,
        unlockDate: unlockDate,
        reason: "ครบกำหนดอายุงาน " + reqM + " เดือนแล้ว"
      };
    }
    return {
      eligible: false,
      requiredMonths: reqM,
      unlockDate: unlockDate,
      reason: "ต้องมีอายุงานครบ " + reqM + " เดือน (ปัจจุบัน " + tenure.label + (unlockDate ? " • ใช้สิทธิ์ได้วันที่ " + formatThaiShortDate(unlockDate) : "") + ")"
    };
  }

  return {
    tenure: tenure,
    rules: rules,
    eligibility: {
      "ลากิจ": checkType(rules.personalMinMonths),
      "ลาป่วย": checkType(rules.sickMinMonths),
      "ลาพักร้อน": checkType(rules.annualMinMonths)
    }
  };
}

function handleUnbindEmployee(body, auth) {
  const empId = String(body.empId || "").trim().toUpperCase();
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงาน" };

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1]).trim().toUpperCase() === empId) {
        if (getRoleTier_(rows[i][4]) === "SUPER_ADMIN" && (!auth || auth.roleTier !== "SUPER_ADMIN")) {
          return { status: "error", code: "FORBIDDEN", message: "เฉพาะ Super Admin เท่านั้นที่ปลดการผูก LINE ของ Super Admin ได้" };
        }
        const oldUid = String(rows[i][0] || "").trim();
        sheet.getRange(i + 1, 1).setValue("");
        invalidateCache(["CACHE_EMPLOYEES"]);
        invalidateUserInfoCache_(oldUid);
        appendAuditLog_(auth, "UNBIND_EMPLOYEE", empId, { hadLine: Boolean(oldUid) }, { hadLine: false }, String(body.reason || ""));
        return { status: "success", message: "รีเซ็ตการผูก LINE ของรหัส " + empId + " เรียบร้อยแล้ว" };
      }
    }

    return { status: "error", message: "ไม่พบรหัสพนักงาน " + empId };
  });
}

function handleDeleteEmployee(body, auth) {
  const empId = String(body.empId || "").trim().toUpperCase();
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงานที่ต้องการลบ" };

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1]).trim().toUpperCase() === empId) {
        const oldUid = String(rows[i][0] || "").trim();
        const oldName = String(rows[i][2] || "").trim();
        const oldRole = String(rows[i][4] || "").trim();
        sheet.deleteRow(i + 1);
        invalidateCache(["CACHE_EMPLOYEES"]);
        invalidateUserInfoCache_(oldUid);
        appendAuditLog_(auth, "DELETE_EMPLOYEE", empId, { name: oldName, role: oldRole }, "", String(body.reason || ""));
        return { status: "success", message: "ลบข้อมูลพนักงาน " + empId + " เรียบร้อยแล้ว" };
      }
    }

    return { status: "error", message: "ไม่พบรหัสพนักงาน " + empId };
  });
}

// ============================================================================
// 2. ระบบลงเวลา 3 รูปแบบ (Office / On Location / WFH) & Smart Messaging (Section 04 & 05)
// ============================================================================

function normalizeWorkType_(wt) {
  const s = String(wt || "Office").trim();
  if (s === "OnLocation" || s.toLowerCase() === "on location" || s.toLowerCase() === "onlocation") {
    return "On Location";
  }
  return s || "Office";
}

function handleGenerateQR(branch, clientToken, workType, projectName, projStart) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet("QR_Tokens", QR_TOKENS_HEADERS);
    const branchName = String(branch || "Office").trim();
    const wType = normalizeWorkType_(workType);
    const pName = String(projectName || branchName).trim();
    const pStart = String(projStart || "").trim();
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

    sheet.appendRow([token, expireTime.toISOString(), branchName, wType, pName, pStart, "", ""]);
    return {
      status: "success",
      token: token,
      branch: branchName,
      workType: wType,
      projectName: pName,
      projStart: pStart,
      expireTime: expireTime.toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

function getDynamicTokenInfo(token) {
  if (!token) return { valid: true };
  const sheet = getOrCreateSheet("QR_Tokens", QR_TOKENS_HEADERS);
  const rows = sheet.getDataRange().getValues();
  const now = new Date();

  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === String(token).trim()) {
      const exp = new Date(rows[i][1]);
      if (!isNaN(exp.getTime()) && exp.getTime() >= now.getTime()) {
        return {
          valid: true,
          token: String(rows[i][0]).trim(),
          branch: String(rows[i][2] || "").trim(),
          workType: normalizeWorkType_(rows[i][3] || "Office"),
          projectName: String(rows[i][4] || rows[i][2] || "").trim(),
          projStart: formatSheetTime(rows[i][5] || "").slice(0, 5) || String(rows[i][5] || "").trim(),
          createdBy: String(rows[i][6] || "").trim(),
          gps: String(rows[i][7] || "").trim()
        };
      }
      return { valid: false };
    }
  }
  return { valid: false };
}

function validateDynamicToken(token) {
  return getDynamicTokenInfo(token).valid;
}

/**
 * คำนวณนาทีที่มาสายจากเวลาเริ่มงาน (ปกติ 10:00 น. หรือตามเวลานัดของกองถ่าย) เมื่อเกินเวลาผ่อนผัน 15 นาที (Section 5.3)
 */
function calcLateMinutes(timeStr, customStartStr) {
  const startBase = (customStartStr && customStartStr.length >= 5) ? customStartStr.slice(0, 5) : "10:00";
  const startParts = startBase.split(":");
  const startTotalMins = parseInt(startParts[0], 10) * 60 + parseInt(startParts[1], 10);
  const graceTotalMins = startTotalMins + 15; // ระยะเวลาผ่อนผัน 15 นาที

  if (!timeStr) return 0;
  const parts = timeStr.split(":");
  if (parts.length < 2) return 0;
  const currentMins = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);

  if (currentMins <= graceTotalMins) return 0;
  return Math.max(0, currentMins - startTotalMins);
}

/**
 * สร้างข้อความตอบกลับอัตโนมัติ (Smart Messaging System - Section 05)
 * ตรงตามข้อความตัวอย่างใน MESATI_Smart_HR_Requirements.md ทุกตัวอักษร
 */
function buildSmartAttendanceMessage(type, timeStr, statsAfterRecord, missingCheckin, projStart) {
  const shortTime = timeStr.slice(0, 5).replace(":", ".");
  const lateMins = calcLateMinutes(timeStr, projStart);

  if (type === "เข้างาน") {
    if (lateMins === 0 && timeStr < SCHEDULE_RULES.EARLY_BIRD_BEFORE) {
      // 5.1 Early Bird — ก่อน 09.30 น.
      return "Early Bird! ☀️\n\nเช็กอินสำเร็จ\n" + shortTime + " น.\nขอบคุณที่เริ่มต้นวันแต่เช้า ขอให้วันนี้ทุกอย่างราบรื่นและเต็มไปด้วยไอเดียดี ๆ นะ";
    }
    if (lateMins === 0) {
      // 5.2 Normal Check-in — 09.30–10.15 น. (หรือภายในเวลาผ่อนผันของกองถ่าย)
      return "Good Morning! 😊\n\nเช็กอินสำเร็จ\n" + shortTime + " น.\nขอให้เป็นอีกหนึ่งวันที่ดีของการทำงานนะ";
    }
    // 5.3 Late Check-in — หลัง 10.15 น.
    return "Check-in Successful\n\nเช็กอินสำเร็จ\n" + shortTime + " น.\nวันนี้คุณมาสาย " + lateMins + " นาที เป็นการมาสายครั้งที่ " + statsAfterRecord.lateCount + " ของเดือนนี้ พรุ่งนี้มาเริ่มต้นวันให้ทันเวลากันนะ";
  }

  // 6.2 กรณีเช็กเอาต์แต่ลืมเช็กอิน
  if (missingCheckin) {
    return "Check-out Successful\n\nเช็กเอาต์สำเร็จ\n" + shortTime + " น.\nแต่วันนี้เราไม่พบข้อมูลการเช็กอินของคุณ ลืมเช็กอินหรือเปล่า?";
  }

  if (timeStr < SCHEDULE_RULES.EARLY_OUT_BEFORE && timeStr >= "03:00:00") {
    // 5.4 Early Check-out — ก่อน 18.00 น.
    return "Early Check-out\n\nเช็กเอาต์สำเร็จ\n" + shortTime + " น.\nวันนี้คุณออกงานก่อนเวลาปกติ ระบบบันทึกข้อมูลเรียบร้อยแล้วนะ";
  }
  if (timeStr >= SCHEDULE_RULES.EXTRA_EFFORT_FROM || timeStr < "03:00:00") {
    // 5.6 Extra Effort — หลัง 19.00 น. หรือหลังเที่ยงคืนถึง 02.59 น.
    return "Thank You for Going the Extra Mile! 💛\n\nเช็กเอาต์สำเร็จ\n" + shortTime + " น.\nขอบคุณสำหรับความทุ่มเทเป็นพิเศษในวันนี้ ทุกความตั้งใจของคุณมีความหมายกับเรา\n\nExtra Effort เดือนนี้ : " + statsAfterRecord.extraEffortCount + " ครั้ง";
  }
  // 5.5 Normal Check-out — 18.00–19.00 น.
  return "Great Work Today! 👋\n\nเช็กเอาต์สำเร็จ\n" + shortTime + " น.\nขอบคุณสำหรับความตั้งใจในวันนี้ พักผ่อนให้เต็มที่ แล้วเจอกันใหม่นะ";
}

/**
 * สร้างการ์ด Smart Card (Flex Message) หลัง Check-in / Check-out ทั้ง 6 ช่วงเวลา ตรงตามภาพบรีฟทุกประการ:
 * 1. Early Bird! ☀️ (< 09.30 น.)
 * 2. Good Morning! 😊 (09.30 - 10.15 น.)
 * 3. Check-in Successful (> 10.15 น. มาสาย)
 * 4. Early Check-out (< 18.00 น.)
 * 5. Great Work Today! 👋 (18.00 - 19.00 น.)
 * 6. Thank You for Going the Extra Mile! 💛 (>= 19.00 น. หรือ 00.00 - 02.59 น. พร้อมแถวสรุป Extra Effort เดือนนี้ X ครั้ง)
 */
function buildSmartAttendanceFlexCard(type, timeStr, statsAfterRecord, missingCheckin, projStart) {
  const shortTime = timeStr.slice(0, 5).replace(":", ".");
  const lateMins = calcLateMinutes(timeStr, projStart);
  const stats = statsAfterRecord || { lateCount: 1, extraEffortCount: 1 };

  let headerTitle = "";
  let statusLabel = "";
  let bodyMessage = "";
  let isExtraEffort = false;

  if (type === "เข้างาน") {
    statusLabel = "เช็กอินสำเร็จ";
    if (lateMins === 0 && timeStr < SCHEDULE_RULES.EARLY_BIRD_BEFORE) {
      headerTitle = "Early Bird! ☀️";
      bodyMessage = "ขอบคุณที่เริ่มต้นวันแต่เช้า ขอให้วันนี้ทุกอย่างราบรื่นและเต็มไปด้วยไอเดียดี ๆ นะ";
    } else if (lateMins === 0) {
      headerTitle = "Good Morning! 😊";
      bodyMessage = "ขอให้เป็นอีกหนึ่งวันที่ดีของการทำงานนะ";
    } else {
      headerTitle = "Check-in Successful";
      bodyMessage = "วันนี้คุณมาสาย " + lateMins + " นาที เป็นการมาสายครั้งที่ " + (stats.lateCount || 1) + " ของเดือนนี้ พรุ่งนี้มาเริ่มต้นวันให้ทันเวลากันนะ";
    }
  } else {
    statusLabel = "เช็กเอาต์สำเร็จ";
    if (missingCheckin) {
      headerTitle = "Check-out Successful";
      bodyMessage = "แต่วันนี้เราไม่พบข้อมูลการเช็กอินของคุณ ลืมเช็กอินหรือเปล่า?";
    } else if (timeStr < SCHEDULE_RULES.EARLY_OUT_BEFORE && timeStr >= "03:00:00") {
      headerTitle = "Early Check-out";
      bodyMessage = "วันนี้คุณออกงานก่อนเวลาปกติ ระบบบันทึกข้อมูลเรียบร้อยแล้วนะ";
    } else if (timeStr >= SCHEDULE_RULES.EXTRA_EFFORT_FROM || timeStr < "03:00:00") {
      headerTitle = "Thank You for Going the Extra Mile! 💛";
      bodyMessage = "ขอบคุณสำหรับความทุ่มเทเป็นพิเศษในวันนี้ ทุกความตั้งใจของคุณมีความหมายกับเรา";
      isExtraEffort = true;
    } else {
      headerTitle = "Great Work Today! 👋";
      bodyMessage = "ขอบคุณสำหรับความตั้งใจในวันนี้ พักผ่อนให้เต็มที่ แล้วเจอกันใหม่นะ";
    }
  }

  const contents = [
    {
      type: "text",
      text: headerTitle,
      weight: "bold",
      size: "md",
      color: "#0F172A",
      wrap: true
    },
    {
      type: "separator",
      color: "#E2E8F0"
    },
    {
      type: "box",
      layout: "vertical",
      spacing: "xs",
      contents: [
        {
          type: "text",
          text: statusLabel,
          size: "xs",
          color: "#64748B"
        },
        {
          type: "text",
          text: shortTime + " น.",
          size: "xl",
          weight: "bold",
          color: "#0F172A"
        },
        {
          type: "text",
          text: bodyMessage,
          size: "xs",
          color: "#0F172A",
          wrap: true
        }
      ]
    }
  ];

  if (isExtraEffort) {
    contents.push(
      {
        type: "separator",
        color: "#E2E8F0"
      },
      {
        type: "box",
        layout: "horizontal",
        alignItems: "center",
        contents: [
          {
            type: "text",
            text: "Extra Effort เดือนนี้",
            size: "xs",
            color: "#0F172A",
            flex: 3
          },
          {
            type: "text",
            text: (stats.extraEffortCount || 1) + " ครั้ง",
            size: "md",
            weight: "bold",
            color: "#0F172A",
            align: "end",
            flex: 2
          }
        ]
      }
    );
  }

  return {
    type: "flex",
    altText: headerTitle + " — " + statusLabel + " " + shortTime + " น.",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: contents
      }
    }
  };
}

function handleCheckin(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "ไม่พบข้อมูลพนักงาน กรุณาลงทะเบียนก่อน" };
  }

  const isTrustedInternal = body._internalTrusted === true;
  const skipGps = isTrustedInternal && body.skipGpsRequired === true;
  const fromWebhook = isTrustedInternal && body.fromWebhook === true;

  const type = String(body.type || "เข้างาน").trim() === "ออกงาน" ? "ออกงาน" : "เข้างาน";
  let workType = normalizeWorkType_(body.workType || "Office");
  let branch = String(body.branch || "Office").trim();
  const token = body.token ? String(body.token).trim() : "";
  // Never trust client-supplied projStart; only derive from verified QR token
  let projStart = "";

  const userLat = parseFloat(body.lat);
  const userLng = parseFloat(body.lng);
  if (!skipGps && (isNaN(userLat) || isNaN(userLng))) {
    return {
      status: "error",
      message: "กรุณาเปิด GPS และอนุญาตการเข้าถึงตำแหน่ง (Location) ก่อนกด" + type
    };
  }

  const idem = (!isTrustedInternal)
    ? checkAndMarkIdempotency_("checkin:" + emp.empId + ":" + type, body.clientRequestId)
    : { duplicate: false, key: "" };
  if (idem.duplicate) return idem.response;

  let tokenInfo = null;
  if (token) {
    tokenInfo = getDynamicTokenInfo(token);
    if (!tokenInfo.valid) {
      clearIdempotencyKey_(idem.key);
      return { status: "error", message: "รหัส QR Code หมดอายุแล้ว กรุณาสแกนใหม่อีกครั้งที่หน้าจอ" };
    }
    if (tokenInfo.workType === "On Location") {
      workType = "On Location";
      if (tokenInfo.projectName) branch = tokenInfo.projectName;
      if (tokenInfo.projStart) projStart = tokenInfo.projStart;
    }
  }

  const now = new Date();
  const biz = getBusinessDateAndYearMonth(now);
  const dateStr = biz.businessDateSlash;
  const businessDateIso = biz.businessDateIso;
  const timeStr = biz.timeStr;

  // Enforce WFH pre-approval rule for Check-in (exempt HR / Admin / Super Admin and scheduled Hybrid WFH days)
  if (workType === "WFH" && type === "เข้างาน") {
    const props = PropertiesService.getScriptProperties();
    const wfhProp = props.getProperty("WFH_REQUIRE_APPROVAL");
    const requireApproval = (wfhProp === null || wfhProp === "") ? true : String(wfhProp).toLowerCase() === "true";
    const isHybridToday = Boolean(isCompanyHybridWfhToday_(businessDateIso));
    if (requireApproval && !isHybridToday && !isEmployeeAdminRole_(emp.role) && !hasApprovedWfhToday_(emp.empId, businessDateIso)) {
      clearIdempotencyKey_(idem.key);
      return {
        status: "error",
        code: "WFH_NOT_APPROVED",
        message: "คุณยังไม่มีคำขอ WFH ที่ได้รับอนุมัติสำหรับวันนี้ กรุณายื่นขออนุญาต WFH และรอหัวหน้าอนุมัติก่อนเช็กอินครับ"
      };
    }
  }

  let distanceMeters = null;
  if (workType === "On Location" && tokenInfo && tokenInfo.gps && !isNaN(userLat) && !isNaN(userLng)) {
    const gpsParts = String(tokenInfo.gps).split(",");
    const leaderLat = parseFloat(gpsParts[0]);
    const leaderLng = parseFloat(gpsParts[1]);
    if (!isNaN(leaderLat) && !isNaN(leaderLng)) {
      distanceMeters = calculateDistanceMeters(userLat, userLng, leaderLat, leaderLng);
      if (distanceMeters > LOCATION_QR_MAX_RADIUS_METERS) {
        clearIdempotencyKey_(idem.key);
        return {
          status: "error",
          message: "ไม่อนุญาตให้" + type + "นอกพื้นที่กองถ่าย! คุณอยู่ห่างจากเครื่องหัวหน้ากอง " + distanceMeters + " เมตร (กำหนดไม่เกิน " + LOCATION_QR_MAX_RADIUS_METERS + " เมตร)"
        };
      }
    }
  } else if (workType === "Office" && !isNaN(userLat) && !isNaN(userLng)) {
    const geofence = getBranchGeofence(branch);
    if (geofence && geofence.enabled && geofence.lat && geofence.lng) {
      distanceMeters = calculateDistanceMeters(userLat, userLng, geofence.lat, geofence.lng);
      if (distanceMeters > geofence.radius) {
        clearIdempotencyKey_(idem.key);
        return {
          status: "error",
          message: "ไม่อนุญาตให้" + type + "นอกพื้นที่! คุณอยู่ห่างจากจุดเช็กอิน " + distanceMeters + " เมตร (กำหนดไม่เกิน " + geofence.radius + " เมตร)"
        };
      }
    }
  }

  const gpsStr = (!isNaN(userLat) && !isNaN(userLng)) ? (userLat.toFixed(6) + "," + userLng.toFixed(6)) : "-";
  const extraLocNote = body.locationNote ? (" | " + sanitizeSheetCell_(String(body.locationNote).trim().slice(0, 160))) : "";
  const prevBizAtt = (type === "ออกงาน") ? getEmployeeBusinessDayAttendance_(emp.empId, businessDateIso) : { hasCheckIn: false };

  const upsertMode = (type === "ออกงาน") ? "CHECK_OUT" : "CHECK_IN";
  const upsertRes = upsertMonthlyLogEvent({
    businessDateIso: businessDateIso,
    empId: emp.empId,
    name: emp.name,
    mode: upsertMode,
    workType: workType,
    projectName: branch,
    branch: branch,
    timeStr: timeStr,
    projStart: projStart,
    locationNote: (gpsStr !== "-" ? ("GPS: " + gpsStr) : "") + extraLocNote
  });

  if (upsertRes.status === "duplicate") {
    clearIdempotencyKey_(idem.key);
    return { status: "error", message: "วันนี้คุณได้บันทึก '" + type + "' ไปแล้วเมื่อเวลา " + upsertRes.existingTime + " น." };
  }
  if (upsertRes.status === "error") {
    clearIdempotencyKey_(idem.key);
    return upsertRes;
  }

  withScriptLock_(function () {
    const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
    logSheet.appendRow([now, "'" + dateStr, "'" + timeStr, emp.empId, sanitizeSheetCell_(emp.name), type, sanitizeSheetCell_(branch), gpsStr, workType]);
  });

  const missingCheckin = (type === "ออกงาน" && !prevBizAtt.hasCheckIn);
  invalidateUserInfoCache_(emp.userId);

  const updatedStats = getEmployeeMonthlyStats(emp.empId, biz.yearMonth);
  const smartMessage = buildSmartAttendanceMessage(type, timeStr, updatedStats, missingCheckin, projStart);
  const smartFlexCard = buildSmartAttendanceFlexCard(type, timeStr, updatedStats, missingCheckin, projStart);

  if (emp.userId && !fromWebhook) {
    sendLinePushMessage(emp.userId, [smartFlexCard]);
  }

  const responseObj = {
    status: "success",
    message: "บันทึก" + type + "สำเร็จ (" + emp.name + ")",
    smartMessage: smartMessage,
    flexMessage: smartFlexCard,
    stats: updatedStats,
    missingCheckin: missingCheckin,
    date: dateStr,
    businessDate: businessDateIso,
    time: timeStr,
    projStart: projStart,
    distance: distanceMeters
  };
  saveIdempotencyResult_(idem.key, responseObj);
  return responseObj;
}

function getEmployeeMonthlyStats(empId, yearMonthOpt) {
  const biz = getBusinessDateAndYearMonth(new Date());
  const ym = (yearMonthOpt && /^\d{4}-\d{2}$/.test(String(yearMonthOpt).trim()))
    ? String(yearMonthOpt).trim()
    : biz.yearMonth;
  const cleanEmpUpper = String(empId || "").trim().toUpperCase();
  const sumSheet = getOrCreateSheet("Monthly_Summary", MONTHLY_SUMMARY_HEADERS);
  const sRows = sumSheet.getDataRange().getValues();

  let summaryStats = null;
  for (let i = 1; i < sRows.length; i++) {
    if (String(sRows[i][0] || "").trim() === ym && String(sRows[i][1] || "").trim().toUpperCase() === cleanEmpUpper) {
      summaryStats = {
        yearMonth: ym,
        totalDays: Number(sRows[i][2] || 0),
        earlyBirdCount: Number(sRows[i][3] || 0),
        lateCount: Number(sRows[i][4] || 0),
        lateMinutes: Number(sRows[i][5] || 0),
        extraEffortCount: Number(sRows[i][6] || 0),
        missingCheckinCount: Number(sRows[i][7] || 0),
        missingCheckoutCount: Number(sRows[i][8] || 0)
      };
      break;
    }
  }

  if (!summaryStats) {
    summaryStats = recalculateMonthlySummary(empId, ym) || {
      yearMonth: ym, totalDays: 0, earlyBirdCount: 0, lateCount: 0, lateMinutes: 0, extraEffortCount: 0, missingCheckinCount: 0, missingCheckoutCount: 0
    };
  }

  // Read recent logs from Logs_YYYY_MM (no 300-row tail truncation!)
  const empLogs = [];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const mSheet = ss.getSheetByName("Logs_" + ym.replace("-", "_"));
  if (mSheet && mSheet.getLastRow() > 1) {
    const mRows = mSheet.getDataRange().getValues();
    for (let i = mRows.length - 1; i >= 1 && empLogs.length < 10; i--) {
      if (String(mRows[i][1] || "").trim().toUpperCase() !== cleanEmpUpper) continue;
      const bDate = formatSheetDateISO(mRows[i][0]);
      const parts = bDate.split("-");
      const dispDate = parts.length === 3 ? (parts[2] + "/" + parts[1] + "/" + parts[0]) : bDate;
      const wt = normalizeWorkType_(mRows[i][3] || "Office");
      const proj = String(mRows[i][4] || "").trim();
      const cIn = formatSheetTime(mRows[i][5]);
      const cOut = formatSheetTime(mRows[i][6]);
      if (cOut && empLogs.length < 5) {
        empLogs.push({ date: dispDate, businessDate: bDate, time: cOut, type: "ออกงาน", branch: proj, workType: wt });
      }
      if (cIn && empLogs.length < 5) {
        empLogs.push({ date: dispDate, businessDate: bDate, time: cIn, type: "เข้างาน", branch: proj, workType: wt });
      }
      if (!cIn && !cOut && String(mRows[i][7] || "").trim() === "Leave" && empLogs.length < 5) {
        empLogs.push({ date: dispDate, businessDate: bDate, time: "-", type: "ลางาน", branch: proj, workType: "Leave" });
      }
    }
  }

  summaryStats.recentLogs = empLogs.slice(0, 5);
  return summaryStats;
}

// ============================================================================
// 3. ระบบแจ้งแก้ไขเวลาทำงาน / ลืมลงเวลา / ขออนุญาต WFH (Section 06)
// ============================================================================

function handleGetCorrections(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return { status: "unregistered" };

  const cacheKey = "CACHE_CORRECTIONS_" + uid;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached !== null) return JSON.parse(cached);
  } catch (e) {}

  const emp = findEmployeeByUserId(uid);
  if (!emp) return { status: "unregistered" };
  if (!isActiveEmployee_(emp)) return { status: "inactive", message: "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" };

  const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);
  const rows = sheet.getDataRange().getValues();
  const list = [];
  const biz = getBusinessDateAndYearMonth(new Date());
  const empUpper = String(emp.empId || "").trim().toUpperCase();
  let wfhApprovedToday = false;

  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][1]).trim().toUpperCase() !== empUpper) continue;
    const reqType = String(rows[i][3]).trim();
    const tDate = formatSheetDateISO(rows[i][4]);
    const wType = String(rows[i][6] || "Office").trim();
    const st = String(rows[i][8] || "Pending").trim();
    if (tDate === biz.businessDateIso && (reqType.indexOf("WFH") !== -1 || wType.toUpperCase() === "WFH") && (st === "Approved" || st === "อนุมัติ")) {
      wfhApprovedToday = true;
    }
    list.push({
      reqId: String(rows[i][0]).trim(),
      reqType: reqType,
      targetDate: tDate,
      targetTime: formatSheetTime(rows[i][5]),
      workType: wType,
      reason: String(rows[i][7] || "").trim(),
      status: st,
      createdAt: String(rows[i][9] || "").trim(),
      approvedBy: String(rows[i][10] || "").trim()
    });
  }

  const props = PropertiesService.getScriptProperties();
  const wfhProp = props.getProperty("WFH_REQUIRE_APPROVAL");
  const wfhRequireApproval = (wfhProp === null || wfhProp === "") ? true : String(wfhProp).toLowerCase() === "true";

  const result = {
    status: "success",
    emp: {
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: emp.displayName || emp.name,
      role: emp.role,
      department: emp.department || "General"
    },
    businessDate: biz.businessDateIso,
    wfhRequireApproval: wfhRequireApproval,
    wfhApprovedToday: wfhApprovedToday || isEmployeeAdminRole_(emp.role),
    todayAttendance: getEmployeeBusinessDayAttendance_(emp.empId, biz.businessDateIso),
    corrections: list
  };

  try {
    const jsonStr = JSON.stringify(result);
    if (Utilities.newBlob(jsonStr).getBytes().length < 95000) {
      CacheService.getScriptCache().put(cacheKey, jsonStr, 120);
    }
  } catch (e) {}

  return result;
}

function formatThaiShortDate(isoStr) {
  const shortMonths = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const parts = String(isoStr || "").split("-");
  if (parts.length !== 3) return String(isoStr || "-");
  const y = parseInt(parts[0], 10) + 543;
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d) || !shortMonths[m]) return String(isoStr || "-");
  return d + " " + shortMonths[m] + " " + y;
}

/**
 * แปลงวันที่ ISO (yyyy-MM-dd) เป็นรูปแบบภาษาไทย เช่น "4 ธันวาคม 2569"
 */
function formatThaiFullDate(startIso, endIso) {
  function toThai(isoStr) {
    const parts = String(isoStr || "").split("-");
    if (parts.length !== 3) return String(isoStr || "-");
    const y = parseInt(parts[0], 10) + 543;
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    if (isNaN(y) || isNaN(m) || isNaN(d) || !THAI_MONTHS[m]) return String(isoStr || "-");
    return d + " " + THAI_MONTHS[m] + " " + y;
  }
  if (!endIso || startIso === endIso) return toThai(startIso);
  return toThai(startIso) + " - " + toThai(endIso);
}

/**
 * สร้างโครงสร้างการ์ด Flex Message มาตรฐานเดียวกับภาพบรีฟทั้ง 3 สถานะ:
 * - Pending: ป้ายมุมขวาบนสีส้ม "Pending" + ปุ่ม "อนุมัติ" (สีเขียว) และ "ไม่อนุมัติ" (กรอบแดง)
 * - Approved: ป้ายมุมขวาบนสีเขียว "อนุมัติแล้ว" + ปุ่ม "อนุมัติ" และ "ไม่อนุมัติ" สีเทา (กดซ้ำไม่ได้)
 * - Rejected: ป้ายมุมขวาบนสีแดง "ไม่อนุมัติ" + ปุ่ม "อนุมัติ" และ "ไม่อนุมัติ" สีเทา (กดซ้ำไม่ได้)
 */
function buildStandardApprovalFlexBubble(titleText, status, detailRows, approvePostbackData, rejectPostbackData) {
  let badgeText = "Pending";
  let badgeBg = "#FEF3C7";
  let badgeColor = "#B45309";

  const stLower = String(status || "Pending").toLowerCase();
  const isPending = (stLower === "pending" || stLower === "รออนุมัติ" || stLower === "cancelrequested");

  if (stLower === "approved" || stLower === "อนุมัติ" || stLower === "อนุมัติแล้ว") {
    badgeText = "อนุมัติแล้ว";
    badgeBg = "#DCFCE7";
    badgeColor = "#15803D";
  } else if (stLower === "rejected" || stLower === "ไม่อนุมัติ") {
    badgeText = "ไม่อนุมัติ";
    badgeBg = "#FEE2E2";
    badgeColor = "#DC2626";
  } else if (stLower === "cancelled" || stLower === "ยกเลิก") {
    badgeText = "ยกเลิกแล้ว";
    badgeBg = "#F1F5F9";
    badgeColor = "#64748B";
  }

  const rowContents = detailRows.map(function(r) {
    return {
      type: "box",
      layout: "horizontal",
      contents: [
        { type: "text", text: String(r.label || "-"), size: "sm", color: "#64748B", flex: 4 },
        { type: "text", text: String(r.value || "-"), size: "sm", color: "#0F172A", weight: "bold", align: "end", flex: 6, wrap: true }
      ]
    };
  });

  // ปุ่มด้านล่าง: ถ้า Pending ให้แสดงปุ่มเขียว + กรอบแดงกดได้จริง, ถ้าอนุมัติ/ไม่อนุมัติแล้ว ให้แสดงปุ่มสีเทาตามภาพที่ 2 และ 3
  const footerButtons = isPending
    ? [
        {
          type: "box",
          layout: "vertical",
          flex: 1,
          backgroundColor: "#009944",
          cornerRadius: "24px",
          paddingAll: "12px",
          action: {
            type: "postback",
            label: "อนุมัติ",
            data: approvePostbackData
          },
          contents: [
            { type: "text", text: "อนุมัติ", color: "#FFFFFF", size: "sm", weight: "bold", align: "center" }
          ]
        },
        {
          type: "box",
          layout: "vertical",
          flex: 1,
          backgroundColor: "#FFFFFF",
          borderColor: "#EF4444",
          borderWidth: "1px",
          cornerRadius: "24px",
          paddingAll: "12px",
          action: {
            type: "postback",
            label: "ไม่อนุมัติ",
            data: rejectPostbackData
          },
          contents: [
            { type: "text", text: "ไม่อนุมัติ", color: "#EF4444", size: "sm", weight: "bold", align: "center" }
          ]
        }
      ]
    : [
        {
          type: "box",
          layout: "vertical",
          flex: 1,
          backgroundColor: "#F1F5F9",
          cornerRadius: "24px",
          paddingAll: "12px",
          contents: [
            { type: "text", text: "อนุมัติ", color: "#64748B", size: "sm", weight: "bold", align: "center" }
          ]
        },
        {
          type: "box",
          layout: "vertical",
          flex: 1,
          backgroundColor: "#FFFFFF",
          borderColor: "#E2E8F0",
          borderWidth: "1px",
          cornerRadius: "24px",
          paddingAll: "12px",
          contents: [
            { type: "text", text: "ไม่อนุมัติ", color: "#64748B", size: "sm", weight: "bold", align: "center" }
          ]
        }
      ];

  let requesterHint = "";
  let reqIdHint = "";
  detailRows.forEach(function(r) {
    if (r.label === "พนักงาน" && r.value) requesterHint = String(r.value);
    if (r.label === "เลขที่คำขอ" && r.value) reqIdHint = String(r.value);
  });
  const altParts = [titleText];
  if (requesterHint) altParts.push(requesterHint);
  if (reqIdHint) altParts.push(reqIdHint);

  return {
    type: "flex",
    altText: altParts.join(" • ") + " (" + badgeText + ")",
    contents: {
      type: "bubble",
      size: "giga",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "lg",
        contents: [
          // Header Row: Icon + Title on left, Status Pill on right
          {
            type: "box",
            layout: "horizontal",
            alignItems: "center",
            contents: [
              {
                type: "text",
                text: "📋 " + titleText,
                weight: "bold",
                size: "md",
                color: "#0F172A",
                flex: 7,
                wrap: true
              },
              {
                type: "box",
                layout: "vertical",
                backgroundColor: badgeBg,
                cornerRadius: "14px",
                paddingTop: "4px",
                paddingBottom: "4px",
                paddingStart: "12px",
                paddingEnd: "12px",
                flex: 0,
                contents: [
                  {
                    type: "text",
                    text: badgeText,
                    color: badgeColor,
                    size: "xs",
                    weight: "bold",
                    align: "center"
                  }
                ]
              }
            ]
          },
          { type: "separator", color: "#E2E8F0" },
          // Details List
          {
            type: "box",
            layout: "vertical",
            spacing: "md",
            contents: rowContents
          },
          { type: "separator", color: "#E2E8F0" },
          // Bottom Buttons Row
          {
            type: "box",
            layout: "horizontal",
            spacing: "md",
            contents: footerButtons
          }
        ]
      }
    }
  };
}

/**
 * สร้างเลขที่คำขอเฉพาะตัว (Unique Request ID) สำหรับพนักงานแต่ละคน เพื่อไม่ให้ชนกันแม้ส่งคำขอพร้อมกันหลายคน
 */
function generateUniqueRequestId(prefix, empId) {
  const cleanEmp = String(empId || "EMP").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const ts = Utilities.formatDate(new Date(), TIMEZONE, "yyMMddHHmmss");
  const rand = Utilities.getUuid().replace(/-/g, "").substring(0, 4).toUpperCase();
  return String(prefix || "REQ") + "-" + cleanEmp + "-" + ts + "-" + rand;
}

/**
 * บันทึกหรืออัปเดตคำขอลงในชีต `Requests` (ReqID | UserID | EmpID | EmpName | Type | Detail | Status)
 */
function upsertUnifiedRequestRow(reqId, userId, empId, empName, type, detail, status, isNew) {
  const reqSheet = getOrCreateSheet("Requests", ["ReqID", "UserID", "EmpID", "EmpName", "Type", "Detail", "Status"]);
  if (isNew) {
    reqSheet.appendRow([reqId, userId || "", empId || "", empName || "", type || "", detail || "", status || "Pending"]);
    return;
  }
  const rows = reqSheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(reqId).trim()) {
      reqSheet.getRange(i + 1, 7).setValue(status);
      return;
    }
  }
  reqSheet.appendRow([reqId, userId || "", empId || "", empName || "", type || "", detail || "", status || "Pending"]);
}

function updateUnifiedRequestStatus(reqId, newStatus, approvedBy) {
  const reqSheet = getOrCreateSheet("Requests", ["ReqID", "UserID", "EmpID", "EmpName", "Type", "Detail", "Status", "Approved_By"]);
  const rows = reqSheet.getDataRange().getValues();
  const targetId = String(reqId).trim();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === targetId) {
      if (approvedBy) {
        reqSheet.getRange(i + 1, 7, 1, 2).setValues([[newStatus, String(approvedBy).trim()]]);
      } else {
        reqSheet.getRange(i + 1, 7).setValue(newStatus);
      }
      return {
        reqId: String(rows[i][0]).trim(),
        userId: String(rows[i][1]).trim(),
        empId: String(rows[i][2]).trim(),
        empName: String(rows[i][3]).trim(),
        type: String(rows[i][4]).trim(),
        detail: String(rows[i][5]).trim(),
        status: newStatus,
        approvedBy: approvedBy || String(rows[i][7] || "").trim()
      };
    }
  }
  return null;
}

function handleSubmitUnifiedRequest(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "กรุณาลงทะเบียนพนักงานก่อนส่งคำร้อง" };
  }

  const idem = checkAndMarkIdempotency_("submitRequest:" + emp.empId, body.clientRequestId);
  if (idem.duplicate) return idem.response;

  const reqType = String(body.type || body.reqType || "คำขอทั่วไป").trim();
  const detail = String(body.detail || body.reason || "-").trim();
  const empId = emp.empId;
  const empName = emp.name;
  const userId = emp.userId;

  let reqId = "";
  const lockRes = withScriptLock_(function () {
    reqId = generateUniqueRequestId("REQ", empId);
    upsertUnifiedRequestRow(reqId, userId, empId, sanitizeSheetCell_(empName), sanitizeSheetCell_(reqType), sanitizeSheetCell_(detail), "Pending", true);
    return { ok: true };
  });
  if (lockRes && lockRes.status === "error") {
    clearIdempotencyKey_(idem.key);
    return lockRes;
  }

  const flexCard = buildCorrectionApprovalFlexCard({
    reqId: reqId,
    empId: empId,
    name: empName,
    nickname: emp.nickname || "",
    department: emp.department || "Production",
    reqType: reqType,
    targetDate: Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd"),
    targetTime: Utilities.formatDate(new Date(), TIMEZONE, "HH:mm"),
    workType: "Office",
    reason: detail,
    status: "Pending"
  });

  const adminIds = getAdminLineUserIds();
  const notifiedAdmins = sendLineMulticastMessage(adminIds, [flexCard]);

  const responseObj = {
    status: "success",
    reqId: reqId,
    notifiedAdmins: notifiedAdmins,
    flexMessage: flexCard,
    message: "บันทึกคำขอ #" + reqId + " และส่งให้ Admin อนุมัติแล้ว"
  };
  saveIdempotencyResult_(idem.key, responseObj);
  return responseObj;
}

/**
 * การ์ดใบเสร็จยืนยันการยื่นคำร้องสำหรับพนักงาน (ไม่มีปุ่มอนุมัติ/ไม่อนุมัติ มีปุ่มเปิดดูสถานะใน LIFF)
 */
function buildEmployeeRequestReceiptFlexCard(info) {
  const inf = info || {};
  const titleText = String(inf.title || "ส่งคำร้องเรียบร้อยแล้ว");
  const status = String(inf.status || "Pending");
  const stLower = status.toLowerCase();
  let badgeText = "รออนุมัติ";
  let badgeBg = "#FEF3C7";
  let badgeColor = "#B45309";
  if (stLower === "approved" || stLower === "อนุมัติ" || stLower === "อนุมัติแล้ว") {
    badgeText = "อนุมัติแล้ว";
    badgeBg = "#DCFCE7";
    badgeColor = "#15803D";
  } else if (stLower === "rejected" || stLower === "ไม่อนุมัติ") {
    badgeText = "ไม่อนุมัติ";
    badgeBg = "#FEE2E2";
    badgeColor = "#DC2626";
  } else if (stLower === "cancelled" || stLower === "ยกเลิก") {
    badgeText = "ยกเลิกแล้ว";
    badgeBg = "#F1F5F9";
    badgeColor = "#64748B";
  }

  const rows = [];
  if (inf.reqId) rows.push({ label: "เลขที่คำขอ", value: "#" + inf.reqId });
  if (inf.reqType) rows.push({ label: "ประเภท", value: inf.reqType });
  if (inf.dateText) rows.push({ label: "วันที่", value: inf.dateText });
  if (inf.timeText) rows.push({ label: "เวลา", value: inf.timeText });
  if (inf.daysText) rows.push({ label: "จำนวน", value: inf.daysText });
  if (inf.reason) rows.push({ label: "เหตุผล", value: inf.reason });
  if (inf.remainingBalance !== undefined && inf.remainingBalance !== "") {
    rows.push({ label: "วันลาคงเหลือ", value: String(inf.remainingBalance) + " วัน" });
  }

  const rowContents = rows.map(function (r) {
    return {
      type: "box",
      layout: "horizontal",
      contents: [
        { type: "text", text: String(r.label || "-"), size: "sm", color: "#64748B", flex: 4 },
        { type: "text", text: String(r.value || "-"), size: "sm", color: "#0F172A", weight: "bold", align: "end", flex: 6, wrap: true }
      ]
    };
  });

  const liffTarget = getLiffUrl_(inf.liffPage || "index");
  return {
    type: "flex",
    altText: titleText + (inf.reqId ? (" #" + inf.reqId) : "") + " (" + badgeText + ")",
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          {
            type: "box",
            layout: "horizontal",
            alignItems: "center",
            contents: [
              { type: "text", text: "🧾 " + titleText, weight: "bold", size: "md", color: "#0F172A", flex: 7, wrap: true },
              {
                type: "box",
                layout: "vertical",
                backgroundColor: badgeBg,
                cornerRadius: "14px",
                paddingTop: "4px",
                paddingBottom: "4px",
                paddingStart: "10px",
                paddingEnd: "10px",
                flex: 0,
                contents: [
                  { type: "text", text: badgeText, size: "xs", weight: "bold", color: badgeColor, align: "center" }
                ]
              }
            ]
          },
          { type: "separator", color: "#E2E8F0" },
          { type: "box", layout: "vertical", spacing: "sm", contents: rowContents },
          {
            type: "text",
            text: "ระบบส่งคำร้องให้หัวหน้างานพิจารณาแล้ว จะแจ้งผลกลับทางแชทนี้ทันที",
            size: "xs",
            color: "#64748B",
            wrap: true
          }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "14px",
        paddingTop: "0px",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#0F172A",
            height: "sm",
            action: {
              type: "uri",
              label: String(inf.buttonLabel || "ดูสถานะคำร้อง"),
              uri: liffTarget
            }
          }
        ]
      }
    }
  };
}

/**
 * บันทึกไฟล์แนบ (ใบรับรองแพทย์ / รูปหลักฐาน) ลงโฟลเดอร์ MESATI_HR_Attachments ใน Google Drive
 * คืนค่า { url, fileName, fileId } หรือ null หากไม่มีไฟล์แนบ / ไม่ผ่านการตรวจสอบ
 */
function saveAttachmentToDrive_(empId, prefix, att) {
  if (!att || !att.base64) return null;
  const allowedMimes = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "application/pdf": "pdf"
  };
  const rawMime = String(att.mimeType || "").trim().toLowerCase();
  const ext = allowedMimes[rawMime];
  if (!ext) {
    throw new Error("ประเภทไฟล์แนบไม่รองรับ (รองรับเฉพาะ JPG, PNG, WebP, PDF)");
  }

  let b64 = String(att.base64 || "").trim();
  const commaIdx = b64.indexOf(",");
  if (commaIdx !== -1) b64 = b64.slice(commaIdx + 1);
  if (b64.length > 5600000) {
    throw new Error("ไฟล์แนบมีขนาดใหญ่เกิน 3 MB กรุณาย่อขนาดไฟล์ก่อนอัปโหลด");
  }

  const bytes = Utilities.base64Decode(b64);
  if (bytes.length > 4 * 1024 * 1024) {
    throw new Error("ไฟล์แนบมีขนาดใหญ่เกิน 3 MB กรุณาย่อขนาดไฟล์ก่อนอัปโหลด");
  }

  const folders = DriveApp.getFoldersByName("MESATI_HR_Attachments");
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("MESATI_HR_Attachments");

  const safeEmp = String(empId || "EMP").replace(/[^A-Za-z0-9_-]/g, "");
  const safePrefix = String(prefix || "ATT").replace(/[^A-Za-z0-9_-]/g, "");
  const ts = Utilities.formatDate(new Date(), TIMEZONE, "yyyyMMdd_HHmmss");
  const origClean = String(att.fileName || ("file." + ext)).replace(/[^A-Za-z0-9ก-๙._-]/g, "_").slice(0, 60);
  const finalName = safePrefix + "_" + safeEmp + "_" + ts + "_" + origClean;

  const blob = Utilities.newBlob(bytes, rawMime, finalName);
  const file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    Logger.log("saveAttachmentToDrive_ sharing warning: " + e);
  }

  return {
    fileId: file.getId(),
    fileName: file.getName(),
    url: "https://drive.google.com/file/d/" + file.getId() + "/view"
  };
}

/**
 * สร้างการ์ด Flex Message สำหรับคำร้องขอแก้ไขเวลา / ลืมเช็กอิน / ลืมเช็กเอาต์ / ขออนุญาต WFH
 * ผูก Request ID เฉพาะตัวลงในปุ่ม Postback อนุมัติ / ไม่อนุมัติ
 */
function buildCorrectionApprovalFlexCard(reqInfo) {
  const isWfh = String(reqInfo.reqType || "").indexOf("WFH") !== -1;
  const titleText = isWfh ? "New WFH Request" : "Attendance Correction";
  const status = reqInfo.status || "Pending";

  const rawReason = String(reqInfo.reason || "-");
  const rejMatch = rawReason.match(/\[เหตุผลไม่อนุมัติ:\s*([^\]]+)\]/);
  const rejectReason = String(reqInfo.rejectReason || (rejMatch ? rejMatch[1] : "")).trim();
  const hasAtt = /\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/i.test(rawReason) || Boolean(reqInfo.attachmentUrl);
  const cleanReason = rawReason
    .replace(/\s*\[เหตุผลไม่อนุมัติ:[^\]]+\]/g, "")
    .replace(/\s*\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/gi, "")
    .trim() || "-";

  const empDisplay = getFormattedEmployeeName(reqInfo.empId, reqInfo.name, reqInfo.nickname);
  const detailRows = [
    { label: "เลขที่คำขอ", value: "#" + reqInfo.reqId },
    { label: "พนักงาน", value: empDisplay + " [" + reqInfo.empId + "]" },
    { label: "แผนก", value: reqInfo.department || "Production" },
    { label: "ประเภทคำร้อง", value: reqInfo.reqType || "-" },
    { label: "วันที่", value: formatThaiFullDate(reqInfo.targetDate, reqInfo.targetDate) },
    { label: "เวลา", value: (reqInfo.targetTime || "-") + " น." },
    { label: "เหตุผล", value: cleanReason }
  ];
  if (hasAtt) {
    detailRows.push({ label: "เอกสารแนบ", value: "📎 มีไฟล์แนบ (เปิดดูในหน้า Admin)" });
  }
  if (rejectReason) {
    detailRows.push({ label: "เหตุผลไม่อนุมัติ", value: rejectReason });
  }

  return buildStandardApprovalFlexBubble(
    titleText,
    status,
    detailRows,
    "action=admin_approve_corr&reqId=" + encodeURIComponent(reqInfo.reqId),
    "action=admin_reject_corr&reqId=" + encodeURIComponent(reqInfo.reqId)
  );
}

function handleSubmitCorrection(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "กรุณาลงทะเบียนพนักงานก่อนส่งคำร้อง" };
  }

  const idem = checkAndMarkIdempotency_("submitCorrection:" + emp.empId, body.clientRequestId);
  if (idem.duplicate) return idem.response;

  const reqType = String(body.reqType || "ขอแก้ไขเวลา").trim();
  const targetDate = String(body.targetDate || "").trim();
  const targetTime = String(body.targetTime || "10:00").trim();
  const workType = String(body.workType || "Office").trim();
  let reason = String(body.reason || "").trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    clearIdempotencyKey_(idem.key);
    return { status: "error", message: "กรุณาระบุวันที่ให้ถูกต้อง (YYYY-MM-DD)" };
  }

  let attachmentUrl = "";
  if (body.attachment && body.attachment.base64) {
    try {
      const savedAtt = saveAttachmentToDrive_(emp.empId, "COR", body.attachment);
      if (savedAtt && savedAtt.url) {
        attachmentUrl = savedAtt.url;
        reason = (reason ? (reason + " ") : "") + "[เอกสารแนบ: " + attachmentUrl + "]";
      }
    } catch (attErr) {
      clearIdempotencyKey_(idem.key);
      return { status: "error", message: String(attErr.message || "อัปโหลดไฟล์แนบไม่สำเร็จ") };
    }
  }

  let reqId = "";
  const lockRes = withScriptLock_(function () {
    const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);
    reqId = generateUniqueRequestId("CR", emp.empId);
    const nowStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");
    sheet.appendRow([reqId, emp.empId, sanitizeSheetCell_(emp.name), sanitizeSheetCell_(reqType), "'" + targetDate, "'" + targetTime, workType, sanitizeSheetCell_(reason), "Pending", nowStr, ""]);
    const detailText = targetDate + " เวลา " + targetTime + " น. (" + workType + ") — " + (reason || "-");
    upsertUnifiedRequestRow(reqId, emp.userId, emp.empId, sanitizeSheetCell_(emp.name), sanitizeSheetCell_(reqType), sanitizeSheetCell_(detailText), "Pending", true);
    return { ok: true };
  });
  if (lockRes && lockRes.status === "error") {
    clearIdempotencyKey_(idem.key);
    return lockRes;
  }

  const flexCard = buildCorrectionApprovalFlexCard({
    reqId: reqId,
    empId: emp.empId,
    name: emp.name,
    nickname: emp.nickname || "",
    department: emp.department || "Production",
    reqType: reqType,
    targetDate: targetDate,
    targetTime: targetTime,
    workType: workType,
    reason: reason,
    attachmentUrl: attachmentUrl,
    status: "Pending"
  });

  const isWfhReq = reqType.indexOf("WFH") !== -1;
  const cleanEmpReason = reason.replace(/\s*\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/gi, "").trim() || "-";
  const employeeFlexCard = buildEmployeeRequestReceiptFlexCard({
    title: isWfhReq ? "ส่งคำขอ WFH แล้ว" : "ส่งคำร้องแก้ไขเวลาแล้ว",
    reqId: reqId,
    reqType: reqType,
    dateText: formatThaiFullDate(targetDate, targetDate),
    timeText: targetTime + " น.",
    reason: cleanEmpReason + (attachmentUrl ? " (📎 มีไฟล์แนบ)" : ""),
    status: "Pending",
    liffPage: isWfhReq ? "wfh" : "correction",
    buttonLabel: "ดูสถานะคำร้อง"
  });

  const adminIds = getAdminLineUserIds();
  const notifiedAdmins = sendLineMulticastMessage(adminIds, [flexCard]);
  invalidateUserInfoCache_(emp.userId);

  const responseObj = {
    status: "success",
    reqId: reqId,
    attachmentUrl: attachmentUrl,
    notifiedAdmins: notifiedAdmins,
    flexMessage: flexCard,
    employeeFlexMessage: employeeFlexCard,
    message: "ส่งคำร้อง " + reqType + " (#" + reqId + ") ให้ Admin ตรวจสอบเรียบร้อยแล้ว"
  };
  saveIdempotencyResult_(idem.key, responseObj);
  return responseObj;
}

function handleUpdateCorrectionStatus(body) {
  const reqId = String(body.reqId || "").trim();
  const newStatus = String(body.status || "").trim();
  const replyToken = String(body.replyToken || "").trim();
  const rejectReasonInput = String(body.rejectReason || "").trim();
  if (!reqId || !newStatus) return { status: "error", message: "ข้อมูลไม่ครบถ้วน" };

  let resultPayload = null;
  let pushUserId = "";
  let pushMessages = null;
  let replyMessages = null;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);
    const rows = sheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === reqId) {
        const currentStatus = String(rows[i][8] || "Pending").trim();
        const empId = String(rows[i][1]).trim();
        const empName = String(rows[i][2]).trim();
        const reqType = String(rows[i][3]).trim();
        const isoDate = formatSheetDateISO(rows[i][4]);
        const targetTime = formatSheetTime(rows[i][5]);
        const workType = String(rows[i][6] || "Office").trim();
        let reason = String(rows[i][7] || "-").trim();
        const targetEmp = findEmployeeByEmpId(empId);

        // ป้องกันการกดปุ่มซ้ำบนการ์ดที่ตัดสินผลไปแล้ว
        if (currentStatus !== "Pending" && currentStatus !== "รออนุมัติ") {
          const alreadyCard = buildCorrectionApprovalFlexCard({
            reqId: reqId,
            empId: empId,
            name: empName,
            nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
            department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
            reqType: reqType,
            targetDate: isoDate,
            targetTime: targetTime,
            workType: workType,
            reason: reason,
            status: currentStatus
          });
          return {
            status: "success",
            alreadyProcessed: true,
            summaryFlexCard: alreadyCard,
            message: "คำร้อง #" + reqId + " ถูกดำเนินการไปแล้ว (" + currentStatus + ")"
          };
        }

        const approvedBy = String(body.approvedBy || "Admin").trim();
        if ((newStatus === "Rejected" || newStatus === "ไม่อนุมัติ") && rejectReasonInput) {
          const safeRej = sanitizeSheetCell_(rejectReasonInput);
          const nextReason = reason && reason !== "-"
            ? (reason + " [เหตุผลไม่อนุมัติ: " + safeRej + "]")
            : ("[เหตุผลไม่อนุมัติ: " + safeRej + "]");
          sheet.getRange(i + 1, 8).setValue(nextReason);
          reason = nextReason;
        }
        sheet.getRange(i + 1, 9).setValue(newStatus);
        sheet.getRange(i + 1, 11).setValue(approvedBy);
        invalidateUserInfoCache_(targetEmp && targetEmp.userId ? targetEmp.userId : "");

        const summaryFlexCard = buildCorrectionApprovalFlexCard({
          reqId: reqId,
          empId: empId,
          name: empName,
          nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
          department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
          reqType: reqType,
          targetDate: isoDate,
          targetTime: targetTime,
          workType: workType,
          reason: reason,
          rejectReason: (newStatus === "Rejected" || newStatus === "ไม่อนุมัติ") ? rejectReasonInput : "",
          status: newStatus
        });

        pushUserId = (targetEmp && targetEmp.userId) ? targetEmp.userId : "";
        pushMessages = pushUserId ? [summaryFlexCard] : null;
        replyMessages = replyToken ? [summaryFlexCard] : null;

        resultPayload = {
          status: "success",
          summaryFlexCard: summaryFlexCard,
          message: "อัปเดตคำร้อง #" + reqId + " ของ " + empName + " เรียบร้อยแล้ว",
          _postSync: {
            reqId: reqId,
            newStatus: newStatus,
            approvedBy: approvedBy,
            reqType: reqType,
            isoDate: isoDate,
            targetTime: targetTime,
            empId: empId,
            empName: empName,
            workType: workType
          }
        };
        break;
      }
    }
  } finally {
    lock.releaseLock();
  }

  if (!resultPayload) {
    return { status: "error", message: "ไม่พบรหัสคำร้อง " + reqId };
  }

  // 1. ส่ง Reply หา Admin และ Push หาพนักงานทันที (ผู้ใช้ได้รับคำตอบทันทีไม่ต้องรออัปเดตชีตรอง)
  if (replyToken || pushUserId) {
    const netRes = sendLineReplyAndPushParallel(replyToken, replyMessages, pushUserId, pushMessages);
    if (netRes.replied) resultPayload.replySent = true;
  }

  // 2. อัปเดตชีตรอง (Requests, Logs, Monthly_Summary) ต่อหลังส่งข้อความ LINE ออกไปแล้ว
  const ps = resultPayload._postSync;
  delete resultPayload._postSync;
  if (ps) {
    try { updateUnifiedRequestStatus(ps.reqId, ps.newStatus, ps.approvedBy); } catch (e) {}
    if (ps.newStatus === "Approved" && ps.reqType.indexOf("WFH") === -1) {
      try {
        const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
        const parts = ps.isoDate.split("-");
        const formattedDate = parts.length === 3 ? (parts[2] + "/" + parts[1] + "/" + parts[0]) : ps.isoDate;
        const rangeMatch = String(ps.targetTime || "").match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–~]\s*(\d{1,2}:\d{2}(?::\d{2})?)/);

        if (rangeMatch) {
          const padH = function (t) {
            const p = String(t).split(":");
            const hh = p[0].length === 1 ? ("0" + p[0]) : p[0];
            const mm = p[1] || "00";
            const ss = p[2] || "00";
            return hh + ":" + mm + ":" + ss;
          };
          const inFullTime = padH(rangeMatch[1]);
          const outFullTime = padH(rangeMatch[2]);
          logSheet.appendRow([new Date(), "'" + formattedDate, "'" + inFullTime, ps.empId, ps.empName, "เข้างาน", "Corrected_By_Admin", "-", ps.workType]);
          logSheet.appendRow([new Date(), "'" + formattedDate, "'" + outFullTime, ps.empId, ps.empName, "ออกงาน", "Corrected_By_Admin", "-", ps.workType]);

          upsertMonthlyLogEvent({
            businessDateIso: ps.isoDate,
            empId: ps.empId,
            name: ps.empName,
            mode: "CORRECTION_IN",
            workType: ps.workType,
            projectName: "Corrected_By_Admin",
            timeStr: inFullTime,
            locationNote: "Corrected (#" + ps.reqId + ")"
          });
          upsertMonthlyLogEvent({
            businessDateIso: ps.isoDate,
            empId: ps.empId,
            name: ps.empName,
            mode: "CORRECTION_OUT",
            workType: ps.workType,
            projectName: "Corrected_By_Admin",
            timeStr: outFullTime,
            locationNote: "Corrected (#" + ps.reqId + ")"
          });
        } else {
          const isCheckoutCorr = ps.reqType.indexOf("เช็กเอาต์") !== -1;
          const logType = isCheckoutCorr ? "ออกงาน" : "เข้างาน";
          const fullTime = ps.targetTime.length === 5 ? (ps.targetTime + ":00") : ps.targetTime;
          logSheet.appendRow([new Date(), "'" + formattedDate, "'" + fullTime, ps.empId, ps.empName, logType, "Corrected_By_Admin", "-", ps.workType]);

          upsertMonthlyLogEvent({
            businessDateIso: ps.isoDate,
            empId: ps.empId,
            name: ps.empName,
            mode: isCheckoutCorr ? "CORRECTION_OUT" : "CORRECTION_IN",
            workType: ps.workType,
            projectName: "Corrected_By_Admin",
            timeStr: fullTime,
            locationNote: "Corrected (#" + ps.reqId + ")"
          });
        }
      } catch (e) {
        logSystemError_("handleUpdateCorrectionStatus._postSync", e, { reqId: ps.reqId });
      }
    }
  }

  return resultPayload;
}

// ============================================================================
// 4. ระบบลางาน & การ์ดอนุมัติใบลาตรงตามภาพบรีฟ 100% (Pending / อนุมัติแล้ว / ไม่อนุมัติ)
// ============================================================================

function buildLeaveRequestFlexCard(leaveInfo) {
  const rawReason = String(leaveInfo.reason || "-");
  const excMatch = rawReason.match(/\[ข้อยกเว้น:[^\]]+\]/);
  const exceptionTag = leaveInfo.exceptionTag || (excMatch ? excMatch[0] : "");
  const rejMatch = rawReason.match(/\[เหตุผลไม่อนุมัติ:\s*([^\]]+)\]/);
  const rejectReason = String(leaveInfo.rejectReason || (rejMatch ? rejMatch[1] : "")).trim();
  const hasAtt = /\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/i.test(rawReason) || Boolean(leaveInfo.attachmentUrl);
  const cleanReason = rawReason
    .replace(/\[ข้อยกเว้น:[^\]]+\]\s*/g, "")
    .replace(/\s*\[เหตุผลไม่อนุมัติ:[^\]]+\]/g, "")
    .replace(/\s*\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/gi, "")
    .replace(/^\[.*?\]\s*/, "")
    .trim();

  const status = leaveInfo.status || "Pending";
  const isCancelReq = (status === "CancelRequested");
  const empDisplay = getFormattedEmployeeName(leaveInfo.empId, leaveInfo.name, leaveInfo.nickname);
  const detailRows = [
    { label: "เลขที่คำขอ", value: "#" + leaveInfo.leaveId },
    { label: "พนักงาน", value: empDisplay + " [" + leaveInfo.empId + "]" },
    { label: "แผนก", value: leaveInfo.department || "Production" },
    { label: "ประเภทการลา", value: leaveInfo.leaveType || "-" },
    { label: "วันที่ลา", value: formatThaiFullDate(leaveInfo.startDate, leaveInfo.endDate) },
    { label: "จำนวน", value: (leaveInfo.days || 1) + " วัน" },
    { label: "เหตุผล", value: cleanReason || "-" },
    { label: "วันลาคงเหลือ", value: (leaveInfo.remainingBalance !== undefined ? leaveInfo.remainingBalance : "-") + " วัน" }
  ];
  if (exceptionTag) {
    detailRows.splice(4, 0, { label: "⚠️ คำเตือน", value: exceptionTag });
  }
  if (hasAtt) {
    detailRows.push({ label: "เอกสารแนบ", value: "📎 มีไฟล์แนบ (เปิดดูในหน้า Admin)" });
  }
  if (rejectReason) {
    detailRows.push({ label: "เหตุผลไม่อนุมัติ", value: rejectReason });
  }

  const titleText = isCancelReq
    ? "Leave Cancel Request"
    : (exceptionTag ? ("Leave Request " + exceptionTag) : "New Leave Request");
  const approveData = isCancelReq
    ? ("action=admin_cancel_leave&leaveId=" + encodeURIComponent(leaveInfo.leaveId))
    : ("action=admin_approve_leave&leaveId=" + encodeURIComponent(leaveInfo.leaveId));
  const rejectData = isCancelReq
    ? ("action=admin_deny_cancel_leave&leaveId=" + encodeURIComponent(leaveInfo.leaveId))
    : ("action=admin_reject_leave&leaveId=" + encodeURIComponent(leaveInfo.leaveId));

  return buildStandardApprovalFlexBubble(
    titleText,
    status,
    detailRows,
    approveData,
    rejectData
  );
}

function notifyAdminsNewLeaveRequest(leaveInfo) {
  const adminIds = getAdminLineUserIds();
  const flexMsg = buildLeaveRequestFlexCard(leaveInfo);
  if (adminIds.length === 0 || !getLineAccessToken()) return 0;
  return sendLineMulticastMessage(adminIds, [flexMsg]);
}

/**
 * ดึงคำขอที่รออนุมัติทั้งหมด (ทั้งใบลา, ขอยกเลิกวันลา, WFH, แก้ไขเวลา) ออกมาเป็นการ์ดแยกทีละใบสำหรับ Admin ในแชท LINE OA
 */
function buildAdminPendingApprovalCards() {
  const cards = [];
  const allEmps = getCachedEmployeesList_();
  const empMap = {};
  for (let i = 0; i < allEmps.length; i++) {
    const e = allEmps[i];
    if (e.empId) empMap[String(e.empId).trim().toUpperCase()] = e;
  }

  const rules = getLeaveRules();
  const currentYear = Utilities.formatDate(new Date(), TIMEZONE, "yyyy");

  // 1. ใบลาที่รออนุมัติ / ขอยกเลิกวันลา (คำนวณยอดคงเหลือใน memory ครั้งเดียว ไม่ยิง N+1 handleGetLeaves)
  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason"]);
  const leaveRows = leaveSheet.getDataRange().getValues();
  const usedByEmp = {};
  for (let r = 1; r < leaveRows.length; r++) {
    const st = String(leaveRows[r][6] || "").trim();
    if (st !== "Approved" && st !== "อนุมัติ") continue;
    const eKey = String(leaveRows[r][1] || "").trim().toUpperCase();
    const lType = String(leaveRows[r][3] || "").trim();
    if (!eKey || !lType) continue;
    if (!usedByEmp[eKey]) usedByEmp[eKey] = {};
    const sIso = formatSheetDateISO(leaveRows[r][4]);
    const eIso = formatSheetDateISO(leaveRows[r][5]);
    const rReason = String(leaveRows[r][7] || "").trim();
    const isHalf = rReason.indexOf("ครึ่งวัน") !== -1;
    const wdYr = countWorkingDaysInYear(sIso, eIso, currentYear);
    const usedDays = isHalf ? (wdYr > 0 ? 0.5 : 0) : wdYr;
    usedByEmp[eKey][lType] = (usedByEmp[eKey][lType] || 0) + usedDays;
  }

  const balCache = {};
  const getEmpQuotaMap = function (empIdRaw) {
    const eKey = String(empIdRaw || "").trim().toUpperCase();
    if (balCache[eKey]) return balCache[eKey];
    const targetEmp = empMap[eKey] || null;
    if (!targetEmp) return null;
    const tenure = calculateEmployeeTenure(targetEmp.startDate);
    const annualBase = getAnnualQuotaByTenure(tenure, rules.annualQuota);
    const adj = getLeaveBalanceAdjustment_(targetEmp.empId, currentYear);
    const used = usedByEmp[eKey] || {};
    balCache[eKey] = {
      "ลากิจ": Math.max(0, Number(rules.personalQuota) + adj.personal - (used["ลากิจ"] || 0)),
      "ลาป่วย": Math.max(0, Number(rules.sickQuota) + adj.sick - (used["ลาป่วย"] || 0)),
      "ลาพักร้อน": Math.max(0, annualBase + adj.annual - (used["ลาพักร้อน"] || 0))
    };
    return balCache[eKey];
  };

  for (let i = leaveRows.length - 1; i >= 1; i--) {
    const leaveId = String(leaveRows[i][0] || "").trim();
    if (!leaveId) continue;
    const status = String(leaveRows[i][6] || "Pending").trim();
    if (status !== "Pending" && status !== "รออนุมัติ" && status !== "CancelRequested") continue;

    const empId = String(leaveRows[i][1] || "").trim();
    const empKey = empId.toUpperCase();
    const empName = String(leaveRows[i][2] || "").trim();
    const leaveType = String(leaveRows[i][3] || "").trim();
    const startDate = formatSheetDateISO(leaveRows[i][4]);
    const endDate = formatSheetDateISO(leaveRows[i][5]);
    const reason = String(leaveRows[i][7] || "-").trim();
    const isHalfDay = reason.indexOf("ครึ่งวัน") !== -1;
    const days = isHalfDay ? 0.5 : countWorkingDays(startDate, endDate);
    const targetEmp = empMap[empKey] || null;
    const qMap = getEmpQuotaMap(empId);
    const remainingBalance = (qMap && qMap[leaveType] !== undefined) ? qMap[leaveType] : "-";

    cards.push(buildLeaveRequestFlexCard({
      leaveId: leaveId,
      empId: empId,
      name: empName,
      nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
      department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
      leaveType: leaveType,
      startDate: startDate,
      endDate: endDate,
      days: days,
      remainingBalance: remainingBalance,
      reason: reason,
      status: status
    }));
  }

  // 2. คำร้อง WFH / ลืมลงเวลา / แก้ไขเวลาที่รออนุมัติ
  const corrSheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);
  const corrRows = corrSheet.getDataRange().getValues();
  for (let i = corrRows.length - 1; i >= 1; i--) {
    const reqId = String(corrRows[i][0] || "").trim();
    if (!reqId) continue;
    const status = String(corrRows[i][8] || "Pending").trim();
    if (status !== "Pending" && status !== "รออนุมัติ") continue;

    const empId = String(corrRows[i][1] || "").trim();
    const empName = String(corrRows[i][2] || "").trim();
    const targetEmp = empMap[empId.toUpperCase()] || null;

    cards.push(buildCorrectionApprovalFlexCard({
      reqId: reqId,
      empId: empId,
      name: empName,
      nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
      department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
      reqType: String(corrRows[i][3]).trim(),
      targetDate: formatSheetDateISO(corrRows[i][4]),
      targetTime: formatSheetTime(corrRows[i][5]),
      workType: String(corrRows[i][6] || "Office").trim(),
      reason: String(corrRows[i][7] || "-").trim(),
      status: status
    }));
  }

  return cards;
}

/**
 * แจ้งเตือนหัวหน้าเมื่อพนักงานขอยกเลิกวันลาที่อนุมัติไปแล้ว (Section 7.5)
 */
function notifyAdminsCancelLeaveRequest(leaveInfo) {
  const adminIds = getAdminLineUserIds();
  if (adminIds.length === 0 || !getLineAccessToken()) return 0;

  const empDisplay = getFormattedEmployeeName(leaveInfo.empId, leaveInfo.name, leaveInfo.nickname);
  const detailRows = [
    { label: "เลขที่คำขอ", value: "#" + leaveInfo.leaveId },
    { label: "พนักงาน", value: empDisplay + " [" + leaveInfo.empId + "]" },
    { label: "แผนก", value: leaveInfo.department || "Production" },
    { label: "ประเภทการลา", value: "ขอยกเลิก " + (leaveInfo.leaveType || "-") },
    { label: "วันที่ลา", value: formatThaiFullDate(leaveInfo.startDate, leaveInfo.endDate) }
  ];

  const flexMsg = buildStandardApprovalFlexBubble(
    "Cancel Leave Request",
    "Pending",
    detailRows,
    "action=admin_cancel_leave&leaveId=" + encodeURIComponent(leaveInfo.leaveId),
    "action=admin_deny_cancel_leave&leaveId=" + encodeURIComponent(leaveInfo.leaveId)
  );

  return sendLineMulticastMessage(adminIds, [flexMsg]);
}

function handleGetLeaves(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return { status: "unregistered" };

  const cacheKey = "CACHE_LEAVES_" + uid;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached !== null) return JSON.parse(cached);
  } catch (e) {}

  const emp = findEmployeeByUserId(uid);
  if (!emp) return { status: "unregistered" };
  if (!isActiveEmployee_(emp)) return { status: "inactive", message: "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" };

  const rules = getLeaveRules();
  const eligInfo = evaluateLeaveEligibility(emp, rules);
  const annualBase = getAnnualQuotaByTenure(eligInfo.tenure, rules.annualQuota);
  const todayIso = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
  const currentYear = todayIso.slice(0, 4);
  const adj = getLeaveBalanceAdjustment_(emp.empId, currentYear);
  const baseQuota = {
    "ลากิจ": Math.max(0, Number(rules.personalQuota) + adj.personal),
    "ลาป่วย": Math.max(0, Number(rules.sickQuota) + adj.sick),
    "ลาพักร้อน": Math.max(0, annualBase + adj.annual)
  };
  const minAdvanceDays = Number(rules.annualMinAdvanceDays !== undefined ? rules.annualMinAdvanceDays : 21);
  const minAllowedDateIso = addDaysToIso(todayIso, minAdvanceDays);

  const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
  const rows = leaveSheet.getDataRange().getValues();

  const quota = Object.assign({}, baseQuota);
  const myLeaves = [];

  for (let i = rows.length - 1; i >= 1; i--) {
    const rowEmpId = String(rows[i][1]).trim().toUpperCase();
    if (rowEmpId !== String(emp.empId || "").trim().toUpperCase()) continue;

    const leaveId = String(rows[i][0]).trim();
    const leaveType = String(rows[i][3]).trim();
    const startDate = formatSheetDateISO(rows[i][4]);
    const endDate = formatSheetDateISO(rows[i][5]);
    const status = String(rows[i][6] || "Pending").trim();
    const reason = String(rows[i][7] || "").trim();
    const approvedBy = String(rows[i][8] || "").trim();

    if ((status === "Approved" || status === "อนุมัติ") && quota[leaveType] !== undefined) {
      const isHalfDay = reason.indexOf("ครึ่งวัน") !== -1;
      const workDaysInYr = countWorkingDaysInYear(startDate, endDate, currentYear);
      const days = isHalfDay ? (workDaysInYr > 0 ? 0.5 : 0) : workDaysInYr;
      quota[leaveType] = Math.max(0, quota[leaveType] - days);
    }

    myLeaves.push({
      leaveId: leaveId,
      leaveType: leaveType,
      startDate: startDate,
      endDate: endDate,
      status: status,
      reason: reason,
      approvedBy: approvedBy
    });
  }

  const result = {
    status: "success",
    emp: {
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: emp.displayName || emp.name,
      role: emp.role,
      department: emp.department,
      startDate: emp.startDate || ""
    },
    tenure: eligInfo.tenure,
    leaveRules: rules,
    annualAdvanceRule: {
      minAdvanceDays: minAdvanceDays,
      todayIso: todayIso,
      minAllowedDateIso: minAllowedDateIso
    },
    eligibility: eligInfo.eligibility,
    baseQuota: baseQuota,
    quota: quota,
    leaves: myLeaves
  };

  try {
    const jsonStr = JSON.stringify(result);
    if (Utilities.newBlob(jsonStr).getBytes().length < 95000) {
      CacheService.getScriptCache().put(cacheKey, jsonStr, 120);
    }
  } catch (e) {}

  return result;
}

function handleSubmitLeave(body) {
  const emp = findEmployeeByUserId(body.userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "กรุณาลงทะเบียนพนักงานก่อนยื่นใบลา" };
  }

  const idem = checkAndMarkIdempotency_("submitLeave:" + emp.empId, body.clientRequestId);
  if (idem.duplicate) return idem.response;

  const leaveType = String(body.leaveType || "ลาป่วย").trim();
  const startDate = String(body.startDate || "").trim();
  const endDate = String(body.endDate || "").trim();
  let reason = String(body.reason || "").trim();
  const isHalfDay = Boolean(body.isHalfDay) || reason.indexOf("ครึ่งวัน") !== -1;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
    clearIdempotencyKey_(idem.key);
    return { status: "error", message: "กรุณาระบุช่วงวันที่ลาให้ถูกต้อง" };
  }
  const computedWorkDays = countWorkingDays(startDate, endDate);
  const days = isHalfDay ? 0.5 : (computedWorkDays > 0 ? computedWorkDays : 1);

  const rules = getLeaveRules();
  const eligInfo = evaluateLeaveEligibility(emp, rules);
  const typeElig = eligInfo.eligibility[leaveType];
  if (typeElig && !typeElig.eligible) {
    clearIdempotencyKey_(idem.key);
    return { status: "error", message: "ไม่สามารถยื่น" + leaveType + "ได้: " + typeElig.reason };
  }

  let exceptionTag = "";
  if (leaveType === "ลาพักร้อน") {
    const minAdv = Number(rules.annualMinAdvanceDays !== undefined ? rules.annualMinAdvanceDays : 21);
    const advCheck = validateAnnualLeaveAdvanceNotice(startDate, minAdv);
    if (!advCheck.valid) {
      const hasSpecialException = Boolean(body.specialException) || reason.indexOf("[ข้อยกเว้น:") !== -1;
      if (!hasSpecialException) {
        clearIdempotencyKey_(idem.key);
        return { status: "error", requiresException: true, message: advCheck.message };
      }
      if (!reason || reason.replace(/^\[.*?\]\s*/, "").trim().length < 2) {
        clearIdempotencyKey_(idem.key);
        return { status: "error", requiresException: true, message: "กรุณาระบุเหตุผลประกอบการขอยกเว้นกรณีพิเศษ" };
      }
      exceptionTag = "[ข้อยกเว้น: แจ้งล่วงหน้า < " + minAdv + " วัน]";
      if (reason.indexOf("[ข้อยกเว้น:") === -1) {
        reason = exceptionTag + " " + reason;
      }
    }
  }

  let attachmentUrl = "";
  if (body.attachment && body.attachment.base64) {
    try {
      const savedAtt = saveAttachmentToDrive_(emp.empId, "LV", body.attachment);
      if (savedAtt && savedAtt.url) {
        attachmentUrl = savedAtt.url;
        reason = (reason ? (reason + " ") : "") + "[เอกสารแนบ: " + attachmentUrl + "]";
      }
    } catch (attErr) {
      clearIdempotencyKey_(idem.key);
      return { status: "error", message: String(attErr.message || "อัปโหลดไฟล์แนบไม่สำเร็จ") };
    }
  }

  let leaveId = "";
  let remainingBalance = "-";
  const lockRes = withScriptLock_(function () {
    const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
    const rows = leaveSheet.getDataRange().getValues();
    const currentYear = Utilities.formatDate(new Date(), TIMEZONE, "yyyy");
    const annualBase = getAnnualQuotaByTenure(eligInfo.tenure, rules.annualQuota);
    const adj = getLeaveBalanceAdjustment_(emp.empId, currentYear);
    const quotaMap = {
      "ลากิจ": Math.max(0, Number(rules.personalQuota) + adj.personal),
      "ลาป่วย": Math.max(0, Number(rules.sickQuota) + adj.sick),
      "ลาพักร้อน": Math.max(0, annualBase + adj.annual)
    };

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1]).trim().toUpperCase() === String(emp.empId).trim().toUpperCase()) {
        const st = String(rows[i][6]).trim();
        const exStart = formatSheetDateISO(rows[i][4]);
        const exEnd = formatSheetDateISO(rows[i][5]);
        if (st === "Pending" || st === "รออนุมัติ" || st === "Approved" || st === "อนุมัติ") {
          if (startDate <= exEnd && endDate >= exStart) {
            return { status: "error", message: "คุณมีรายการลาในช่วงวันที่ " + exStart + " ถึง " + exEnd + " อยู่แล้ว (ป้องกันการยื่นลาซ้ำซ้อน)" };
          }
        }
        const rowType = String(rows[i][3]).trim();
        if ((st === "Approved" || st === "อนุมัติ") && quotaMap[rowType] !== undefined) {
          const rReason = String(rows[i][7] || "").trim();
          const isHalf = rReason.indexOf("ครึ่งวัน") !== -1;
          const wd = countWorkingDaysInYear(exStart, exEnd, currentYear);
          quotaMap[rowType] = Math.max(0, quotaMap[rowType] - (isHalf ? (wd > 0 ? 0.5 : 0) : wd));
        }
      }
    }

    if (quotaMap[leaveType] !== undefined) {
      remainingBalance = quotaMap[leaveType];
    }

    leaveId = generateUniqueRequestId("LV", emp.empId);
    leaveSheet.appendRow([leaveId, emp.empId, sanitizeSheetCell_(emp.name), leaveType, "'" + startDate, "'" + endDate, "Pending", sanitizeSheetCell_(reason), ""]);
    const detailText = formatThaiFullDate(startDate, endDate) + " (" + days + " วัน) — " + (reason || "-");
    upsertUnifiedRequestRow(leaveId, emp.userId, emp.empId, emp.name, leaveType, detailText, "Pending", true);
    return { status: "ok" };
  });

  if (lockRes && lockRes.status === "error") {
    clearIdempotencyKey_(idem.key);
    return lockRes;
  }

  const leavePayload = {
    leaveId: leaveId,
    empId: emp.empId,
    name: emp.name,
    nickname: emp.nickname || "",
    department: emp.department || "Production",
    leaveType: leaveType,
    startDate: startDate,
    endDate: endDate,
    days: days,
    remainingBalance: remainingBalance,
    reason: reason,
    attachmentUrl: attachmentUrl,
    exceptionTag: exceptionTag,
    status: "Pending"
  };

  const notifiedAdmins = notifyAdminsNewLeaveRequest(leavePayload);
  const flexCard = buildLeaveRequestFlexCard(leavePayload);
  const cleanEmpReason = String(reason || "-")
    .replace(/\[ข้อยกเว้น:[^\]]+\]\s*/g, "")
    .replace(/\s*\[เอกสารแนบ:\s*https?:\/\/[^\]\s]+\]/gi, "")
    .trim() || "-";
  const employeeFlexCard = buildEmployeeRequestReceiptFlexCard({
    title: "ส่งคำขอลาเรียบร้อยแล้ว",
    reqId: leaveId,
    reqType: leaveType,
    dateText: formatThaiFullDate(startDate, endDate),
    daysText: days + " วัน",
    reason: cleanEmpReason + (attachmentUrl ? " (📎 มีไฟล์แนบ)" : ""),
    remainingBalance: remainingBalance,
    status: "Pending",
    liffPage: "leave",
    buttonLabel: "ดูประวัติการลา"
  });
  invalidateUserInfoCache_(emp.userId);

  const responseObj = {
    status: "success",
    leaveId: leaveId,
    attachmentUrl: attachmentUrl,
    notifiedAdmins: notifiedAdmins,
    flexMessage: flexCard,
    employeeFlexMessage: employeeFlexCard,
    message: "ส่งคำขอ" + leaveType + " (#" + leaveId + ") เรียบร้อยแล้ว รอหัวหน้าอนุมัติ"
  };
  saveIdempotencyResult_(idem.key, responseObj);
  return responseObj;
}

function handleUpdateLeaveStatus(body) {
  const leaveId = String(body.leaveId || "").trim();
  const newStatus = String(body.status || "").trim();
  const replyToken = String(body.replyToken || "").trim();
  const rejectReasonInput = String(body.rejectReason || "").trim();

  if (!leaveId || !newStatus) return { status: "error", message: "ข้อมูลไม่ครบถ้วน" };

  let resultPayload = null;
  let pushUserId = "";
  let pushMessages = null;
  let replyMessages = null;
  let cancelNotifyPayload = null;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
    const rows = leaveSheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === leaveId) {
        const currentStatus = String(rows[i][6] || "Pending").trim();
        const empId = String(rows[i][1]).trim();
        const empName = String(rows[i][2]).trim();
        const leaveType = String(rows[i][3]).trim();
        const startDate = formatSheetDateISO(rows[i][4]);
        const endDate = formatSheetDateISO(rows[i][5]);
        let reason = String(rows[i][7] || "-").trim();
        const isHalfDay = reason.indexOf("ครึ่งวัน") !== -1;
        const days = isHalfDay ? 0.5 : countWorkingDays(startDate, endDate);
        const targetEmp = findEmployeeByEmpId(empId);

        // กรณีพนักงานกดขอยกเลิกวันลาที่อนุมัติไปแล้ว ให้ส่งการ์ดไปให้หัวหน้ากดอนุมัติการยกเลิกในแชท
        if (newStatus === "CancelRequested") {
          leaveSheet.getRange(i + 1, 7).setValue(newStatus);
          updateUnifiedRequestStatus(leaveId, newStatus);
          invalidateUserInfoCache_(targetEmp && targetEmp.userId ? targetEmp.userId : "");
          cancelNotifyPayload = {
            leaveId: leaveId,
            empId: empId,
            name: empName,
            nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
            department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
            leaveType: leaveType,
            startDate: startDate,
            endDate: endDate
          };
          resultPayload = {
            status: "success",
            message: "ส่งคำขอยกเลิกใบลา #" + leaveId + " ให้หัวหน้าอนุมัติทาง LINE เรียบร้อยแล้ว"
          };
          break;
        }

        // ป้องกันการกดปุ่มซ้ำบนการ์ดที่ตัดสินผลไปแล้ว
        const canUpdate =
          currentStatus === "Pending" ||
          currentStatus === "รออนุมัติ" ||
          (currentStatus === "CancelRequested" && (newStatus === "Cancelled" || newStatus === "Approved"));

        if (!canUpdate) {
          let existingBalance = "-";
          if (targetEmp && targetEmp.userId) {
            const existingLeaveData = handleGetLeaves(targetEmp.userId);
            if (existingLeaveData && existingLeaveData.quota && existingLeaveData.quota[leaveType] !== undefined) {
              existingBalance = existingLeaveData.quota[leaveType];
            }
          }
          const alreadyCard = buildLeaveRequestFlexCard({
            leaveId: leaveId,
            empId: empId,
            name: empName,
            nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
            department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
            leaveType: leaveType,
            startDate: startDate,
            endDate: endDate,
            days: days,
            remainingBalance: existingBalance,
            reason: reason,
            status: currentStatus
          });
          return {
            status: "success",
            alreadyProcessed: true,
            summaryFlexCard: alreadyCard,
            message: "ใบลา #" + leaveId + " ถูกดำเนินการไปแล้ว (" + currentStatus + ")"
          };
        }

        const approvedBy = String(body.approvedBy || "Admin").trim();
        const isRejectDecision = (newStatus === "Rejected" || newStatus === "ไม่อนุมัติ") ||
          (currentStatus === "CancelRequested" && newStatus === "Approved");
        if (isRejectDecision && rejectReasonInput) {
          const safeRej = sanitizeSheetCell_(rejectReasonInput);
          const nextReason = reason && reason !== "-"
            ? (reason + " [เหตุผลไม่อนุมัติ: " + safeRej + "]")
            : ("[เหตุผลไม่อนุมัติ: " + safeRej + "]");
          leaveSheet.getRange(i + 1, 8).setValue(nextReason);
          reason = nextReason;
          rows[i][7] = nextReason;
        }
        leaveSheet.getRange(i + 1, 7).setValue(newStatus);
        leaveSheet.getRange(i + 1, 9).setValue(approvedBy);
        rows[i][6] = newStatus; // อัปเดตใน memory เพื่อคำนวณวันลาคงเหลือทันทีโดยไม่ต้องอ่านชีตซ้ำ
        invalidateUserInfoCache_(targetEmp && targetEmp.userId ? targetEmp.userId : "");

        // คำนวณยอดวันลาคงเหลือใน memory ทันที (< 1ms) เพื่อสร้างการ์ดตอบกลับก่อนเขียนชีตรอง
        let remainingBalance = "-";
        if (targetEmp) {
          const rules = getLeaveRules();
          const tenure = calculateEmployeeTenure(targetEmp.startDate);
          const annualBase = getAnnualQuotaByTenure(tenure, rules.annualQuota);
          const currentYear = Utilities.formatDate(new Date(), TIMEZONE, "yyyy");
          const adj = getLeaveBalanceAdjustment_(empId, currentYear);
          const qMap = {
            "ลากิจ": Math.max(0, Number(rules.personalQuota) + adj.personal),
            "ลาป่วย": Math.max(0, Number(rules.sickQuota) + adj.sick),
            "ลาพักร้อน": Math.max(0, annualBase + adj.annual)
          };
          const empUpper = String(empId).trim().toUpperCase();
          for (let r = 1; r < rows.length; r++) {
            if (String(rows[r][1]).trim().toUpperCase() !== empUpper) continue;
            const rType = String(rows[r][3]).trim();
            const rSt = String(rows[r][6] || "").trim();
            if ((rSt === "Approved" || rSt === "อนุมัติ") && qMap[rType] !== undefined) {
              const rStart = formatSheetDateISO(rows[r][4]);
              const rEnd = formatSheetDateISO(rows[r][5]);
              const rReason = String(rows[r][7] || "").trim();
              const rHalf = rReason.indexOf("ครึ่งวัน") !== -1;
              const wdYr = countWorkingDaysInYear(rStart, rEnd, currentYear);
              qMap[rType] = Math.max(0, qMap[rType] - (rHalf ? (wdYr > 0 ? 0.5 : 0) : wdYr));
            }
          }
          if (qMap[leaveType] !== undefined) {
            remainingBalance = qMap[leaveType];
          }
        }

        // สร้างการ์ดสรุปผล (อนุมัติแล้ว / ไม่อนุมัติ / ยกเลิกแล้ว) เฉพาะของ Request ID นี้
        const summaryFlexCard = buildLeaveRequestFlexCard({
          leaveId: leaveId,
          empId: empId,
          name: empName,
          nickname: (targetEmp && targetEmp.nickname) ? targetEmp.nickname : "",
          department: (targetEmp && targetEmp.department) ? targetEmp.department : "Production",
          leaveType: leaveType,
          startDate: startDate,
          endDate: endDate,
          days: days,
          remainingBalance: remainingBalance,
          reason: reason,
          rejectReason: isRejectDecision ? rejectReasonInput : "",
          status: newStatus
        });

        pushUserId = (targetEmp && targetEmp.userId) ? targetEmp.userId : "";
        pushMessages = pushUserId ? [summaryFlexCard] : null;
        replyMessages = replyToken ? [summaryFlexCard] : null;

        resultPayload = {
          status: "success",
          employeeNotified: false,
          summaryFlexCard: summaryFlexCard,
          message: "อัปเดตสถานะใบลา #" + leaveId + " ของ " + empName + " เป็น " + newStatus + " เรียบร้อยแล้ว",
          _postSync: {
            leaveId: leaveId,
            newStatus: newStatus,
            approvedBy: approvedBy,
            empId: empId,
            empName: empName,
            leaveType: leaveType,
            startDate: startDate,
            endDate: endDate,
            reason: reason,
            rows: rows
          }
        };
        break;
      }
    }
  } finally {
    lock.releaseLock();
  }

  if (!resultPayload) {
    return { status: "error", message: "ไม่พบรหัสใบลา " + leaveId };
  }

  if (cancelNotifyPayload) {
    notifyAdminsCancelLeaveRequest(cancelNotifyPayload);
    return resultPayload;
  }

  // 1. ส่ง Reply หา Admin และ Push หาพนักงานทันที (การ์ดเด้งใน ~1.5-2.5 วิ แทน 5-8 วิ)
  if (replyToken || pushUserId) {
    const netRes = sendLineReplyAndPushParallel(replyToken, replyMessages, pushUserId, pushMessages);
    resultPayload.employeeNotified = netRes.pushed;
    if (netRes.replied) resultPayload.replySent = true;
  }

  // 2. อัปเดตชีตรอง (Requests, Employees balance, Logs_YYYY_MM, Monthly_Summary) หลังส่งการ์ด LINE ออกไปแล้ว
  const ps = resultPayload._postSync;
  delete resultPayload._postSync;
  if (ps) {
    try { updateUnifiedRequestStatus(ps.leaveId, ps.newStatus, ps.approvedBy); } catch (e) {}
    try { syncEmployeeLeaveBalances(ps.empId, ps.rows); } catch (e) {}

    if (ps.newStatus === "Approved" || ps.newStatus === "อนุมัติ") {
      try {
        const holidaySet = getHolidayDateMap();
        const sParts = ps.startDate.split("-").map(Number);
        const eParts = ps.endDate.split("-").map(Number);
        if (sParts.length === 3 && eParts.length === 3) {
          const datesByMonth = {};
          const cur = new Date(sParts[0], sParts[1] - 1, sParts[2], 12, 0, 0);
          const endDt = new Date(eParts[0], eParts[1] - 1, eParts[2], 12, 0, 0);
          while (cur.getTime() <= endDt.getTime()) {
            const dayOfWeek = cur.getDay();
            const curIso = Utilities.formatDate(cur, TIMEZONE, "yyyy-MM-dd");
            if (dayOfWeek !== 0 && dayOfWeek !== 6 && !holidaySet[curIso]) {
              const ymKey = curIso.slice(0, 7);
              if (!datesByMonth[ymKey]) datesByMonth[ymKey] = [];
              datesByMonth[ymKey].push(curIso);
            }
            cur.setDate(cur.getDate() + 1);
          }

          const empUpper = String(ps.empId || "").trim().toUpperCase();
          const leaveNote = String(ps.leaveType || "Leave").trim() + (ps.reason ? (" — " + ps.reason) : "");
          const affectedMonths = Object.keys(datesByMonth);

          affectedMonths.forEach(function (ymKey) {
            const targetDates = datesByMonth[ymKey];
            withScriptLock_(function () {
              const sheet = getMonthlyLogSheet(ymKey + "-01");
              const mRows = sheet.getDataRange().getValues();
              const existingRowMap = {};
              for (let r = 1; r < mRows.length; r++) {
                if (String(mRows[r][1] || "").trim().toUpperCase() === empUpper) {
                  const rDate = formatSheetDateISO(mRows[r][0]);
                  if (rDate) existingRowMap[rDate] = r + 1;
                }
              }
              const toAppend = [];
              targetDates.forEach(function (dIso) {
                const rowIdx = existingRowMap[dIso];
                if (rowIdx) {
                  sheet.getRange(rowIdx, 8).setValue("Leave");
                  sheet.getRange(rowIdx, 12).setValue(leaveNote);
                } else {
                  toAppend.push([
                    "'" + dIso,
                    ps.empId,
                    ps.empName,
                    "Leave",
                    ps.leaveType || "Leave",
                    "",
                    "",
                    "Leave",
                    0,
                    "FALSE",
                    "FALSE",
                    leaveNote
                  ]);
                }
              });
              if (toAppend.length > 0) {
                sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, toAppend[0].length).setValues(toAppend);
              }
            });
            try { recalculateMonthlySummary(ps.empId, ymKey); } catch (e) {}
          });
        }
      } catch (e) {
        logSystemError_("handleUpdateLeaveStatus.approveSync", e, { leaveId: ps.leaveId });
      }
    } else if (ps.newStatus === "Cancelled" || ps.newStatus === "ยกเลิก") {
      try {
        const ss = SpreadsheetApp.getActiveSpreadsheet();
        const empUpper = String(ps.empId || "").trim().toUpperCase();
        const monthKeys = listMonthKeysBetween_(ps.startDate, ps.endDate);
        monthKeys.forEach(function (ymKey) {
          const sheetName = "Logs_" + ymKey.replace("-", "_");
          const sheet = ss.getSheetByName(sheetName);
          if (!sheet || sheet.getLastRow() < 2) return;
          let deletedCount = 0;
          withScriptLock_(function () {
            const mRows = sheet.getDataRange().getValues();
            // ลบจากล่างขึ้นบนเพื่อไม่ให้ index ของแถวด้านบนเลื่อน
            for (let r = mRows.length - 1; r >= 1; r--) {
              const rEmp = String(mRows[r][1] || "").trim().toUpperCase();
              if (rEmp !== empUpper) continue;
              const rDate = formatSheetDateISO(mRows[r][0]);
              if (rDate < ps.startDate || rDate > ps.endDate) continue;
              const rIn = formatSheetTime(mRows[r][5]);
              const rOut = formatSheetTime(mRows[r][6]);
              const rStatus = String(mRows[r][7] || "").trim();
              if (!rIn && !rOut && rStatus === "Leave") {
                sheet.deleteRow(r + 1);
                deletedCount++;
              }
            }
          });
          if (deletedCount > 0) {
            try { recalculateMonthlySummary(ps.empId, ymKey); } catch (e) {}
          }
        });
      } catch (e) {
        logSystemError_("handleUpdateLeaveStatus.cancelSync", e, { leaveId: ps.leaveId });
      }
    }
  }

  return resultPayload;
}

// ============================================================================
// 5. ระบบ HR Admin Dashboard & สลิปเงินเดือน e-Slip (Section 10 & 11)
// ============================================================================

function handleGetAdminData(auth) {
  const callerTier = (auth && auth.roleTier) ? auth.roleTier : "HR";
  const baseData = getCachedSheetData("CACHE_ADMIN_DATA", function () {
    const cachedEmps = getCachedEmployeesList_();
    const employees = [];
    const empMap = {};
    for (let i = 0; i < cachedEmps.length; i++) {
      const e = cachedEmps[i];
      if (!e.empId) continue;
      const storedPin = String(e.pin || "").replace(/^'/, "").trim();
      const isHashed = storedPin.indexOf("sha256$") === 0;
      const hasCustomPin = isHashed || (storedPin !== "" && storedPin !== "1234");
      employees.push({
        bound: Boolean(e.userId),
        userId: e.userId || "",
        empId: e.empId,
        name: e.name,
        nickname: e.nickname || "",
        displayName: e.displayName || e.name,
        role: e.role || "Employee",
        hasCustomPin: hasCustomPin,
        pinIsHashed: isHashed,
        baseSalary: Number(e.baseSalary || 0),
        allowance: Number(e.allowance || 0),
        department: e.department || "General",
        startDate: e.startDate || "",
        empStatus: e.status || "Active",
        personalLeaveBal: e.personalLeaveBal !== undefined ? e.personalLeaveBal : null,
        sickLeaveBal: e.sickLeaveBal !== undefined ? e.sickLeaveBal : null,
        annualLeaveBal: e.annualLeaveBal !== undefined ? e.annualLeaveBal : null,
        tenure: calculateEmployeeTenure(e.startDate || "")
      });
      empMap[e.empId.toUpperCase()] = {
        empId: e.empId,
        name: e.name,
        nickname: e.nickname || "",
        displayName: e.displayName || e.name,
        role: e.role || "Employee",
        status: e.status || "Active"
      };
    }

    const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
    const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
    const corrSheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);

    const lastLogRow = logSheet.getLastRow();
    const logs = [];
    if (lastLogRow > 1) {
      const startLogRow = Math.max(2, lastLogRow - 199);
      const numLogRows = lastLogRow - startLogRow + 1;
      const logRows = logSheet.getRange(startLogRow, 1, numLogRows, 9).getValues();
      for (let i = logRows.length - 1; i >= 0; i--) {
        logs.push({
          date: formatSheetDate(logRows[i][1]),
          time: formatSheetTime(logRows[i][2]),
          empId: String(logRows[i][3]).trim(),
          name: String(logRows[i][4]).trim(),
          type: String(logRows[i][5]).trim(),
          branch: String(logRows[i][6] || "").trim(),
          gps: String(logRows[i][7] || "").trim(),
          workType: normalizeWorkType_(logRows[i][8] || "Office")
        });
      }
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
        reason: String(leaveRows[i][7] || "").trim(),
        approvedBy: String(leaveRows[i][8] || "").trim()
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
        status: String(corrRows[i][8] || "Pending").trim(),
        createdAt: String(corrRows[i][9] || "").trim(),
        approvedBy: String(corrRows[i][10] || "").trim()
      });
    }

    const props = PropertiesService.getScriptProperties();
    const wfhProp = props.getProperty("WFH_REQUIRE_APPROVAL");
    const wfhRequireApproval = (wfhProp === null || wfhProp === "") ? true : String(wfhProp).toLowerCase() === "true";

    return {
      status: "success",
      todayDate: Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy"),
      todayIso: Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd"),
      geofence: getBranchGeofence("Office"),
      lineTokenConfigured: Boolean(getLineAccessToken()),
      wfhRequireApproval: wfhRequireApproval,
      strictLiffToken: String(props.getProperty("STRICT_LIFF_TOKEN") || "false").toLowerCase() === "true",
      webhookSecretConfigured: Boolean(String(props.getProperty("WEBHOOK_SECRET") || "").trim()),
      kioskApiKeyConfigured: Boolean(String(props.getProperty("KIOSK_API_KEY") || "").trim()),
      appBaseUrl: getAppBaseUrl(),
      employees: employees,
      logs: logs,
      leaves: leaves,
      corrections: corrections,
      holidays: getHolidaysList(),
      leaveRules: getLeaveRules(),
      projects: getProjectsList_({}, empMap)
    };
  }, 30);

  // Apply per-caller RBAC field redaction without mutating cached copy
  const out = Object.assign({}, baseData, { roleTier: callerTier });
  out.employees = (baseData.employees || []).map(function (e) {
    const copy = Object.assign({}, e);
    if (callerTier !== "SUPER_ADMIN") {
      if (getRoleTier_(copy.role) === "SUPER_ADMIN") copy.userId = "";
    }
    return copy;
  });
  return out;
}

// ============================================================================
// 🏖️ ระบบจัดการวันหยุดนักขัตฤกษ์ & วันหยุดบริษัท (Public & Company Holidays)
// ============================================================================

function getHolidaysList() {
  return getCachedSheetData("CACHE_HOLIDAYS", function () {
    const sheet = getOrCreateSheet("Holidays", ["HolidayID", "Date", "Name", "Type", "CreatedAt"]);
    const rows = sheet.getDataRange().getValues();
    const list = [];
    for (let i = 1; i < rows.length; i++) {
      const id = String(rows[i][0] || "").trim();
      const dateIso = formatSheetDateISO(rows[i][1]);
      const name = String(rows[i][2] || "").trim();
      if (!id || !dateIso || !name) continue;
      list.push({
        holidayId: id,
        date: dateIso,
        name: name,
        type: String(rows[i][3] || "วันหยุดนักขัตฤกษ์").trim()
      });
    }
    list.sort(function(a, b) { return a.date.localeCompare(b.date); });
    return list;
  }, 3600);
}

function isHybridWfhType_(typeStr) {
  const t = String(typeStr || "").trim().toLowerCase();
  return t.indexOf("hybrid") !== -1 || t.indexOf("wfh") !== -1;
}

function getHolidayDateMap() {
  const map = {};
  getHolidaysList().forEach(function(h) {
    if (!isHybridWfhType_(h.type)) {
      map[h.date] = h.name;
    }
  });
  return map;
}

function getHybridDateMap() {
  const map = {};
  getHolidaysList().forEach(function(h) {
    if (isHybridWfhType_(h.type)) {
      map[h.date] = h.name || "Hybrid (WFH)";
    }
  });
  return map;
}

function isCompanyHolidayToday(todayIsoStr) {
  const map = getHolidayDateMap();
  return map[todayIsoStr] || "";
}

function isCompanyHybridWfhToday_(todayIsoStr) {
  const map = getHybridDateMap();
  return map[todayIsoStr] || "";
}

function handleGetHolidays() {
  return {
    status: "success",
    holidays: getHolidaysList()
  };
}

function handleSaveHoliday(body, auth) {
  const dateIso = String(body.date || "").trim();
  const name = String(body.name || "").trim();
  const type = String(body.type || "วันหยุดนักขัตฤกษ์").trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !name) {
    return { status: "error", message: "กรุณาระบุวันที่ (YYYY-MM-DD) และชื่อวันหยุดให้ครบถ้วน" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Holidays", ["HolidayID", "Date", "Name", "Type", "CreatedAt"]);
    const rows = sheet.getDataRange().getValues();
    const nowStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");

    for (let i = 1; i < rows.length; i++) {
      if (formatSheetDateISO(rows[i][1]) === dateIso) {
        sheet.getRange(i + 1, 3, 1, 3).setValues([[sanitizeSheetCell_(name), sanitizeSheetCell_(type), nowStr]]);
        invalidateCache(["CACHE_HOLIDAYS"]);
        appendAuditLog_(auth, "UPDATE_HOLIDAY", dateIso, { name: rows[i][2] }, { name: name, type: type }, "");
        return {
          status: "success",
          message: "อัปเดตวันหยุด/Hybrid วันที่ " + dateIso + " (" + name + ") เรียบร้อยแล้ว"
        };
      }
    }

    const prefix = isHybridWfhType_(type) ? "HYB-" : "HOL-";
    const holidayId = prefix + dateIso.replace(/-/g, "");
    sheet.appendRow([holidayId, "'" + dateIso, sanitizeSheetCell_(name), sanitizeSheetCell_(type), nowStr]);
    invalidateCache(["CACHE_HOLIDAYS"]);
    appendAuditLog_(auth, "CREATE_HOLIDAY", dateIso, "", { name: name, type: type }, "");

    return {
      status: "success",
      holidayId: holidayId,
      message: "เพิ่มรายการ " + name + " (" + dateIso + ") เรียบร้อยแล้ว"
    };
  });
}

function handleDeleteHoliday(body, auth) {
  const holidayId = String(body.holidayId || "").trim();
  const dateIso = String(body.date || "").trim();
  if (!holidayId && !dateIso) {
    return { status: "error", message: "กรุณาระบุรหัสหรือวันที่ของวันหยุดที่ต้องการลบ" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Holidays", ["HolidayID", "Date", "Name", "Type", "CreatedAt"]);
    const rows = sheet.getDataRange().getValues();
    for (let i = rows.length - 1; i >= 1; i--) {
      const rId = String(rows[i][0] || "").trim();
      const rDate = formatSheetDateISO(rows[i][1]);
      if ((holidayId && rId === holidayId) || (dateIso && rDate === dateIso)) {
        sheet.deleteRow(i + 1);
        invalidateCache(["CACHE_HOLIDAYS"]);
        appendAuditLog_(auth, "DELETE_HOLIDAY", rDate || rId, { name: rows[i][2] }, "", "");
        return { status: "success", message: "ลบวันหยุดเรียบร้อยแล้ว" };
      }
    }
    return { status: "error", message: "ไม่พบข้อมูลวันหยุดที่ต้องการลบ" };
  });
}

function handleSeedThaiHolidays(body, auth) {
  const targetYear = parseInt((body && body.year) || new Date().getFullYear(), 10);
  const presets = (targetYear === 2027)
    ? [
        // Day-Off — วันหยุดบริษัท 2027 (18 วัน)
        { md: "01-01", name: "วันขึ้นปีใหม่", type: "วันหยุดบริษัท" },
        { md: "02-22", name: "ชดเชยวันมาฆบูชา", type: "วันหยุดบริษัท" },
        { md: "04-06", name: "วันจักรี", type: "วันหยุดบริษัท" },
        { md: "04-13", name: "วันสงกรานต์", type: "วันหยุดบริษัท" },
        { md: "04-14", name: "วันสงกรานต์", type: "วันหยุดบริษัท" },
        { md: "04-15", name: "วันสงกรานต์", type: "วันหยุดบริษัท" },
        { md: "05-03", name: "ชดเชยวันแรงงานแห่งชาติ", type: "วันหยุดบริษัท" },
        { md: "05-04", name: "วันฉัตรมงคล", type: "วันหยุดบริษัท" },
        { md: "05-20", name: "วันวิสาขบูชา", type: "วันหยุดบริษัท" },
        { md: "06-03", name: "วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี", type: "วันหยุดบริษัท" },
        { md: "07-19", name: "วันเข้าพรรษา", type: "วันหยุดบริษัท" },
        { md: "07-20", name: "ชดเชยวันอาสาฬหบูชา", type: "วันหยุดบริษัท" },
        { md: "07-28", name: "วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว", type: "วันหยุดบริษัท" },
        { md: "08-12", name: "วันแม่แห่งชาติ", type: "วันหยุดบริษัท" },
        { md: "10-13", name: "วันนวมินทรมหาราช", type: "วันหยุดบริษัท" },
        { md: "10-25", name: "ชดเชยวันปิยมหาราช", type: "วันหยุดบริษัท" },
        { md: "12-06", name: "ชดเชยวันพ่อแห่งชาติ", type: "วันหยุดบริษัท" },
        { md: "12-31", name: "วันสิ้นปี", type: "วันหยุดบริษัท" },
        // Hybrid — วันทำงาน WFH 2027 (9 วัน)
        { md: "04-12", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "04-16", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "05-21", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "06-04", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "08-13", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "12-27", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "12-28", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "12-29", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" },
        { md: "12-30", name: "วันทำงาน Hybrid (WFH)", type: "Hybrid (WFH)" }
      ]
    : [
        { md: "01-01", name: "วันขึ้นปีใหม่", type: "วันหยุดนักขัตฤกษ์" },
        { md: "04-06", name: "วันจักรี", type: "วันหยุดนักขัตฤกษ์" },
        { md: "04-13", name: "วันสงกรานต์", type: "วันหยุดนักขัตฤกษ์" },
        { md: "04-14", name: "วันสงกรานต์", type: "วันหยุดนักขัตฤกษ์" },
        { md: "04-15", name: "วันสงกรานต์", type: "วันหยุดนักขัตฤกษ์" },
        { md: "05-01", name: "วันแรงงานแห่งชาติ", type: "วันหยุดนักขัตฤกษ์" },
        { md: "05-04", name: "วันฉัตรมงคล", type: "วันหยุดนักขัตฤกษ์" },
        { md: "06-03", name: "วันเฉลิมพระชนมพรรษาพระราชินี", type: "วันหยุดนักขัตฤกษ์" },
        { md: "07-28", name: "วันเฉลิมพระชนมพรรษา ร.10", type: "วันหยุดนักขัตฤกษ์" },
        { md: "08-12", name: "วันแม่แห่งชาติ", type: "วันหยุดนักขัตฤกษ์" },
        { md: "10-13", name: "วันนวมินทรมหาราช", type: "วันหยุดนักขัตฤกษ์" },
        { md: "10-23", name: "วันปิยมหาราช", type: "วันหยุดนักขัตฤกษ์" },
        { md: "12-05", name: "วันพ่อแห่งชาติ", type: "วันหยุดนักขัตฤกษ์" },
        { md: "12-10", name: "วันรัฐธรรมนูญ", type: "วันหยุดนักขัตฤกษ์" },
        { md: "12-31", name: "วันสิ้นปี", type: "วันหยุดนักขัตฤกษ์" }
      ];

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Holidays", ["HolidayID", "Date", "Name", "Type", "CreatedAt"]);
    const existingDates = {};
    getHolidaysList().forEach(function (h) { existingDates[h.date] = true; });
    const nowStr = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");
    let added = 0;

    presets.forEach(function(item) {
      const dateIso = targetYear + "-" + item.md;
      if (!existingDates[dateIso]) {
        const itemType = item.type || "วันหยุดนักขัตฤกษ์";
        const prefix = isHybridWfhType_(itemType) ? "HYB-" : "HOL-";
        const holidayId = prefix + dateIso.replace(/-/g, "");
        sheet.appendRow([holidayId, "'" + dateIso, item.name, itemType, nowStr]);
        added++;
      }
    });

    if (added > 0) {
      invalidateCache(["CACHE_HOLIDAYS"]);
      appendAuditLog_(auth, "SEED_HOLIDAYS", String(targetYear), "", { addedCount: added }, "");
    }

    return {
      status: "success",
      addedCount: added,
      message: "เพิ่มวันหยุด/Hybrid ประจำปี " + (targetYear + 543) + " จำนวน " + added + " วันเรียบร้อยแล้ว"
    };
  });
}

function handleVerifyPin(body) {
  const userId = String((body && body.userId) || "").trim();
  const emp = findEmployeeByUserId(userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "ไม่พบข้อมูลพนักงานที่ผูกกับบัญชี LINE นี้" };
  }

  const rlKey = "PIN_VERIFY_" + sha256Hex_(userId).slice(0, 20);
  const rl = checkRateLimit_(rlKey, 5, 600);
  if (rl.blocked) return { status: "error", message: rl.message };

  const inputPin = String((body && body.pin) !== undefined ? body.pin : "").trim();
  const check = verifySecret_(inputPin, emp.pin);
  if (!check.valid) {
    recordFailedAttempt_(rlKey, 600);
    return { status: "error", message: "รหัส PIN ไม่ถูกต้อง กรุณาลองอีกครั้ง" };
  }
  clearRateLimit_(rlKey);

  // Zero-downtime auto-upgrade plaintext PIN to salted SHA-256
  if (check.needsUpgrade) {
    withScriptLock_(function () {
      const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
      const rows = sheet.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][1] || "").trim().toUpperCase() === String(emp.empId || "").trim().toUpperCase()) {
          sheet.getRange(i + 1, 6).setValue("'" + hashSecret_(inputPin));
          invalidateCache(["CACHE_EMPLOYEES"]);
          break;
        }
      }
    });
  }

  const stats = getEmployeeMonthlyStats(emp.empId);
  const now = new Date();
  const currentYear = String(now.getFullYear());
  const leaveData = handleGetLeaves(userId);
  const approvedLeaves = (leaveData.leaves || []).filter(function(l) {
    return (l.status === "Approved" || l.status === "อนุมัติ") && String(l.startDate || "").slice(0, 4) === currentYear;
  }).length;

  const empDisplay = emp.displayName || formatEmpDisplayName(emp.name, emp.nickname);
  const empIdUpper = String(emp.empId || "").trim().toUpperCase();

  // Read Published e-Slips from Payroll_Monthly
  const publishedSlips = [];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const pSheet = ss.getSheetByName("Payroll_Monthly");
  if (pSheet && pSheet.getLastRow() > 1) {
    const pRows = pSheet.getDataRange().getValues();
    for (let i = 1; i < pRows.length; i++) {
      const rYm = formatPayrollYearMonth_(pRows[i][0]);
      const rEmp = String(pRows[i][1] || "").trim().toUpperCase();
      const rStatus = String(pRows[i][15] || "").trim();
      if (rEmp !== empIdUpper || rStatus !== "Published" || !rYm) continue;
      const baseSal = Number(pRows[i][4] || 0);
      const allow = Number(pRows[i][5] || 0);
      const otBonus = Number(pRows[i][6] || 0);
      const otherInc = Number(pRows[i][7] || 0);
      const lateMins = Number(pRows[i][8] || 0);
      const lateDed = Number(pRows[i][9] || 0);
      const absentDed = Number(pRows[i][10] || 0);
      const ssoVal = Number(pRows[i][11] || 0);
      const taxVal = Number(pRows[i][12] || 0);
      const otherDed = Number(pRows[i][13] || 0);
      const netVal = Number(pRows[i][14] || 0);
      const ymParts = rYm.split("-");
      const mIdx = Math.max(0, Math.min(11, parseInt(ymParts[1], 10) - 1));
      const periodLabel = THAI_MONTHS[mIdx] + " " + (parseInt(ymParts[0], 10) + 543);
      publishedSlips.push({
        yearMonth: rYm,
        period: periodLabel,
        empId: emp.empId,
        name: String(pRows[i][2] || emp.name || ""),
        nickname: emp.nickname || "",
        displayName: empDisplay,
        role: emp.role,
        department: String(pRows[i][3] || emp.department || ""),
        workDays: (rYm === stats.yearMonth) ? stats.totalDays : undefined,
        lateMinutes: lateMins,
        leaveCount: approvedLeaves,
        baseSalary: baseSal,
        allowance: allow,
        otBonus: otBonus,
        otherIncome: otherInc,
        lateDeduction: lateDed,
        absentDeduction: absentDed,
        sso: ssoVal,
        tax: taxVal,
        otherDeduction: otherDed,
        netPay: netVal,
        status: "Published",
        publishedAt: String(pRows[i][16] || ""),
        note: String(pRows[i][17] || ""),
        isDraftEstimate: false
      });
    }
  }

  publishedSlips.sort(function(a, b) {
    return b.yearMonth.localeCompare(a.yearMonth);
  });

  if (publishedSlips.length > 0) {
    // Enrich workDays for each published month quickly from Monthly_Summary if present
    const sumSheet = ss.getSheetByName("Monthly_Summary");
    const wdMap = {};
    if (sumSheet && sumSheet.getLastRow() > 1) {
      const sRows = sumSheet.getDataRange().getValues();
      for (let i = 1; i < sRows.length; i++) {
        if (String(sRows[i][1] || "").trim().toUpperCase() === empIdUpper) {
          wdMap[String(sRows[i][0] || "").trim().slice(0, 7)] = Number(sRows[i][2] || 0);
        }
      }
    }
    publishedSlips.forEach(function(s) {
      if (wdMap[s.yearMonth] !== undefined) s.workDays = wdMap[s.yearMonth];
      else if (s.workDays === undefined) s.workDays = 0;
    });

    appendAuditLog_({ displayName: empDisplay, role: emp.role || "Employee" }, "VIEW_ESLIP", emp.empId, "", { count: publishedSlips.length, latest: publishedSlips[0].yearMonth }, "");
    return {
      status: "success",
      slip: publishedSlips[0],
      slips: publishedSlips,
      hasPublished: true
    };
  }

  // Fallback draft estimate when no Published payroll row exists yet
  const baseSalary = Number(emp.baseSalary || 0);
  const allowance = Number(emp.allowance || 0);
  const sso = calcThaiSso2026_(baseSalary);
  const tax = 0;
  const netPay = calcNetPay_({ baseSalary: baseSalary, allowance: allowance, sso: sso, tax: tax });
  const ymNow = Utilities.formatDate(now, TIMEZONE, "yyyy-MM");
  const periodStr = THAI_MONTHS[now.getMonth()] + " " + (now.getFullYear() + 543);
  const estimateSlip = {
    yearMonth: ymNow,
    empId: emp.empId,
    name: emp.name,
    nickname: emp.nickname || "",
    displayName: empDisplay,
    role: emp.role,
    department: emp.department || "",
    period: periodStr,
    workDays: stats.totalDays,
    lateMinutes: stats.lateMinutes || 0,
    leaveCount: approvedLeaves,
    baseSalary: baseSalary,
    allowance: allowance,
    otBonus: 0,
    otherIncome: 0,
    lateDeduction: 0,
    absentDeduction: 0,
    sso: sso,
    tax: tax,
    otherDeduction: 0,
    netPay: netPay,
    status: "Estimate",
    note: "",
    isDraftEstimate: true
  };

  appendAuditLog_({ displayName: empDisplay, role: emp.role || "Employee" }, "VIEW_ESLIP", emp.empId, "", { period: periodStr, estimate: true }, "");

  return {
    status: "success",
    slip: estimateSlip,
    slips: [estimateSlip],
    hasPublished: false
  };
}

// ============================================================================
// 🎬 ระบบตารางออกกองถ่าย (Project-Based On Location QR & Leader Self Check-in)
// ============================================================================

function formatProjectCallTime_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "HH:mm");
  }
  const s = String(val || "").replace(/^'/, "").trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
    const parts = s.split(":");
    return ("0" + parts[0]).slice(-2) + ":" + ("0" + parts[1]).slice(-2);
  }
  return s;
}

function getEmployeeDisplayMap_() {
  const list = getCachedEmployeesList_();
  const map = {};
  for (let i = 0; i < list.length; i++) {
    const emp = list[i];
    const id = String(emp.empId || "").trim().toUpperCase();
    if (!id) continue;
    map[id] = {
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: emp.displayName || formatEmpDisplayName(emp.name, emp.nickname),
      role: emp.role || "Employee",
      status: emp.status || "Active"
    };
  }
  return map;
}

function getProjectsList_(filters, prebuiltEmpMap) {
  const f = filters || {};
  const filterDate = String(f.date || "").trim();
  const filterMonth = String(f.month || "").trim();
  const rawProjects = getCachedSheetData("CACHE_PROJECTS", function () {
    const sheet = getOrCreateSheet("Projects", PROJECTS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    const arr = [];
    for (let i = 1; i < rows.length; i++) {
      const projectId = String(rows[i][0] || "").trim();
      const projectDate = formatSheetDateISO(rows[i][1]);
      const projectName = String(rows[i][2] || "").trim();
      if (!projectId && !projectName) continue;
      arr.push({
        projectId: projectId,
        projectDate: projectDate,
        projectName: projectName,
        callTime: formatProjectCallTime_(rows[i][3]) || "10:00",
        leaderEmpId: String(rows[i][4] || "").trim().toUpperCase(),
        status: String(rows[i][5] || "Active").trim() || "Active"
      });
    }
    return arr;
  }, 120);

  const empMap = prebuiltEmpMap || getEmployeeDisplayMap_();
  const list = [];

  for (let i = 0; i < rawProjects.length; i++) {
    const p = rawProjects[i];
    if (filterDate && p.projectDate !== filterDate) continue;
    if (filterMonth && p.projectDate.indexOf(filterMonth) !== 0) continue;
    const leaderInfo = empMap[p.leaderEmpId] || null;
    list.push({
      projectId: p.projectId,
      projectDate: p.projectDate,
      projectName: p.projectName,
      callTime: p.callTime,
      leaderEmpId: p.leaderEmpId,
      leaderName: leaderInfo ? leaderInfo.displayName : p.leaderEmpId,
      status: p.status
    });
  }

  list.sort(function(a, b) {
    if (a.projectDate !== b.projectDate) return b.projectDate.localeCompare(a.projectDate);
    return a.callTime.localeCompare(b.callTime);
  });
  return list;
}

function handleGetProjects(params) {
  return {
    status: "success",
    projects: getProjectsList_(params || {})
  };
}

function handleSaveProject(body, auth) {
  const inputId = String((body && body.projectId) || "").trim().toUpperCase();
  const projectDate = String((body && body.projectDate) || "").trim();
  const projectName = String((body && body.projectName) || "").trim();
  const callTime = formatProjectCallTime_((body && body.callTime) || "");
  const leaderEmpId = String((body && body.leaderEmpId) || "").trim().toUpperCase();
  let status = String((body && body.status) || "Active").trim();
  if (status !== "Active" && status !== "Cancelled") status = "Active";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(projectDate)) {
    return { status: "error", message: "รูปแบบวันที่ออกกองไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)" };
  }
  if (!projectName) {
    return { status: "error", message: "กรุณาระบุชื่อโปรเจกต์ / สถานที่ออกกอง" };
  }
  if (!/^\d{2}:\d{2}$/.test(callTime)) {
    return { status: "error", message: "รูปแบบเวลานัดหมายไม่ถูกต้อง (ต้องเป็น HH:mm)" };
  }
  if (!leaderEmpId) {
    return { status: "error", message: "กรุณาเลือกหัวหน้ากองถ่าย (Project Leader)" };
  }

  const empMap = getEmployeeDisplayMap_();
  if (!empMap[leaderEmpId]) {
    return { status: "error", message: "ไม่พบรหัสพนักงานหัวหน้ากอง (" + leaderEmpId + ") ในระบบ" };
  }
  const leaderEmp = findEmployeeByEmpId(leaderEmpId);
  if (leaderEmp && !isActiveEmployee_(leaderEmp)) {
    return { status: "error", message: "ไม่สามารถมอบหมายพนักงานที่ลาออกหรือถูกระงับ (" + leaderEmpId + ") เป็นหัวหน้ากองได้" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Projects", PROJECTS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    let targetRow = -1;
    let maxNum = 0;

    for (let i = 1; i < rows.length; i++) {
      const pid = String(rows[i][0] || "").trim().toUpperCase();
      const match = /^PRJ-(\d+)$/.exec(pid);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
      if (inputId && pid === inputId) {
        targetRow = i + 1;
      }
    }

    const finalId = inputId || ("PRJ-" + String(maxNum + 1).padStart(3, "0"));
    const rowValues = [finalId, "'" + projectDate, sanitizeSheetCell_(projectName), "'" + callTime, leaderEmpId, status];

    if (targetRow !== -1) {
      sheet.getRange(targetRow, 1, 1, 6).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }
    invalidateCache(["CACHE_PROJECTS", "CACHE_ADMIN_DATA"]);
    appendAuditLog_(auth, targetRow !== -1 ? "UPDATE_PROJECT" : "CREATE_PROJECT", finalId, "", { projectDate: projectDate, projectName: projectName, callTime: callTime, leaderEmpId: leaderEmpId, status: status }, "");

    return {
      status: "success",
      message: targetRow !== -1 ? ("อัปเดตตารางออกกอง " + finalId + " เรียบร้อยแล้ว") : ("สร้างตารางออกกอง " + finalId + " เรียบร้อยแล้ว"),
      project: {
        projectId: finalId,
        projectDate: projectDate,
        projectName: projectName,
        callTime: callTime,
        leaderEmpId: leaderEmpId,
        leaderName: empMap[leaderEmpId].displayName,
        status: status
      }
    };
  });
}

function handleCancelProject(body, auth) {
  const projectId = String((body && body.projectId) || "").trim().toUpperCase();
  if (!projectId) {
    return { status: "error", message: "ไม่พบรหัสโปรเจกต์" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Projects", PROJECTS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim().toUpperCase() === projectId) {
        sheet.getRange(i + 1, 6).setValue("Cancelled");
        invalidateCache(["CACHE_PROJECTS", "CACHE_ADMIN_DATA"]);
        appendAuditLog_(auth, "CANCEL_PROJECT", projectId, { status: rows[i][5] }, { status: "Cancelled" }, String((body && body.reason) || ""));
        return {
          status: "success",
          message: "ยกเลิกตารางออกกอง " + projectId + " เรียบร้อยแล้ว"
        };
      }
    }
    return { status: "error", message: "ไม่พบโปรเจกต์ " + projectId };
  });
}

function isEmpAuthorizedForProject_(emp, project) {
  if (!emp || !project) return false;
  if (String(emp.status || "Active").trim() !== "Active") return false;
  if (String(project.status || "").trim() !== "Active") return false;
  const role = String(emp.role || "").trim().toLowerCase();
  if (role === "admin" || role === "super admin" || role === "hr" || role === "project leader" || role === "leader") return true;
  return String(project.leaderEmpId || "").trim().toUpperCase() === String(emp.empId || "").trim().toUpperCase();
}

function isEmpCanCreateCustomQR_(emp) {
  if (!emp) return false;
  if (String(emp.status || "Active").trim() !== "Active") return false;
  const role = String(emp.role || "").trim().toLowerCase();
  return role === "project leader" || role === "leader" || role === "admin" || role === "super admin" || role === "hr";
}

function findOrRegisterAdhocProject_(businessDateIso, projectName, callTime, emp) {
  const cleanName = String(projectName || "").trim();
  const cleanTime = formatProjectCallTime_(callTime) || "10:00";
  const empIdUpper = String((emp && emp.empId) || "").trim().toUpperCase();

  // 1. Check cached Projects first (match same project name today so another Leader can reuse it)
  const existing = getProjectsList_({ date: businessDateIso });
  for (let i = 0; i < existing.length; i++) {
    const p = existing[i];
    if (p.status === "Active" && p.projectName.toLowerCase() === cleanName.toLowerCase()) {
      return p;
    }
  }

  // 2. Register new project row in Projects sheet so Admin Dashboard shows who opened it
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet("Projects", PROJECTS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    let maxNum = 0;
    for (let i = 1; i < rows.length; i++) {
      const pid = String(rows[i][0] || "").trim().toUpperCase();
      const match = /^PRJ-(\d+)$/.exec(pid);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
      const rDate = formatSheetDateISO(rows[i][1]);
      const rName = String(rows[i][2] || "").trim();
      const rLeader = String(rows[i][4] || "").trim().toUpperCase();
      const rStatus = String(rows[i][5] || "Active").trim();
      if (rDate === businessDateIso && rName.toLowerCase() === cleanName.toLowerCase() && rStatus === "Active") {
        return {
          projectId: pid,
          projectDate: rDate,
          projectName: rName,
          callTime: formatProjectCallTime_(rows[i][3]) || cleanTime,
          leaderEmpId: rLeader,
          leaderName: (emp && (emp.displayName || emp.name)) || rLeader,
          status: "Active"
        };
      }
    }

    const newId = "PRJ-" + String(maxNum + 1).padStart(3, "0");
    sheet.appendRow([newId, "'" + businessDateIso, sanitizeSheetCell_(cleanName), "'" + cleanTime, empIdUpper, "Active"]);
    SpreadsheetApp.flush();
    invalidateCache(["CACHE_PROJECTS", "CACHE_ADMIN_DATA"]);
    return {
      projectId: newId,
      projectDate: businessDateIso,
      projectName: cleanName,
      callTime: cleanTime,
      leaderEmpId: empIdUpper,
      leaderName: (emp && (emp.displayName || emp.name)) || empIdUpper,
      status: "Active"
    };
  } finally {
    lock.releaseLock();
  }
}

function notifyAdminsLocationQROpened_(info) {
  try {
    const qrMode = info.qrMode === "ออกงาน" ? "ออกงาน" : "เข้างาน";
    const cache = CacheService.getScriptCache();
    const rawKey = "LOC_QR_NOTIFIED_" + info.businessDate + "_" + info.empId + "_" + qrMode + "_" + info.projectName;
    const cacheKey = rawKey.slice(0, 200);
    if (cache.get(cacheKey) === "1") return 0; // แจ้งเตือนเฉพาะครั้งแรกต่อคน/โหมด/โปรเจกต์ (กันส่งซ้ำทุก 30 วิ)
    cache.put(cacheKey, "1", 21600); // 6 ชั่วโมง

    const adminIds = getAdminLineUserIds();
    if (!adminIds || adminIds.length === 0 || !getLineAccessToken()) return 0;

    const mapsUrl = "https://www.google.com/maps?q=" + encodeURIComponent(info.gps);
    const modeLabel = info.isCustom ? "ตั้งชื่อโปรเจกต์เอง (Custom)" : "จากตารางออกกอง (Scheduled)";
    const qrActionLabel = qrMode === "ออกงาน" ? "🌙 ออกงาน (Check-out)" : "☀️ เข้างาน (Check-in)";
    const headerBg = qrMode === "ออกงาน" ? "#881337" : "#0F172A";
    const flexMsg = {
      type: "flex",
      altText: "📍 เปิด QR " + qrMode + " กองถ่าย: " + info.projectName + " โดย " + info.leaderDisplay + " [" + info.empId + "]",
      contents: {
        type: "bubble",
        header: {
          type: "box",
          layout: "vertical",
          backgroundColor: headerBg,
          paddingAll: "16px",
          contents: [
            { type: "text", text: "MESATI ON LOCATION • เปิด QR " + qrMode, color: "#F4B400", size: "xxs", weight: "bold" },
            { type: "text", text: info.projectName, color: "#FFFFFF", size: "md", weight: "bold", margin: "xs", wrap: true }
          ]
        },
        body: {
          type: "box",
          layout: "vertical",
          spacing: "sm",
          paddingAll: "16px",
          contents: [
            {
              type: "box", layout: "baseline",
              contents: [
                { type: "text", text: "ประเภท QR", color: "#64748B", size: "xs", flex: 3 },
                { type: "text", text: qrActionLabel, color: qrMode === "ออกงาน" ? "#BE123C" : "#15803D", size: "xs", weight: "bold", flex: 5 }
              ]
            },
            {
              type: "box", layout: "baseline",
              contents: [
                { type: "text", text: "Project Leader", color: "#64748B", size: "xs", flex: 3 },
                { type: "text", text: info.leaderDisplay + " [" + info.empId + "]", color: "#0F172A", size: "xs", weight: "bold", flex: 5, wrap: true }
              ]
            },
            {
              type: "box", layout: "baseline",
              contents: [
                { type: "text", text: "รหัสโปรเจกต์", color: "#64748B", size: "xs", flex: 3 },
                { type: "text", text: info.projectId + " (" + info.businessDate + ")", color: "#0F172A", size: "xs", flex: 5, wrap: true }
              ]
            },
            {
              type: "box", layout: "baseline",
              contents: [
                { type: "text", text: "เวลานัดกอง", color: "#64748B", size: "xs", flex: 3 },
                { type: "text", text: info.callTime + " น.", color: "#0F172A", size: "xs", weight: "bold", flex: 5 }
              ]
            },
            {
              type: "box", layout: "baseline",
              contents: [
                { type: "text", text: "รูปแบบ", color: "#64748B", size: "xs", flex: 3 },
                { type: "text", text: modeLabel, color: "#475569", size: "xs", flex: 5, wrap: true }
              ]
            },
            {
              type: "box", layout: "baseline",
              contents: [
                { type: "text", text: "พิกัด GPS", color: "#64748B", size: "xs", flex: 3 },
                { type: "text", text: info.gps, color: "#475569", size: "xs", flex: 5, wrap: true }
              ]
            }
          ]
        },
        footer: {
          type: "box",
          layout: "vertical",
          paddingAll: "12px",
          contents: [
            {
              type: "button",
              style: "primary",
              color: "#F4B400",
              height: "sm",
              action: { type: "uri", label: "📍 ดูพิกัดกองถ่ายบน Google Maps", uri: mapsUrl }
            }
          ]
        }
      }
    };
    return sendLineMulticastMessage(adminIds, [flexMsg]);
  } catch (e) {
    Logger.log("notifyAdminsLocationQROpened_ error: " + e);
    return 0;
  }
}

function getEmployeeBusinessDayAttendance_(empId, businessDateIso) {
  const sheet = getMonthlyLogSheet(businessDateIso);
  const rows = sheet.getDataRange().getValues();
  const targetEmp = String(empId || "").trim().toUpperCase();
  for (let i = 1; i < rows.length; i++) {
    const rDate = formatSheetDateISO(rows[i][0]);
    const rEmp = String(rows[i][1] || "").trim().toUpperCase();
    if (rDate === businessDateIso && rEmp === targetEmp) {
      const checkInTime = formatSheetTime(rows[i][5]);
      const checkOutTime = formatSheetTime(rows[i][6]);
      return {
        hasCheckIn: Boolean(checkInTime),
        hasCheckOut: Boolean(checkOutTime),
        checkInTime: checkInTime,
        checkOutTime: checkOutTime,
        workType: String(rows[i][3] || "").trim(),
        projectName: String(rows[i][4] || "").trim()
      };
    }
  }
  return {
    hasCheckIn: false,
    hasCheckOut: false,
    checkInTime: "",
    checkOutTime: "",
    workType: "",
    projectName: ""
  };
}

function handleGetMyActiveProjects(userId) {
  const emp = findEmployeeByUserId(userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return {
      status: "error",
      code: emp ? "INACTIVE_EMPLOYEE" : "UNREGISTERED",
      message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "ไม่พบข้อมูลพนักงาน กรุณาลงทะเบียนผูกบัญชี LINE ก่อน",
      projects: []
    };
  }

  const biz = getBusinessDateAndYearMonth(new Date());
  const allToday = getProjectsList_({ date: biz.businessDateIso });
  const authorized = allToday.filter(function(p) {
    return isEmpAuthorizedForProject_(emp, p);
  });

  const todayAtt = getEmployeeBusinessDayAttendance_(emp.empId, biz.businessDateIso);
  const canCreateCustom = isEmpCanCreateCustomQR_(emp);

  return {
    status: "success",
    businessDate: biz.businessDateIso,
    canCreateCustom: canCreateCustom,
    emp: {
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: emp.displayName || formatEmpDisplayName(emp.name, emp.nickname),
      role: emp.role
    },
    projects: authorized,
    todayAttendance: todayAtt
  };
}

function handleGenerateLocationQR(params) {
  const p = params || {};
  const userId = String(p.userId || "").trim();
  const projectId = String(p.projectId || "").trim().toUpperCase();
  const customProjectName = String(p.projectName || "").trim();
  const customCallTime = formatProjectCallTime_(p.callTime || "") || "10:00";
  const qrMode = String(p.mode || "เข้างาน").trim() === "ออกงาน" ? "ออกงาน" : "เข้างาน";
  const lat = parseFloat(p.lat);
  const lng = parseFloat(p.lng);

  if (!userId) {
    return { status: "error", message: "ไม่พบข้อมูลผู้ใช้ LINE (userId)" };
  }
  const emp = findEmployeeByUserId(userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "ไม่พบข้อมูลพนักงาน กรุณาลงทะเบียนก่อน" };
  }
  if (isNaN(lat) || isNaN(lng)) {
    return { status: "error", message: "กรุณาเปิด GPS และอนุญาตการเข้าถึงตำแหน่งก่อนสร้าง QR Code กองถ่าย" };
  }

  const biz = getBusinessDateAndYearMonth(new Date());
  let targetProject = null;
  let isCustomMode = false;

  if (projectId && projectId !== "CUSTOM") {
    const todayProjects = getProjectsList_({ date: biz.businessDateIso });
    for (let i = 0; i < todayProjects.length; i++) {
      if (todayProjects[i].projectId === projectId) {
        targetProject = todayProjects[i];
        break;
      }
    }
    if (!targetProject || !isEmpAuthorizedForProject_(emp, targetProject)) {
      return {
        status: "error",
        message: "คุณไม่มีสิทธิ์สร้าง QR Code สำหรับโปรเจกต์นี้ในวันที่ " + biz.businessDateIso
      };
    }
  } else {
    if (!isEmpCanCreateCustomQR_(emp)) {
      return {
        status: "error",
        message: "เฉพาะหัวหน้ากอง (Project Leader) หรือ Admin เท่านั้นที่สามารถตั้งชื่อโปรเจกต์ออกกองเองได้"
      };
    }
    if (!customProjectName) {
      return { status: "error", message: "กรุณาระบุชื่อโปรเจกต์ / สถานที่ออกกอง" };
    }
    isCustomMode = true;
    targetProject = findOrRegisterAdhocProject_(biz.businessDateIso, customProjectName, customCallTime, emp);
  }

  const gpsStr = lat.toFixed(6) + "," + lng.toFixed(6);
  const leaderDisplay = emp.displayName || formatEmpDisplayName(emp.name, emp.nickname);
  const createdBy = emp.empId + " - " + leaderDisplay + " [" + qrMode + "]";
  const token = p.clientToken ? String(p.clientToken).trim() : ("LOC-" + Utilities.getUuid().slice(0, 8).toUpperCase());

  let expireIso = "";
  const lockRes = withScriptLock_(function () {
    const sheet = getOrCreateSheet("QR_Tokens", QR_TOKENS_HEADERS);
    const now = new Date();
    const expireTime = new Date(now.getTime() + LOCATION_QR_TOKEN_TTL_SECONDS * 1000);
    expireIso = expireTime.toISOString();

    const rows = sheet.getDataRange().getValues();
    for (let i = rows.length - 1; i >= 1; i--) {
      const exp = new Date(rows[i][1]);
      if (isNaN(exp.getTime()) || exp.getTime() < now.getTime()) {
        sheet.deleteRow(i + 1);
      }
    }

    sheet.appendRow([
      token,
      expireIso,
      sanitizeSheetCell_(targetProject.projectName),
      "On Location",
      sanitizeSheetCell_(targetProject.projectName),
      "'" + targetProject.callTime,
      sanitizeSheetCell_(createdBy),
      gpsStr
    ]);
    return { ok: true };
  });
  if (lockRes && lockRes.status === "error") return lockRes;

  notifyAdminsLocationQROpened_({
    businessDate: biz.businessDateIso,
    projectId: targetProject.projectId,
    projectName: targetProject.projectName,
    callTime: targetProject.callTime,
    empId: emp.empId,
    leaderDisplay: leaderDisplay,
    gps: gpsStr,
    qrMode: qrMode,
    isCustom: isCustomMode
  });

  return {
    status: "success",
    token: token,
    projectId: targetProject.projectId,
    projectName: targetProject.projectName,
    callTime: targetProject.callTime,
    qrMode: qrMode,
    workType: "On Location",
    businessDate: biz.businessDateIso,
    createdBy: createdBy,
    gps: gpsStr,
    expireTime: expireIso
  };
}

function handleLeaderSelfCheckin(body) {
  const b = body || {};
  const userId = String(b.userId || "").trim();
  const projectId = String(b.projectId || "").trim().toUpperCase();
  const customProjectName = String(b.projectName || "").trim();
  const customCallTime = formatProjectCallTime_(b.callTime || "") || "10:00";
  const lat = parseFloat(b.lat);
  const lng = parseFloat(b.lng);

  if (!userId) {
    return { status: "error", message: "ไม่พบข้อมูลผู้ใช้ LINE (userId)" };
  }
  const emp = findEmployeeByUserId(userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: emp ? "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" : "ไม่พบข้อมูลพนักงาน กรุณาลงทะเบียนก่อน" };
  }
  if (isNaN(lat) || isNaN(lng)) {
    return { status: "error", message: "กรุณาเปิด GPS และอนุญาตการเข้าถึงตำแหน่งก่อนลงเวลา" };
  }

  const idem = checkAndMarkIdempotency_("leaderSelfCheckin:" + emp.empId, b.clientRequestId);
  if (idem.duplicate) return idem.response;

  const now = new Date();
  const biz = getBusinessDateAndYearMonth(now);
  let targetProject = null;

  if (projectId && projectId !== "CUSTOM") {
    const todayProjects = getProjectsList_({ date: biz.businessDateIso });
    for (let i = 0; i < todayProjects.length; i++) {
      if (todayProjects[i].projectId === projectId) {
        targetProject = todayProjects[i];
        break;
      }
    }
    if (!targetProject || !isEmpAuthorizedForProject_(emp, targetProject)) {
      clearIdempotencyKey_(idem.key);
      return {
        status: "error",
        message: "คุณไม่มีสิทธิ์ลงเวลาในฐานะหัวหน้ากองสำหรับโปรเจกต์นี้ในวันที่ " + biz.businessDateIso
      };
    }
  } else {
    if (!isEmpCanCreateCustomQR_(emp) || !customProjectName) {
      clearIdempotencyKey_(idem.key);
      return { status: "error", message: "กรุณาระบุชื่อโปรเจกต์ออกกองก่อนลงเวลา" };
    }
    targetProject = findOrRegisterAdhocProject_(biz.businessDateIso, customProjectName, customCallTime, emp);
  }

  const curAtt = getEmployeeBusinessDayAttendance_(emp.empId, biz.businessDateIso);
  let upsertMode = String(b.mode || "").trim().toUpperCase();
  if (upsertMode !== "CHECK_IN" && upsertMode !== "CHECK_OUT") {
    upsertMode = curAtt.hasCheckIn ? "CHECK_OUT" : "CHECK_IN";
  }

  const logType = upsertMode === "CHECK_OUT" ? "ออกงาน" : "เข้างาน";
  const gpsStr = lat.toFixed(6) + ", " + lng.toFixed(6);
  const leaderNote = "[Leader-QR] " + gpsStr;

  const upsertRes = upsertMonthlyLogEvent({
    businessDateIso: biz.businessDateIso,
    empId: emp.empId,
    name: emp.name,
    mode: upsertMode,
    workType: "On Location",
    projectName: targetProject.projectName,
    branch: targetProject.projectName,
    timeStr: biz.timeStr,
    projStart: targetProject.callTime,
    locationNote: leaderNote
  });

  if (upsertRes.status === "duplicate") {
    clearIdempotencyKey_(idem.key);
    return {
      status: "error",
      message: "คุณได้บันทึก '" + logType + "' ของวันที่ " + biz.businessDateIso + " ไปแล้วเมื่อเวลา " + upsertRes.existingTime + " น."
    };
  }
  if (upsertRes.status === "error") {
    clearIdempotencyKey_(idem.key);
    return upsertRes;
  }

  withScriptLock_(function () {
    const logSheet = getOrCreateSheet("Logs", ["Timestamp", "Date", "Time", "EmpID", "Name", "Type", "Branch", "GPS", "WorkType"]);
    logSheet.appendRow([
      now,
      "'" + biz.businessDateSlash,
      "'" + biz.timeStr,
      emp.empId,
      sanitizeSheetCell_(emp.name),
      logType,
      sanitizeSheetCell_(targetProject.projectName),
      lat.toFixed(6) + "," + lng.toFixed(6),
      "On Location"
    ]);
  });

  const missingCheckin = (upsertMode === "CHECK_OUT" && !curAtt.hasCheckIn);
  invalidateUserInfoCache_(emp.userId);
  const updatedStats = getEmployeeMonthlyStats(emp.empId, biz.yearMonth);
  const smartFlexCard = buildSmartAttendanceFlexCard(logType, biz.timeStr, updatedStats, missingCheckin, targetProject.callTime);
  if (emp.userId) {
    sendLinePushMessage(emp.userId, [smartFlexCard]);
  }

  const updatedAtt = getEmployeeBusinessDayAttendance_(emp.empId, biz.businessDateIso);

  const responseObj = {
    status: "success",
    mode: upsertMode,
    type: logType,
    time: biz.timeStr,
    businessDate: biz.businessDateIso,
    projectName: targetProject.projectName,
    todayAttendance: updatedAtt,
    message: (upsertMode === "CHECK_OUT" ? "เช็กเอาต์เลิกกอง" : "เช็กอินเข้ากอง") + "สำเร็จ (" + biz.timeStr.slice(0, 5) + " น.)"
  };
  saveIdempotencyResult_(idem.key, responseObj);
  return responseObj;
}

// ============================================================================
// Executive Login (Non-LINE) & Centralized Admin Authorization
// ============================================================================

function handleAdminLogin(body) {
  const inputUser = String((body && body.username) || "").trim().toLowerCase();
  const inputPass = String((body && body.password) !== undefined ? body.password : "");

  if (!inputUser || !inputPass) {
    return {
      success: false,
      status: "error",
      message: "กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน"
    };
  }

  const rlKey = "ADMIN_LOGIN_" + sha256Hex_(inputUser).slice(0, 20);
  const rl = checkRateLimit_(rlKey, 5, 600);
  if (rl.blocked) {
    appendAuditLog_({ displayName: inputUser, role: "Guest" }, "ADMIN_LOGIN_BLOCKED", inputUser, "", "", "Rate limited");
    return { success: false, status: "error", message: rl.message };
  }

  const adminUsers = getCachedAdminUsers_();
  if (adminUsers.length === 0) {
    return {
      success: false,
      status: "error",
      message: "ยังไม่มีบัญชีผู้บริหารในแท็บ Admin_Users ของ Google Sheets"
    };
  }

  for (let i = 0; i < adminUsers.length; i++) {
    const u = adminUsers[i];
    if (u.usernameLower === inputUser) {
      const check = verifySecret_(inputPass, u.password);
      if (u.status !== "Active" || !check.valid) {
        recordFailedAttempt_(rlKey, 600);
        appendAuditLog_({ displayName: inputUser, role: "Guest" }, "ADMIN_LOGIN_FAILED", u.username, "", "", u.status !== "Active" ? "Disabled account" : "Invalid password");
        return {
          success: false,
          status: "error",
          message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
        };
      }

      clearRateLimit_(rlKey);

      // Zero-downtime auto-upgrade plaintext password to salted SHA-256
      if (check.needsUpgrade) {
        withScriptLock_(function () {
          const sheet = getOrCreateSheet("Admin_Users", ADMIN_USERS_HEADERS);
          const rows = sheet.getDataRange().getValues();
          for (let r = 1; r < rows.length; r++) {
            if (String(rows[r][0] || "").trim().toLowerCase() === inputUser) {
              sheet.getRange(r + 1, 2).setValue("'" + hashSecret_(inputPass));
              invalidateCache(["CACHE_ADMIN_USERS"]);
              break;
            }
          }
        });
      }

      const safeRole = u.role || "Admin";
      const roleTier = getRoleTier_(safeRole) === "SUPER_ADMIN" ? "SUPER_ADMIN" : "HR";
      const token = Utilities.getUuid();
      const userObj = {
        username: u.username,
        displayName: u.displayName || u.username,
        role: safeRole,
        roleTier: roleTier,
        isExecutive: true
      };
      CacheService.getScriptCache().put(
        EXEC_TOKEN_PREFIX + token,
        JSON.stringify(userObj),
        EXEC_TOKEN_TTL
      );
      appendAuditLog_(userObj, "ADMIN_LOGIN_SUCCESS", u.username, "", { roleTier: roleTier }, check.needsUpgrade ? "Password upgraded to SHA-256" : "");

      return {
        success: true,
        status: "success",
        token: token,
        user: userObj
      };
    }
  }

  recordFailedAttempt_(rlKey, 600);
  appendAuditLog_({ displayName: inputUser, role: "Guest" }, "ADMIN_LOGIN_FAILED", inputUser, "", "", "Unknown user");
  return {
    success: false,
    status: "error",
    message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
  };
}

function handleVerifyAdminToken(params) {
  const token = String((params && params.adminToken) || "").trim();
  if (!token) {
    return {
      success: false,
      status: "error",
      valid: false,
      authError: true,
      message: "ไม่พบโทเค็นผู้บริหาร"
    };
  }

  const cached = CacheService.getScriptCache().get(EXEC_TOKEN_PREFIX + token);
  if (!cached) {
    return {
      success: false,
      status: "error",
      valid: false,
      authError: true,
      message: "เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่"
    };
  }

  try {
    const userObj = JSON.parse(cached);
    const adminUsers = getCachedAdminUsers_();
    const matched = adminUsers.find(function (u) {
      return u.usernameLower === String(userObj.username || "").trim().toLowerCase();
    });
    if (!matched || matched.status !== "Active") {
      CacheService.getScriptCache().remove(EXEC_TOKEN_PREFIX + token);
      return {
        success: false,
        status: "error",
        valid: false,
        authError: true,
        message: "บัญชีนี้ถูกปิดใช้งานหรือไม่มีสิทธิ์แล้ว กรุณาเข้าสู่ระบบใหม่"
      };
    }
    const safeRole = matched.role || "Admin";
    userObj.role = safeRole;
    userObj.displayName = matched.displayName || matched.username;
    userObj.roleTier = getRoleTier_(safeRole) === "SUPER_ADMIN" ? "SUPER_ADMIN" : "HR";
    return {
      success: true,
      status: "success",
      valid: true,
      user: userObj
    };
  } catch (e) {
    return {
      success: false,
      status: "error",
      valid: false,
      authError: true,
      message: "ข้อมูลเซสชันไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่"
    };
  }
}

function handleAdminLogout(params) {
  const token = String((params && params.adminToken) || "").trim();
  if (token) {
    try {
      CacheService.getScriptCache().remove(EXEC_TOKEN_PREFIX + token);
    } catch (e) {}
  }
  return {
    success: true,
    status: "success",
    message: "ออกจากระบบเรียบร้อยแล้ว"
  };
}

function verifyAdminAuth(params, requiredTier) {
  const p = params || {};
  const needTier = String(requiredTier || "HR").trim().toUpperCase();

  // (a) Executive token in CacheService (always re-check Active status & role from cached Admin_Users)
  const adminToken = String(p.adminToken || "").trim();
  if (adminToken) {
    const cached = CacheService.getScriptCache().get(EXEC_TOKEN_PREFIX + adminToken);
    if (cached) {
      try {
        const execUser = JSON.parse(cached);
        const adminUsers = getCachedAdminUsers_();
        const matched = adminUsers.find(function (u) {
          return u.usernameLower === String(execUser.username || "").trim().toLowerCase();
        });
        if (!matched || matched.status !== "Active") {
          CacheService.getScriptCache().remove(EXEC_TOKEN_PREFIX + adminToken);
        } else {
          const safeRole = matched.role || "Admin";
          const tier = getRoleTier_(safeRole) === "SUPER_ADMIN" ? "SUPER_ADMIN" : "HR";
          if (needTier === "SUPER_ADMIN" && tier !== "SUPER_ADMIN") {
            return {
              authorized: false,
              success: false,
              status: "error",
              code: "FORBIDDEN",
              message: "ฟังก์ชันนี้สงวนไว้สำหรับ Super Admin เท่านั้น"
            };
          }
          return {
            authorized: true,
            isExecutive: true,
            user: {
              username: matched.username,
              displayName: matched.displayName,
              role: safeRole,
              roleTier: tier,
              isExecutive: true
            },
            displayName: String(matched.displayName || matched.username || "Executive").trim(),
            role: safeRole,
            roleTier: tier
          };
        }
      } catch (e) {
        logSystemError_("verifyAdminAuth.exec", e);
      }
    }
  }

  // (b) Active Admin / HR / Super Admin LINE user in Employees sheet (verify LIFF ID token if present/strict)
  const rawLineUserId = String(p.userId || p.lineUserId || "").trim();
  if (rawLineUserId || p.idToken) {
    const tokCheck = verifyLiffIdToken_(p);
    if (!tokCheck.valid) {
      return {
        authorized: false,
        success: false,
        status: "error",
        code: tokCheck.code || "UNAUTHORIZED",
        authError: true,
        message: tokCheck.message || "ไม่สามารถยืนยันตัวตนได้"
      };
    }
    const lineUserId = tokCheck.sub || rawLineUserId;
    const emp = findEmployeeByUserId(lineUserId);
    if (emp && isActiveEmployee_(emp)) {
      const empRole = String(emp.role || "").trim();
      const tier = getRoleTier_(empRole);
      if (tier === "SUPER_ADMIN" || tier === "HR") {
        if (needTier === "SUPER_ADMIN" && tier !== "SUPER_ADMIN") {
          return {
            authorized: false,
            success: false,
            status: "error",
            code: "FORBIDDEN",
            message: "ฟังก์ชันนี้สงวนไว้สำหรับ Super Admin เท่านั้น"
          };
        }
        return {
          authorized: true,
          isExecutive: false,
          user: emp,
          displayName: emp.displayName || formatEmpDisplayName(emp.name, emp.nickname),
          role: empRole,
          roleTier: tier
        };
      }
    }
  }

  return {
    authorized: false,
    success: false,
    status: "error",
    code: "UNAUTHORIZED",
    authError: true,
    message: "ไม่มีสิทธิ์เข้าถึง กรุณาเข้าสู่ระบบผู้บริหารหรือบัญชีผู้ดูแลระบบ"
  };
}

// ============================================================================
// Helper Functions
// ============================================================================

function ensureEmployeesNicknameColumn_(sheet) {
  if (!sheet || sheet.getLastRow() === 0) return;
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get("employees_nickname_col_ok_v1") === "1") return;
    const colDHeader = String(sheet.getRange(1, 4).getValue() || "").trim();
    if (colDHeader === "Nickname") {
      cache.put("employees_nickname_col_ok_v1", "1", 21600);
      return;
    }
    if (colDHeader === "Role") {
      const lock = LockService.getScriptLock();
      if (lock.tryLock(10000)) {
        try {
          const recheck = String(sheet.getRange(1, 4).getValue() || "").trim();
          if (recheck === "Role") {
            sheet.insertColumnBefore(4);
            sheet.getRange(1, 4).setValue("Nickname");
          }
          cache.put("employees_nickname_col_ok_v1", "1", 21600);
        } finally {
          lock.releaseLock();
        }
      }
    }
  } catch (e) {
    Logger.log("ensureEmployeesNicknameColumn_ error: " + e);
  }
}

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.appendRow(headers);
    }
  } else if (name === "Employees") {
    ensureEmployeesNicknameColumn_(sheet);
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
  const holidayMap = getHolidayDateMap();
  let workDays = 0;
  const cur = new Date(s.getTime());
  while (cur <= e) {
    const d = cur.getDay();
    const iso = Utilities.formatDate(cur, TIMEZONE, "yyyy-MM-dd");
    if (d !== 0 && d !== 6 && !holidayMap[iso]) workDays++;
    cur.setDate(cur.getDate() + 1);
  }
  return workDays > 0 ? workDays : 1;
}

// ============================================================================
// Employee Cancel Pending Request (Leaves / Corrections / Requests)
// ============================================================================

function handleCancelRequest(body) {
  const b = body || {};
  const userId = String(b.userId || "").trim();
  const reqId = String(b.reqId || b.leaveId || "").trim();

  if (!userId || !reqId) {
    return { status: "error", message: "ข้อมูลไม่ครบถ้วน (ต้องระบุ userId และ reqId)" };
  }

  const emp = findEmployeeByUserId(userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: "ไม่พบข้อมูลพนักงานที่ใช้งานอยู่ในระบบ" };
  }

  const upperId = reqId.toUpperCase();
  const targets = [];
  if (upperId.indexOf("LEV-") === 0 || upperId.indexOf("LV-") === 0) {
    targets.push("Leaves");
  } else if (upperId.indexOf("COR-") === 0 || upperId.indexOf("CR-") === 0) {
    targets.push("Corrections");
  } else if (upperId.indexOf("REQ-") === 0) {
    targets.push("Requests");
  } else {
    targets.push("Leaves", "Corrections", "Requests");
  }

  let cancelledSummary = null;
  const res = withScriptLock_(function () {
    const cancelNote = "Cancelled by Employee";
    const empIdUpper = String(emp.empId || "").trim().toUpperCase();

    for (let t = 0; t < targets.length; t++) {
      const tabName = targets[t];

      if (tabName === "Leaves") {
        const sheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
        const rows = sheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0] || "").trim().toUpperCase() === upperId) {
            const rowEmpId = String(rows[i][1] || "").trim().toUpperCase();
            if (rowEmpId !== empIdUpper) {
              return { status: "error", message: "คุณไม่มีสิทธิ์ยกเลิกคำร้องของพนักงานท่านอื่น" };
            }
            const curStatus = String(rows[i][6] || "").trim();
            if (curStatus !== "Pending" && curStatus !== "รออนุมัติ") {
              return { status: "error", message: "ไม่สามารถยกเลิกได้ เนื่องจากคำร้องถูกดำเนินการแล้ว" };
            }
            sheet.getRange(i + 1, 7).setValue("Cancelled");
            sheet.getRange(i + 1, 9).setValue(cancelNote);
            updateUnifiedRequestStatus(reqId, "Cancelled", cancelNote);
            invalidateUserInfoCache_(emp.userId);
            cancelledSummary = "คำขอลา " + String(rows[i][3] || "") + " (" + formatSheetDateISO(rows[i][4]) + ")";
            return {
              status: "success",
              reqId: reqId,
              newStatus: "Cancelled",
              message: "ยกเลิกคำร้อง #" + reqId + " เรียบร้อยแล้ว"
            };
          }
        }
      } else if (tabName === "Corrections") {
        const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);
        const rows = sheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0] || "").trim().toUpperCase() === upperId) {
            const rowEmpId = String(rows[i][1] || "").trim().toUpperCase();
            if (rowEmpId !== empIdUpper) {
              return { status: "error", message: "คุณไม่มีสิทธิ์ยกเลิกคำร้องของพนักงานท่านอื่น" };
            }
            const curStatus = String(rows[i][8] || "").trim();
            if (curStatus !== "Pending" && curStatus !== "รออนุมัติ") {
              return { status: "error", message: "ไม่สามารถยกเลิกได้ เนื่องจากคำร้องถูกดำเนินการแล้ว" };
            }
            sheet.getRange(i + 1, 9).setValue("Cancelled");
            sheet.getRange(i + 1, 11).setValue(cancelNote);
            updateUnifiedRequestStatus(reqId, "Cancelled", cancelNote);
            invalidateUserInfoCache_(emp.userId);
            cancelledSummary = String(rows[i][3] || "คำร้องแก้ไขเวลา") + " (" + formatSheetDateISO(rows[i][4]) + ")";
            return {
              status: "success",
              reqId: reqId,
              newStatus: "Cancelled",
              message: "ยกเลิกคำร้อง #" + reqId + " เรียบร้อยแล้ว"
            };
          }
        }
      } else if (tabName === "Requests") {
        const sheet = getOrCreateSheet("Requests", ["ReqID", "UserID", "EmpID", "EmpName", "Type", "Detail", "Status", "Approved_By"]);
        const rows = sheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0] || "").trim().toUpperCase() === upperId) {
            const rowUserId = String(rows[i][1] || "").trim();
            const rowEmpId = String(rows[i][2] || "").trim().toUpperCase();
            if (rowUserId !== userId && rowEmpId !== empIdUpper) {
              return { status: "error", message: "คุณไม่มีสิทธิ์ยกเลิกคำร้องของพนักงานท่านอื่น" };
            }
            const curStatus = String(rows[i][6] || "").trim();
            if (curStatus !== "Pending" && curStatus !== "รออนุมัติ") {
              return { status: "error", message: "ไม่สามารถยกเลิกได้ เนื่องจากคำร้องถูกดำเนินการแล้ว" };
            }
            sheet.getRange(i + 1, 7).setValue("Cancelled");
            sheet.getRange(i + 1, 8).setValue(cancelNote);
            invalidateUserInfoCache_(emp.userId);
            cancelledSummary = String(rows[i][4] || "คำขอทั่วไป");
            return {
              status: "success",
              reqId: reqId,
              newStatus: "Cancelled",
              message: "ยกเลิกคำร้อง #" + reqId + " เรียบร้อยแล้ว"
            };
          }
        }
      }
    }

    return { status: "error", message: "ไม่พบคำร้องหมายเลข " + reqId };
  });

  if (res && res.status === "success" && cancelledSummary) {
    try {
      const adminIds = getAdminLineUserIds();
      if (adminIds.length > 0 && getLineAccessToken()) {
        const empDisplay = emp.displayName || formatEmpDisplayName(emp.name, emp.nickname);
        sendLineMulticastMessage(adminIds, [{
          type: "text",
          text: "ℹ️ พนักงานยกเลิกคำขอที่รออนุมัติ\nเลขที่: #" + reqId + "\nพนักงาน: " + empDisplay + " [" + emp.empId + "]\nรายการ: " + cancelledSummary
        }]);
      }
    } catch (e) {
      logSystemError_("handleCancelRequest.notify", e);
    }
  }
  return res;
}

// ============================================================================
// Automated Monthly Spreadsheet Backup (Time-Driven Trigger)
// ============================================================================

function autoBackupSpreadsheet(force) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    Logger.log("autoBackupSpreadsheet: Active spreadsheet not found.");
    return null;
  }

  const cfg = getSystemSettings();
  let folder = null;

  if (cfg.BACKUP_FOLDER_ID) {
    try {
      folder = DriveApp.getFolderById(cfg.BACKUP_FOLDER_ID);
    } catch (e) {
      Logger.log("autoBackupSpreadsheet: Invalid BACKUP_FOLDER_ID (" + cfg.BACKUP_FOLDER_ID + "), falling back to MESATI_HR_Backups.");
    }
  }

  if (!folder) {
    const folders = DriveApp.getFoldersByName("MESATI_HR_Backups");
    folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("MESATI_HR_Backups");
  }

  const ym = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM");
  const backupName = "Backup_MESATI_HR_" + ym;

  // ป้องกันการสร้างไฟล์สำรองซ้ำในเดือนเดียวกัน (ยกเว้นสั่ง force = true)
  if (!force) {
    const existingIter = folder.getFilesByName(backupName);
    while (existingIter.hasNext()) {
      const existingFile = existingIter.next();
      if (!existingFile.isTrashed()) {
        Logger.log("Backup skipped (already exists for " + ym + "): " + existingFile.getName() + " | URL: " + existingFile.getUrl());
        return {
          name: existingFile.getName(),
          url: existingFile.getUrl(),
          id: existingFile.getId(),
          skipped: true
        };
      }
    }
  }

  const copiedFile = DriveApp.getFileById(ss.getId()).makeCopy(backupName, folder);

  Logger.log("Backup created: " + copiedFile.getName() + " | URL: " + copiedFile.getUrl());

  // Retention: keep latest 12 monthly backups, move older ones to Trash
  try {
    const filesIter = folder.getFiles();
    const backups = [];
    while (filesIter.hasNext()) {
      const f = filesIter.next();
      if (String(f.getName() || "").indexOf("Backup_MESATI_HR_") === 0) {
        backups.push({ file: f, created: f.getDateCreated().getTime() });
      }
    }
    backups.sort(function (a, b) { return b.created - a.created; });
    for (let i = 12; i < backups.length; i++) {
      backups[i].file.setTrashed(true);
      Logger.log("Old backup moved to Trash: " + backups[i].file.getName());
    }
  } catch (e) {
    Logger.log("autoBackupSpreadsheet retention warning: " + e);
  }

  return {
    name: copiedFile.getName(),
    url: copiedFile.getUrl(),
    id: copiedFile.getId()
  };
}

// ============================================================================
// Sheet Tabs Audit & Cleanup Management
// ============================================================================

const CORE_SHEET_DESCRIPTIONS_ = {
  "Employees": "ทะเบียนพนักงานทั้งหมด (ห้ามลบ — แกนหลักของระบบ)",
  "Admin_Users": "บัญชีผู้บริหารสำหรับ Executive Login (ห้ามลบ)",
  "Projects": "ตารางออกกองถ่าย On Location (ห้ามลบ)",
  "Payroll_Monthly": "ตารางเงินเดือนและสลิป e-Slip รายเดือน (ห้ามลบ)",
  "Logs": "ประวัติลงเวลาดิบทุกเหตุการณ์ สำหรับ Dashboard & รายงาน (ห้ามลบ)",
  "Monthly_Summary": "สรุปสถิติรายเดือนต่อพนักงาน (ห้ามลบ)",
  "Leaves": "คำร้องขอลาหยุดทั้งหมด (ห้ามลบ)",
  "Corrections": "คำร้องแจ้งลืมลงเวลา / แก้ไขเวลา / ขออนุญาต WFH (ห้ามลบ)",
  "Requests": "ตารางรวมสถานะคำร้องสำหรับ LINE OA Postback (ห้ามลบ)",
  "Holidays": "วันหยุดนักขัตฤกษ์และวันหยุดบริษัท (ห้ามลบ)",
  "Settings": "ตั้งค่า Geofence, เงื่อนไขวันลา และค่าคอนฟิกระบบ (ห้ามลบ)",
  "QR_Tokens": "รหัส Dynamic QR ชั่วคราว (ห้ามลบ — ระบบเขียน/ลบอัตโนมัติ)",
  "Audit_Log": "บันทึกประวัติการแก้ไขข้อมูลสำคัญและการตั้งค่าระบบ (ห้ามลบ)",
  "System_Errors": "บันทึกข้อผิดพลาดของระบบหลังบ้าน (ห้ามลบ)"
};

function isProtectedSheetName_(name) {
  if (CORE_SHEET_DESCRIPTIONS_[name]) return true;
  if (/^Logs_\d{4}_\d{2}$/.test(name)) return true;
  return false;
}

function handleAuditSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const result = [];

  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    const name = sh.getName();
    const lastRow = sh.getLastRow();
    const lastCol = sh.getLastColumn();
    let headers = [];
    if (lastRow >= 1 && lastCol >= 1) {
      headers = sh.getRange(1, 1, 1, Math.min(lastCol, 20)).getValues()[0].map(function (v) {
        return String(v || "").trim();
      });
    }

    let category = "UNUSED";
    let canDelete = true;
    let description = "แท็บที่ระบบไม่ได้ใช้งานแล้ว (สามารถลบได้หากไม่ได้เก็บข้อมูลสำคัญไว้)";

    if (CORE_SHEET_DESCRIPTIONS_[name]) {
      category = "CORE_REQUIRED";
      canDelete = false;
      description = CORE_SHEET_DESCRIPTIONS_[name];
    } else if (/^Logs_\d{4}_\d{2}$/.test(name)) {
      category = "MONTHLY_LOG";
      canDelete = false;
      description = "ตารางลงเวลารายเดือน (1 แถว/คน/วัน) สำหรับสรุปสถิติและข้ามคืน (ห้ามลบ)";
    }

    result.push({
      index: i + 1,
      name: name,
      rows: lastRow,
      dataRows: Math.max(0, lastRow - 1),
      cols: lastCol,
      headers: headers,
      isHidden: sh.isSheetHidden(),
      category: category,
      canDelete: canDelete,
      description: description
    });
  }

  return {
    status: "success",
    spreadsheetName: ss.getName(),
    totalTabs: result.length,
    tabs: result
  };
}

function handleCleanupSheets(body, auth) {
  const b = body || {};
  const deleteTabs = Array.isArray(b.deleteTabs) ? b.deleteTabs : [];
  const organize = b.organize !== false;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let deleted = [];
  let skipped = [];
  let reordered = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    deleteTabs.forEach(function (tabName) {
      const name = String(tabName || "").trim();
      if (!name) return;
      if (isProtectedSheetName_(name)) {
        skipped.push({ name: name, reason: "Protected core/monthly sheet" });
        return;
      }
      const sh = ss.getSheetByName(name);
      if (sh && ss.getSheets().length > 1) {
        ss.deleteSheet(sh);
        deleted.push(name);
      }
    });

    if (organize) {
      const allSheets = ss.getSheets();
      const monthlyTabs = allSheets
        .map(function (s) { return s.getName(); })
        .filter(function (n) { return /^Logs_\d{4}_\d{2}$/.test(n); })
        .sort(function (a, b2) { return b2.localeCompare(a); });

      const finalOrder = [
        "Employees",
        "Admin_Users",
        "Projects",
        "Payroll_Monthly"
      ].concat(monthlyTabs).concat([
        "Monthly_Summary",
        "Logs",
        "Leaves",
        "Corrections",
        "Requests",
        "Holidays",
        "Settings",
        "QR_Tokens",
        "Audit_Log",
        "System_Errors"
      ]);

      const tabColors = {
        "Employees": "#F4B400",
        "Admin_Users": "#EA4335",
        "Projects": "#4285F4",
        "Payroll_Monthly": "#16A34A",
        "Monthly_Summary": "#34A853",
        "Logs": "#0F9D58",
        "Leaves": "#AB47BC",
        "Corrections": "#FB8C00",
        "Requests": "#8E24AA",
        "Holidays": "#00ACC1",
        "Settings": "#607D8B",
        "QR_Tokens": "#9E9E9E",
        "Audit_Log": "#475569",
        "System_Errors": "#DC2626"
      };

      let pos = 1;
      finalOrder.forEach(function (name) {
        const sh = ss.getSheetByName(name);
        if (!sh) return;
        if (name === "QR_Tokens" && sh.getLastRow() >= 1 && sh.getLastColumn() < QR_TOKENS_HEADERS.length) {
          for (let c = sh.getLastColumn() + 1; c <= QR_TOKENS_HEADERS.length; c++) {
            sh.getRange(1, c).setValue(QR_TOKENS_HEADERS[c - 1]);
          }
        }
        ss.setActiveSheet(sh);
        ss.moveActiveSheet(pos);
        if (sh.getLastRow() >= 1) {
          sh.setFrozenRows(1);
        }
        if (tabColors[name]) {
          sh.setTabColor(tabColors[name]);
        } else if (/^Logs_\d{4}_\d{2}$/.test(name)) {
          sh.setTabColor("#34A853");
        }
        reordered.push(name);
        pos++;
      });
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  if (deleted.length > 0 || reordered.length > 0) {
    appendAuditLog_(auth, "CLEANUP_SHEETS", "Spreadsheet", "", { deleted: deleted, reorderedCount: reordered.length }, "");
  }

  return {
    status: "success",
    deleted: deleted,
    skipped: skipped,
    reordered: reordered,
    audit: handleAuditSheets()
  };
}

// ============================================================================
// Enterprise Security, 3-Tier RBAC, Audit Log & Admin Users Helpers
// ============================================================================

function sanitizeSheetCell_(val) {
  if (typeof val !== "string") return val;
  if (/^[=+\-@\t\r]/.test(val)) return "'" + val;
  return val;
}

function timingSafeEqualStr_(a, b) {
  const s1 = String(a || "");
  const s2 = String(b || "");
  if (s1.length !== s2.length) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function sha256Hex_(text) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(text || ""),
    Utilities.Charset.UTF_8
  );
  return digest.map(function (b) {
    return ("0" + ((b + 256) % 256).toString(16)).slice(-2);
  }).join("");
}

function hashSecret_(plainText) {
  const raw = String(plainText === undefined || plainText === null ? "" : plainText);
  if (!raw) return "";
  if (raw.indexOf("sha256$") === 0 && raw.split("$").length === 3) return raw;
  const salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
  const hex = sha256Hex_(salt + ":" + raw);
  return "sha256$" + salt + "$" + hex;
}

function verifySecret_(plainText, stored) {
  const input = String(plainText === undefined || plainText === null ? "" : plainText);
  const st = String(stored === undefined || stored === null ? "" : stored).replace(/^'/, "").trim();
  if (!input || !st) return { valid: false, needsUpgrade: false };
  if (st.indexOf("sha256$") === 0) {
    const parts = st.split("$");
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const hex = sha256Hex_(parts[1] + ":" + input);
    return { valid: timingSafeEqualStr_(hex, parts[2]), needsUpgrade: false };
  }
  return { valid: timingSafeEqualStr_(input, st), needsUpgrade: true };
}

function withScriptLock_(fn, timeoutMs) {
  const lock = LockService.getScriptLock();
  const ok = lock.tryLock(typeof timeoutMs === "number" ? timeoutMs : 10000);
  if (!ok) {
    return { status: "error", code: "LOCK_TIMEOUT", message: "ระบบกำลังประมวลผลคำขอจำนวนมาก กรุณาลองใหม่อีกครั้ง" };
  }
  try {
    const res = fn();
    try { SpreadsheetApp.flush(); } catch (e) {}
    return res;
  } finally {
    lock.releaseLock();
  }
}

function checkRateLimit_(bucketKey, maxAttempts, windowSec) {
  try {
    const cache = CacheService.getScriptCache();
    const raw = cache.get("RL_" + bucketKey);
    if (!raw) return { blocked: false, count: 0 };
    const count = parseInt(raw, 10) || 0;
    if (count >= maxAttempts) {
      return {
        blocked: true,
        count: count,
        message: "ทำรายการผิดพลาดเกินกำหนด กรุณารอ " + Math.ceil((windowSec || 600) / 60) + " นาทีแล้วลองใหม่อีกครั้ง"
      };
    }
    return { blocked: false, count: count };
  } catch (e) {
    return { blocked: false, count: 0 };
  }
}

function recordFailedAttempt_(bucketKey, windowSec) {
  try {
    const cache = CacheService.getScriptCache();
    const k = "RL_" + bucketKey;
    const count = (parseInt(cache.get(k) || "0", 10) || 0) + 1;
    cache.put(k, String(count), windowSec || 600);
    return count;
  } catch (e) {
    return 1;
  }
}

function clearRateLimit_(bucketKey) {
  try {
    CacheService.getScriptCache().remove("RL_" + bucketKey);
  } catch (e) {}
}

function checkAndMarkIdempotency_(scope, clientRequestId) {
  const reqId = String(clientRequestId || "").trim();
  if (!reqId) return { duplicate: false, key: "" };
  const safeKey = "IDEMP_" + sha256Hex_(String(scope || "GLOBAL") + ":" + reqId).slice(0, 32);
  try {
    const cache = CacheService.getScriptCache();
    const existing = cache.get(safeKey);
    if (existing !== null) {
      try {
        return { duplicate: true, key: safeKey, response: JSON.parse(existing) };
      } catch (e) {
        return { duplicate: true, key: safeKey, response: { status: "error", message: "คำขอนี้กำลังถูกประมวลผล กรุณารอสักครู่" } };
      }
    }
    cache.put(safeKey, JSON.stringify({ status: "pending" }), 30);
    return { duplicate: false, key: safeKey };
  } catch (e) {
    return { duplicate: false, key: "" };
  }
}

function saveIdempotencyResult_(key, resultObj) {
  if (!key) return;
  try {
    const jsonStr = JSON.stringify(resultObj);
    if (Utilities.newBlob(jsonStr).getBytes().length < 90000) {
      CacheService.getScriptCache().put(key, jsonStr, 180);
    }
  } catch (e) {}
}

function clearIdempotencyKey_(key) {
  if (!key) return;
  try { CacheService.getScriptCache().remove(key); } catch (e) {}
}

function getLiffUrl_(page) {
  const liffId = String(PropertiesService.getScriptProperties().getProperty("LIFF_ID") || "2013099942-yViZrXCF").trim();
  const base = "https://liff.line.me/" + liffId;
  return page ? (base + "?page=" + encodeURIComponent(page)) : base;
}

function getLineLoginChannelId_() {
  const prop = String(PropertiesService.getScriptProperties().getProperty("LINE_LOGIN_CHANNEL_ID") || "").trim();
  if (prop) return prop;
  const liffId = String(PropertiesService.getScriptProperties().getProperty("LIFF_ID") || "2013099942-yViZrXCF").trim();
  return liffId.split("-")[0] || "2013099942";
}

function verifyLiffIdToken_(params) {
  const p = params || {};
  const idToken = String(p.idToken || "").trim();
  const claimedUid = String(p.userId || p.lineUserId || "").trim();
  const strict = String(PropertiesService.getScriptProperties().getProperty("STRICT_LIFF_TOKEN") || "false").toLowerCase() === "true";

  if (!idToken) {
    if (strict) {
      return { valid: false, status: "error", authError: true, code: "LIFF_TOKEN_REQUIRED", message: "กรุณาเปิดแอปผ่าน LINE เพื่อยืนยันตัวตน (ไม่พบ ID Token)" };
    }
    return { valid: true, verified: false, sub: "" };
  }

  const cacheKey = "LIFF_TOK_" + sha256Hex_(idToken).slice(0, 32);
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.sub) {
        if (claimedUid && parsed.sub !== claimedUid) {
          return { valid: false, status: "error", authError: true, code: "LIFF_UID_MISMATCH", message: "ข้อมูลยืนยันตัวตน LINE ไม่ตรงกัน" };
        }
        return { valid: true, verified: true, sub: parsed.sub };
      }
    }
  } catch (e) {}

  try {
    const res = UrlFetchApp.fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "post",
      payload: {
        id_token: idToken,
        client_id: getLineLoginChannelId_()
      },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      return { valid: false, status: "error", authError: true, code: "LIFF_TOKEN_INVALID", message: "เซสชัน LINE หมดอายุหรือไม่ถูกต้อง กรุณาปิดแล้วเปิดแอปใหม่อีกครั้ง" };
    }
    const data = JSON.parse(res.getContentText() || "{}");
    const sub = String(data.sub || "").trim();
    if (!sub) {
      return { valid: false, status: "error", authError: true, code: "LIFF_TOKEN_INVALID", message: "ไม่สามารถยืนยันตัวตน LINE ได้" };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = Number(data.exp || 0);
    const ttl = expSec > nowSec ? Math.min(300, Math.max(10, expSec - nowSec)) : 300;
    try {
      CacheService.getScriptCache().put(cacheKey, JSON.stringify({ sub: sub, exp: expSec }), ttl);
    } catch (e) {}
    if (claimedUid && sub !== claimedUid) {
      return { valid: false, status: "error", authError: true, code: "LIFF_UID_MISMATCH", message: "ข้อมูลยืนยันตัวตน LINE ไม่ตรงกัน" };
    }
    return { valid: true, verified: true, sub: sub };
  } catch (err) {
    logSystemError_("verifyLiffIdToken_", err);
    return { valid: false, status: "error", authError: true, code: "LIFF_VERIFY_ERROR", message: "ไม่สามารถตรวจสอบตัวตนกับ LINE ได้ชั่วคราว กรุณาลองใหม่" };
  }
}

function getRoleTier_(roleStr) {
  const r = String(roleStr || "").trim().toLowerCase();
  if (r === "super admin" || r === "superadmin" || r === "super_admin" || r === "owner") return "SUPER_ADMIN";
  if (r === "admin" || r === "hr" || r === "hr admin" || r === "hr_admin") return "HR";
  if (r === "project leader" || r === "leader") return "LEADER";
  return "EMPLOYEE";
}

function isEmployeeAdminRole_(roleStr) {
  const tier = getRoleTier_(roleStr);
  return tier === "SUPER_ADMIN" || tier === "HR";
}

function isActiveEmployee_(emp) {
  if (!emp) return false;
  const st = String(emp.status || "Active").trim().toLowerCase();
  return st === "" || st === "active" || st === "ทำงาน";
}

function getCachedAdminUsers_() {
  return getCachedSheetData("CACHE_ADMIN_USERS", function () {
    const sheet = getOrCreateSheet("Admin_Users", ADMIN_USERS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    const list = [];
    for (let i = 1; i < rows.length; i++) {
      const username = String(rows[i][0] || "").trim();
      if (!username) continue;
      list.push({
        rowIndex: i + 1,
        username: username,
        usernameLower: username.toLowerCase(),
        password: String(rows[i][1] !== undefined && rows[i][1] !== null ? rows[i][1] : "").replace(/^'/, ""),
        displayName: String(rows[i][2] || username).trim(),
        role: String(rows[i][3] || "Admin").trim(),
        status: String(rows[i][4] || "Active").trim()
      });
    }
    return list;
  }, 180);
}

function logSystemError_(context, err) {
  const msg = err && err.message ? String(err.message) : String(err || "Unknown error");
  const stack = err && err.stack ? String(err.stack).slice(0, 1000) : "";
  Logger.log("[ERROR] " + context + ": " + msg);
  try {
    const sheet = getOrCreateSheet("System_Errors", SYSTEM_ERRORS_HEADERS);
    const ts = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm:ss");
    sheet.appendRow(["'" + ts, sanitizeSheetCell_(String(context || "").slice(0, 120)), sanitizeSheetCell_(msg.slice(0, 500)), sanitizeSheetCell_(stack)]);
    if (sheet.getLastRow() > 1005) {
      sheet.deleteRows(2, sheet.getLastRow() - 501);
    }
  } catch (e) {
    Logger.log("logSystemError_ secondary error: " + e);
  }
}

function appendAuditLog_(authOrActor, action, target, beforeVal, afterVal, reason) {
  try {
    const sheet = getOrCreateSheet("Audit_Log", AUDIT_LOG_HEADERS);
    const ts = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm:ss");
    let actor = "System";
    let actorRole = "System";
    if (authOrActor && typeof authOrActor === "object") {
      actor = String(authOrActor.displayName || authOrActor.actor || authOrActor.username || "System").trim();
      actorRole = String(authOrActor.role || authOrActor.roleTier || "System").trim();
    } else if (typeof authOrActor === "string" && authOrActor.trim()) {
      actor = authOrActor.trim();
    }
    const fmt = function (v) {
      if (v === undefined || v === null || v === "") return "";
      const s = typeof v === "string" ? v : JSON.stringify(v);
      return sanitizeSheetCell_(s.slice(0, 800));
    };
    sheet.appendRow([
      "'" + ts,
      sanitizeSheetCell_(actor),
      sanitizeSheetCell_(actorRole),
      sanitizeSheetCell_(String(action || "").trim()),
      sanitizeSheetCell_(String(target || "").trim()),
      fmt(beforeVal),
      fmt(afterVal),
      sanitizeSheetCell_(String(reason || "").trim().slice(0, 500))
    ]);
  } catch (e) {
    Logger.log("appendAuditLog_ error: " + e);
  }
}

function hasApprovedWfhToday_(empId, businessDateIso) {
  const targetEmp = String(empId || "").trim().toUpperCase();
  const targetDate = String(businessDateIso || "").trim();
  if (!targetEmp || !targetDate) return false;
  try {
    const sheet = getOrCreateSheet("Corrections", ["ReqID", "EmpID", "Name", "ReqType", "TargetDate", "TargetTime", "WorkType", "Reason", "Status", "CreatedAt", "Approved_By"]);
    const rows = sheet.getDataRange().getValues();
    for (let i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][1] || "").trim().toUpperCase() !== targetEmp) continue;
      const rDate = formatSheetDateISO(rows[i][4]);
      if (rDate !== targetDate) continue;
      const reqType = String(rows[i][3] || "").trim();
      const workType = String(rows[i][6] || "").trim();
      const status = String(rows[i][8] || "").trim();
      const isWfhReq = reqType.indexOf("WFH") !== -1 || workType.toUpperCase() === "WFH";
      if (isWfhReq && (status === "Approved" || status === "อนุมัติ")) {
        return true;
      }
    }
  } catch (e) {
    logSystemError_("hasApprovedWfhToday_", e);
  }
  return false;
}

function handleChangeEmployeePin(body) {
  const userId = String((body && body.userId) || "").trim();
  const currentPin = String((body && body.currentPin) !== undefined ? body.currentPin : "").trim();
  const newPin = String((body && body.newPin) !== undefined ? body.newPin : "").trim();
  if (!userId) return { status: "error", message: "ไม่พบบัญชีผู้ใช้" };
  if (!/^\d{4,6}$/.test(newPin)) {
    return { status: "error", message: "รหัส PIN ใหม่ต้องเป็นตัวเลข 4–6 หลักเท่านั้น" };
  }
  const rlKey = "PIN_CHG_" + sha256Hex_(userId).slice(0, 20);
  const rl = checkRateLimit_(rlKey, 5, 600);
  if (rl.blocked) return { status: "error", message: rl.message };

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === userId) {
        const empStatus = String(rows[i][10] || "Active").trim().toLowerCase();
        if (empStatus && empStatus !== "active" && empStatus !== "ทำงาน") {
          return { status: "error", message: "บัญชีนี้ถูกระงับการใช้งานแล้ว" };
        }
        const rawStored = rows[i][5];
        const storedPin = (rawStored === undefined || rawStored === null || String(rawStored).trim() === "") ? "1234" : String(rawStored).replace(/^'/, "").trim();
        const check = verifySecret_(currentPin, storedPin);
        if (!check.valid) {
          recordFailedAttempt_(rlKey, 600);
          return { status: "error", message: "รหัส PIN ปัจจุบันไม่ถูกต้อง" };
        }
        clearRateLimit_(rlKey);
        sheet.getRange(i + 1, 6).setValue("'" + hashSecret_(newPin));
        invalidateCache(["CACHE_EMPLOYEES"]);
        invalidateUserInfoCache_(userId);
        appendAuditLog_({ displayName: String(rows[i][2] || rows[i][1]), role: "Employee" }, "CHANGE_PIN", String(rows[i][1]), "", "", "Self-service PIN change");
        return { status: "success", message: "เปลี่ยนรหัส PIN เรียบร้อยแล้ว" };
      }
    }
    return { status: "error", message: "ไม่พบข้อมูลพนักงาน" };
  });
}

function handleResetEmployeePin(body, auth) {
  const empId = String((body && body.empId) || "").trim().toUpperCase();
  const newPin = String((body && body.newPin) || "1234").trim();
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงาน" };
  if (!/^\d{4,6}$/.test(newPin)) {
    return { status: "error", message: "รหัส PIN ต้องเป็นตัวเลข 4–6 หลักเท่านั้น" };
  }
  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1] || "").trim().toUpperCase() === empId) {
        const targetRole = String(rows[i][4] || "Employee").trim();
        if (getRoleTier_(targetRole) === "SUPER_ADMIN" && (!auth || auth.roleTier !== "SUPER_ADMIN")) {
          return { status: "error", code: "FORBIDDEN", message: "เฉพาะ Super Admin เท่านั้นที่รีเซ็ต PIN ของ Super Admin ได้" };
        }
        sheet.getRange(i + 1, 6).setValue("'" + hashSecret_(newPin));
        invalidateCache(["CACHE_EMPLOYEES"]);
        invalidateUserInfoCache_(String(rows[i][0] || "").trim());
        appendAuditLog_(auth, "RESET_PIN", empId, "", "", String((body && body.reason) || "Admin reset PIN"));
        return { status: "success", message: "รีเซ็ต PIN ของ " + empId + " เรียบร้อยแล้ว" };
      }
    }
    return { status: "error", message: "ไม่พบรหัสพนักงาน " + empId };
  });
}

function handleGetAdminUsers() {
  const list = getCachedAdminUsers_().map(function (u) {
    return {
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      status: u.status,
      isHashed: String(u.password || "").indexOf("sha256$") === 0
    };
  });
  return { status: "success", adminUsers: list };
}

function handleSaveAdminUser(body, auth) {
  const username = String((body && body.username) || "").trim();
  const originalUsername = String((body && body.originalUsername) || username).trim().toLowerCase();
  const password = String((body && body.password) !== undefined ? body.password : "");
  const displayName = String((body && body.displayName) || username).trim();
  const role = String((body && body.role) || "Admin").trim();
  const status = String((body && body.status) || "Active").trim() === "Disabled" ? "Disabled" : "Active";

  if (!username || !/^[A-Za-z0-9._@-]{3,40}$/.test(username)) {
    return { status: "error", message: "ชื่อผู้ใช้ต้องยาว 3–40 ตัวอักษร (ภาษาอังกฤษ/ตัวเลข/._@-)" };
  }
  if (!displayName) {
    return { status: "error", message: "กรุณาระบุชื่อที่แสดง (Display Name)" };
  }
  const safeRole = getRoleTier_(role) === "SUPER_ADMIN" ? "Super Admin" : "Admin";

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Admin_Users", ADMIN_USERS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    let targetRow = -1;
    let activeSuperAdmins = 0;
    for (let i = 1; i < rows.length; i++) {
      const u = String(rows[i][0] || "").trim().toLowerCase();
      if (!u) continue;
      const rTier = getRoleTier_(rows[i][3]);
      const rSt = String(rows[i][4] || "Active").trim();
      if (rTier === "SUPER_ADMIN" && rSt === "Active") activeSuperAdmins++;
      if (u === originalUsername) targetRow = i + 1;
      else if (u === username.toLowerCase()) {
        return { status: "error", message: "ชื่อผู้ใช้ " + username + " ถูกใช้งานแล้ว" };
      }
    }

    if (targetRow !== -1) {
      const exRow = rows[targetRow - 1];
      const wasActiveSuper = getRoleTier_(exRow[3]) === "SUPER_ADMIN" && String(exRow[4] || "Active").trim() === "Active";
      const willBeActiveSuper = safeRole === "Super Admin" && status === "Active";
      if (wasActiveSuper && !willBeActiveSuper && activeSuperAdmins <= 1) {
        return { status: "error", message: "ไม่สามารถปิดใช้งานหรือลดสิทธิ์ Super Admin คนสุดท้ายได้" };
      }
      const existingPassRaw = String(exRow[1] === undefined || exRow[1] === null ? "" : exRow[1]).replace(/^'/, "");
      const nextPass = password ? ("'" + hashSecret_(password)) : ("'" + existingPassRaw);
      sheet.getRange(targetRow, 1, 1, 5).setValues([[
        sanitizeSheetCell_(username),
        nextPass,
        sanitizeSheetCell_(displayName),
        safeRole,
        status
      ]]);
      invalidateCache(["CACHE_ADMIN_USERS"]);
      appendAuditLog_(auth, "UPDATE_ADMIN_USER", username, { role: exRow[3], status: exRow[4] }, { role: safeRole, status: status, passwordChanged: Boolean(password) }, "");
      return { status: "success", message: "อัปเดตบัญชีผู้บริหาร " + username + " เรียบร้อยแล้ว" };
    }

    if (password.length < 6) {
      return { status: "error", message: "รหัสผ่านสำหรับบัญชีใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร" };
    }
    sheet.appendRow([
      sanitizeSheetCell_(username),
      "'" + hashSecret_(password),
      sanitizeSheetCell_(displayName),
      safeRole,
      status
    ]);
    invalidateCache(["CACHE_ADMIN_USERS"]);
    appendAuditLog_(auth, "CREATE_ADMIN_USER", username, "", { role: safeRole, status: status }, "");
    return { status: "success", message: "เพิ่มบัญชีผู้บริหาร " + username + " เรียบร้อยแล้ว" };
  });
}

function handleDeleteAdminUser(body, auth) {
  const targetUser = String((body && body.username) || "").trim().toLowerCase();
  if (!targetUser) return { status: "error", message: "กรุณาระบุชื่อผู้ใช้ที่ต้องการลบ" };
  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Admin_Users", ADMIN_USERS_HEADERS);
    const rows = sheet.getDataRange().getValues();
    let targetRow = -1;
    let activeSuperAdmins = 0;
    for (let i = 1; i < rows.length; i++) {
      const u = String(rows[i][0] || "").trim().toLowerCase();
      if (!u) continue;
      if (getRoleTier_(rows[i][3]) === "SUPER_ADMIN" && String(rows[i][4] || "Active").trim() === "Active") activeSuperAdmins++;
      if (u === targetUser) targetRow = i + 1;
    }
    if (targetRow === -1) return { status: "error", message: "ไม่พบบัญชีผู้ใช้ " + targetUser };
    const ex = rows[targetRow - 1];
    if (getRoleTier_(ex[3]) === "SUPER_ADMIN" && String(ex[4] || "Active").trim() === "Active" && activeSuperAdmins <= 1) {
      return { status: "error", message: "ไม่สามารถลบบัญชี Super Admin คนสุดท้ายได้" };
    }
    sheet.deleteRow(targetRow);
    invalidateCache(["CACHE_ADMIN_USERS"]);
    appendAuditLog_(auth, "DELETE_ADMIN_USER", String(ex[0]), { role: ex[3], status: ex[4] }, "", String((body && body.reason) || ""));
    return { status: "success", message: "ลบบัญชีผู้บริหาร " + ex[0] + " เรียบร้อยแล้ว" };
  });
}

function handleSaveSystemSettings(body, auth) {
  const props = PropertiesService.getScriptProperties();
  const changes = {};
  if (body.wfhRequireApproval !== undefined) {
    const val = (body.wfhRequireApproval === true || String(body.wfhRequireApproval).toLowerCase() === "true") ? "true" : "false";
    props.setProperty("WFH_REQUIRE_APPROVAL", val);
    changes.WFH_REQUIRE_APPROVAL = val;
  }
  if (body.strictLiffToken !== undefined) {
    const val = (body.strictLiffToken === true || String(body.strictLiffToken).toLowerCase() === "true") ? "true" : "false";
    props.setProperty("STRICT_LIFF_TOKEN", val);
    changes.STRICT_LIFF_TOKEN = val;
  }
  if (body.webhookSecret !== undefined && String(body.webhookSecret).trim() !== "") {
    const ws = String(body.webhookSecret).trim();
    if (ws === "__CLEAR__") {
      props.deleteProperty("WEBHOOK_SECRET");
      changes.WEBHOOK_SECRET = "CLEARED";
    } else if (ws.length >= 8) {
      props.setProperty("WEBHOOK_SECRET", ws);
      changes.WEBHOOK_SECRET = "UPDATED";
    } else {
      return { status: "error", message: "WEBHOOK_SECRET ต้องยาวอย่างน้อย 8 ตัวอักษร" };
    }
  }
  if (body.kioskApiKey !== undefined && String(body.kioskApiKey).trim() !== "") {
    const kk = String(body.kioskApiKey).trim();
    if (kk === "__CLEAR__") {
      props.deleteProperty("KIOSK_API_KEY");
      changes.KIOSK_API_KEY = "CLEARED";
    } else if (kk.length >= 8) {
      props.setProperty("KIOSK_API_KEY", kk);
      changes.KIOSK_API_KEY = "UPDATED";
    } else {
      return { status: "error", message: "KIOSK_API_KEY ต้องยาวอย่างน้อย 8 ตัวอักษร" };
    }
  }
  if (body.appBaseUrl !== undefined && String(body.appBaseUrl).trim()) {
    props.setProperty("APP_BASE_URL", String(body.appBaseUrl).trim());
    changes.APP_BASE_URL = String(body.appBaseUrl).trim();
  }
  invalidateCache(["CACHE_SETTINGS", "CACHE_ADMIN_DATA"]);
  appendAuditLog_(auth, "UPDATE_SYSTEM_SETTINGS", "ScriptProperties", "", changes, "");
  return {
    status: "success",
    message: "บันทึกการตั้งค่าระบบเรียบร้อยแล้ว",
    changes: changes
  };
}

function handleRequestCancelApprovedLeave_(body) {
  const userId = String((body && body.userId) || "").trim();
  const leaveId = String((body && body.leaveId) || "").trim();
  if (!userId || !leaveId) {
    return { status: "error", message: "ข้อมูลไม่ครบถ้วน (ต้องระบุ userId และ leaveId)" };
  }
  const emp = findEmployeeByUserId(userId);
  if (!emp || !isActiveEmployee_(emp)) {
    return { status: "error", message: "ไม่พบข้อมูลพนักงานที่ใช้งานอยู่" };
  }
  let cancelNotifyPayload = null;
  const res = withScriptLock_(function () {
    const leaveSheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
    const rows = leaveSheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === leaveId) {
        const rowEmpId = String(rows[i][1] || "").trim().toUpperCase();
        if (rowEmpId !== String(emp.empId || "").trim().toUpperCase()) {
          return { status: "error", message: "คุณไม่มีสิทธิ์ขอยกเลิกใบลาของพนักงานท่านอื่น" };
        }
        const curStatus = String(rows[i][6] || "").trim();
        if (curStatus !== "Approved" && curStatus !== "อนุมัติ") {
          return { status: "error", message: "สามารถขอยกเลิกได้เฉพาะใบลาที่อนุมัติแล้วเท่านั้น (สถานะปัจจุบัน: " + curStatus + ")" };
        }
        leaveSheet.getRange(i + 1, 7).setValue("CancelRequested");
        updateUnifiedRequestStatus(leaveId, "CancelRequested");
        invalidateUserInfoCache_(emp.userId);
        cancelNotifyPayload = {
          leaveId: leaveId,
          empId: emp.empId,
          name: String(rows[i][2] || emp.name).trim(),
          nickname: emp.nickname || "",
          department: emp.department || "Production",
          leaveType: String(rows[i][3] || "").trim(),
          startDate: formatSheetDateISO(rows[i][4]),
          endDate: formatSheetDateISO(rows[i][5])
        };
        return {
          status: "success",
          message: "ส่งคำขอยกเลิกใบลา #" + leaveId + " ให้หัวหน้าอนุมัติทาง LINE เรียบร้อยแล้ว"
        };
      }
    }
    return { status: "error", message: "ไม่พบรหัสใบลา " + leaveId };
  });
  if (cancelNotifyPayload) {
    notifyAdminsCancelLeaveRequest(cancelNotifyPayload);
  }
  return res;
}

// ============================================================================
// 📊 PHASE 2: Historical Data Engine, Manual Adjustments, Payroll e-Slip & Audit
// ============================================================================

function formatPayrollYearMonth_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "yyyy-MM");
  }
  const s = String(val || "").replace(/^'/, "").trim();
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  if (/^\d{4}\/\d{2}/.test(s)) return s.slice(0, 7).replace("/", "-");
  return "";
}

function calcThaiSso2026_(baseSalary) {
  const base = Math.max(0, Number(baseSalary || 0));
  return Math.min(875, Math.round(Math.min(base, 17500) * 0.05));
}

function calcNetPay_(r) {
  const earn = Number(r.baseSalary || 0) + Number(r.allowance || 0) + Number(r.otBonus || 0) + Number(r.otherIncome || 0);
  const ded = Number(r.lateDeduction || 0) + Number(r.absentDeduction || 0) + Number(r.sso || 0) + Number(r.tax || 0) + Number(r.otherDeduction || 0);
  return Math.max(0, Math.round((earn - ded) * 100) / 100);
}

function listMonthKeysBetween_(startIso, endIso) {
  const s = String(startIso || "").slice(0, 7);
  const e = String(endIso || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(s) || !/^\d{4}-\d{2}$/.test(e)) {
    return [Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM")];
  }
  let sy = parseInt(s.slice(0, 4), 10), sm = parseInt(s.slice(5, 7), 10);
  const ey = parseInt(e.slice(0, 4), 10), em = parseInt(e.slice(5, 7), 10);
  if (sy > ey || (sy === ey && sm > em)) return [e];
  const out = [];
  while ((sy < ey || (sy === ey && sm <= em)) && out.length < 36) {
    out.push(sy + "-" + ("0" + sm).slice(-2));
    sm++;
    if (sm > 12) { sm = 1; sy++; }
  }
  return out;
}

function listAvailableLogMonths_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const curYm = getBusinessDateAndYearMonth(new Date()).yearMonth;
  const set = {};
  set[curYm] = true;
  for (let i = 0; i < sheets.length; i++) {
    const nm = sheets[i].getName();
    const m = nm.match(/^Logs_(\d{4})_(\d{2})$/);
    if (m) set[m[1] + "-" + m[2]] = true;
  }
  return Object.keys(set).sort(function(a, b) { return b.localeCompare(a); });
}

function readMonthlyLogsRange_(startIso, endIso) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const months = listMonthKeysBetween_(startIso, endIso);
  const results = [];
  const missingMonths = [];

  for (let mi = 0; mi < months.length; mi++) {
    const ym = months[mi];
    const sheet = ss.getSheetByName("Logs_" + ym.replace("-", "_"));
    if (!sheet) {
      missingMonths.push(ym);
      continue;
    }
    if (sheet.getLastRow() <= 1) continue;
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      const bDate = formatSheetDateISO(rows[i][0]);
      if (!bDate) continue;
      if (startIso && bDate < startIso) continue;
      if (endIso && bDate > endIso) continue;
      const status = String(rows[i][7] || "").trim();
      const rawWt = String(rows[i][3] || "").trim();
      const workType = (rawWt.toLowerCase() === "leave" || status === "Leave") ? "Leave" : normalizeWorkType_(rawWt || "Office");
      results.push({
        businessDate: bDate,
        empId: String(rows[i][1] || "").trim(),
        name: String(rows[i][2] || "").trim(),
        workType: workType,
        projectName: String(rows[i][4] || "").trim(),
        checkIn: formatSheetTime(rows[i][5]),
        checkOut: formatSheetTime(rows[i][6]),
        status: status,
        lateMinutes: Number(rows[i][8] || 0),
        isEarlyBird: String(rows[i][9] || "").toUpperCase() === "TRUE" || rows[i][9] === true,
        isExtraEffort: String(rows[i][10] || "").toUpperCase() === "TRUE" || rows[i][10] === true,
        locationNote: String(rows[i][11] || "").trim()
      });
    }
  }

  // Fallback to legacy "Logs" sheet ONLY for months missing Logs_YYYY_MM
  if (missingMonths.length > 0) {
    const legacy = ss.getSheetByName("Logs");
    if (legacy && legacy.getLastRow() > 1) {
      const mSet = {};
      missingMonths.forEach(function(m) { mSet[m] = true; });
      const lRows = legacy.getDataRange().getValues();
      const aggMap = {};
      for (let i = 1; i < lRows.length; i++) {
        const bDate = formatSheetDateISO(lRows[i][1]);
        if (!bDate || !mSet[bDate.slice(0, 7)]) continue;
        if (startIso && bDate < startIso) continue;
        if (endIso && bDate > endIso) continue;
        const empId = String(lRows[i][3] || "").trim();
        if (!empId) continue;
        const key = bDate + "|" + empId.toUpperCase();
        const t = formatSheetTime(lRows[i][2]);
        const typ = String(lRows[i][5] || "").trim();
        const wt = normalizeWorkType_(lRows[i][8] || "Office");
        if (!aggMap[key]) {
          aggMap[key] = {
            businessDate: bDate,
            empId: empId,
            name: String(lRows[i][4] || "").trim(),
            workType: wt,
            projectName: String(lRows[i][6] || "").trim(),
            checkIn: "",
            checkOut: "",
            status: "Legacy",
            lateMinutes: 0,
            isEarlyBird: false,
            isExtraEffort: false,
            locationNote: String(lRows[i][7] || "").trim()
          };
        }
        if (typ.indexOf("เข้า") !== -1 || typ.toLowerCase().indexOf("in") !== -1) {
          if (!aggMap[key].checkIn || t < aggMap[key].checkIn) aggMap[key].checkIn = t;
        } else if (typ.indexOf("ออก") !== -1 || typ.toLowerCase().indexOf("out") !== -1) {
          if (!aggMap[key].checkOut || t > aggMap[key].checkOut) aggMap[key].checkOut = t;
        }
      }
      Object.keys(aggMap).forEach(function(k) { results.push(aggMap[k]); });
    }
  }

  return results;
}

function getHolidayInfoForDate_(dateIso) {
  const map = getHolidayDateMap();
  const holidayName = map[dateIso] || "";
  const hybridMap = getHybridDateMap();
  const hybridName = hybridMap[dateIso] || "";
  const dt = new Date(dateIso + "T12:00:00+07:00");
  const dow = isNaN(dt.getTime()) ? -1 : dt.getDay();
  const isWeekend = (dow === 0 || dow === 6);
  return {
    isWeekend: isWeekend,
    isHoliday: Boolean(holidayName),
    holidayName: holidayName,
    isHybrid: Boolean(hybridName),
    hybridName: hybridName,
    dayOfWeek: dow,
    isWorkingDay: !isWeekend && !holidayName
  };
}

function readAllLeavesRows_() {
  const sheet = getOrCreateSheet("Leaves", ["LeaveID", "EmpID", "Name", "LeaveType", "StartDate", "EndDate", "Status", "Reason", "Approved_By"]);
  if (sheet.getLastRow() <= 1) return [];
  const rows = sheet.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const id = String(rows[i][0] || "").trim();
    if (!id) continue;
    out.push({
      leaveId: id,
      empId: String(rows[i][1] || "").trim().toUpperCase(),
      name: String(rows[i][2] || "").trim(),
      leaveType: String(rows[i][3] || "").trim(),
      startDate: formatSheetDateISO(rows[i][4]),
      endDate: formatSheetDateISO(rows[i][5]),
      status: String(rows[i][6] || "").trim(),
      reason: String(rows[i][7] || "").trim(),
      approvedBy: String(rows[i][8] || "").trim()
    });
  }
  return out;
}

function countWorkingDaysBetweenClamped_(startIso, endIso, minIso, maxIso, holidayMap) {
  const sStr = (startIso > minIso) ? startIso : minIso;
  const eStr = (endIso < maxIso) ? endIso : maxIso;
  if (!sStr || !eStr || sStr > eStr) return 0;
  const start = new Date(sStr + "T12:00:00+07:00");
  const end = new Date(eStr + "T12:00:00+07:00");
  let count = 0;
  const cur = new Date(start.getTime());
  while (cur <= end) {
    const dow = cur.getDay();
    const iso = Utilities.formatDate(cur, TIMEZONE, "yyyy-MM-dd");
    if (dow !== 0 && dow !== 6 && !(holidayMap && holidayMap[iso])) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

function handleGetDailyOverview(params) {
  const p = params || {};
  const biz = getBusinessDateAndYearMonth(new Date());
  const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "").trim())
    ? String(p.date).trim()
    : biz.businessDateIso;

  const dayInfo = getHolidayInfoForDate_(dateIso);
  const emps = getCachedEmployeesList_();
  const empMap = {};
  emps.forEach(function(e) {
    empMap[String(e.empId || "").trim().toUpperCase()] = e;
  });

  const logs = readMonthlyLogsRange_(dateIso, dateIso);
  const logByEmp = {};
  logs.forEach(function(l) {
    logByEmp[l.empId.toUpperCase()] = l;
  });

  const projects = getProjectsList_({ date: dateIso });
  const leavesAll = readAllLeavesRows_();
  const leaveByEmp = {};
  leavesAll.forEach(function(l) {
    if ((l.status === "Approved" || l.status === "อนุมัติ") && l.startDate && l.endDate && l.startDate <= dateIso && dateIso <= l.endDate) {
      leaveByEmp[l.empId] = l;
    }
  });

  const isToday = (dateIso === biz.businessDateIso);
  const items = [];
  const kpi = {
    totalStaff: 0, present: 0, office: 0, wfh: 0, onLocation: 0,
    earlyBird: 0, late: 0, extraEffort: 0, leave: 0, missingCheckout: 0, missingCheckin: 0, absent: 0
  };

  emps.forEach(function(emp) {
    const idU = String(emp.empId || "").trim().toUpperCase();
    const log = logByEmp[idU] || null;
    const lv = leaveByEmp[idU] || null;
    const active = isActiveEmployee_(emp);
    if (!active && !log && !lv) return;

    kpi.totalStaff++;
    const displayName = emp.displayName || formatEmpDisplayName(emp.name, emp.nickname);
    let state = "absent";
    if (log && log.status !== "Leave" && (log.checkIn || log.checkOut)) {
      state = "present";
      kpi.present++;
      if (log.workType === "WFH") kpi.wfh++;
      else if (log.workType === "On Location") kpi.onLocation++;
      else kpi.office++;
      if (log.isEarlyBird) kpi.earlyBird++;
      if (log.lateMinutes > 0 || log.status === "Late Check-in") kpi.late++;
      if (log.isExtraEffort) kpi.extraEffort++;
      if (!log.checkIn && log.checkOut) kpi.missingCheckin++;
      if (log.checkIn && !log.checkOut && !isToday) kpi.missingCheckout++;
    } else if (lv || (log && log.status === "Leave")) {
      state = "leave";
      kpi.leave++;
    } else if (dayInfo.isWorkingDay) {
      kpi.absent++;
    } else {
      state = "dayoff";
    }

    items.push({
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: displayName,
      department: emp.department || "",
      role: emp.role || "Employee",
      empStatus: emp.status || "Active",
      state: state,
      workType: log ? log.workType : (lv ? "Leave" : ""),
      projectName: log ? log.projectName : (lv ? lv.leaveType : ""),
      checkIn: log ? log.checkIn : "",
      checkOut: log ? log.checkOut : "",
      logStatus: log ? log.status : (lv ? ("Leave: " + lv.leaveType) : (dayInfo.isWorkingDay ? "Absent" : (dayInfo.isHoliday ? "Holiday" : "Weekend"))),
      lateMinutes: log ? log.lateMinutes : 0,
      isEarlyBird: log ? log.isEarlyBird : false,
      isExtraEffort: log ? log.isExtraEffort : false,
      locationNote: log ? log.locationNote : "",
      leaveType: lv ? lv.leaveType : "",
      leaveReason: lv ? lv.reason : ""
    });
  });

  // Sort: present late/missing first? Clean EmpID sort
  items.sort(function(a, b) {
    return String(a.empId || "").localeCompare(String(b.empId || ""), undefined, { numeric: true });
  });

  return {
    status: "success",
    date: dateIso,
    dayInfo: dayInfo,
    projects: projects,
    kpi: kpi,
    rows: items,
    availableMonths: listAvailableLogMonths_()
  };
}

function handleGetAttendanceLogs(params) {
  const p = params || {};
  const biz = getBusinessDateAndYearMonth(new Date());
  const defaultYm = biz.yearMonth;
  let startDate = String(p.startDate || "").trim();
  let endDate = String(p.endDate || "").trim();
  if (!startDate && p.month && /^\d{4}-\d{2}$/.test(String(p.month).trim())) {
    const m = String(p.month).trim();
    const y = parseInt(m.slice(0, 4), 10), mo = parseInt(m.slice(5, 7), 10);
    const lastDay = new Date(y, mo, 0).getDate();
    startDate = m + "-01";
    endDate = m + "-" + ("0" + lastDay).slice(-2);
  }
  if (!startDate) startDate = defaultYm + "-01";
  if (!endDate) endDate = biz.businessDateIso;

  const filterWtRaw = String(p.workType || "").trim();
  const filterWt = filterWtRaw ? (filterWtRaw.toLowerCase() === "leave" ? "Leave" : normalizeWorkType_(filterWtRaw)) : "";
  const filterDept = String(p.department || "").trim().toLowerCase();
  const filterStatus = String(p.status || "").trim().toLowerCase();
  const filterEmpId = String(p.empId || "").trim().toUpperCase();
  const search = String(p.search || "").trim().toLowerCase();
  const exportAll = (p.exportAll === true || String(p.exportAll || "").toLowerCase() === "true" || String(p.exportAll || "") === "1");

  const emps = getCachedEmployeesList_();
  const empMap = {};
  emps.forEach(function(e) {
    empMap[String(e.empId || "").trim().toUpperCase()] = e;
  });

  const rawLogs = readMonthlyLogsRange_(startDate, endDate);
  const filtered = [];
  for (let i = 0; i < rawLogs.length; i++) {
    const l = rawLogs[i];
    const emp = empMap[l.empId.toUpperCase()] || null;
    const dept = emp ? String(emp.department || "") : "";
    const displayName = emp ? (emp.displayName || formatEmpDisplayName(emp.name, emp.nickname)) : l.name;

    if (filterEmpId && l.empId.toUpperCase() !== filterEmpId) continue;
    if (filterWt && l.workType !== filterWt) continue;
    if (filterDept && dept.toLowerCase() !== filterDept) continue;
    if (filterStatus) {
      if (filterStatus === "late") {
        if (!(l.lateMinutes > 0 || l.status === "Late Check-in")) continue;
      } else if (filterStatus === "earlybird") {
        if (!l.isEarlyBird) continue;
      } else if (filterStatus === "extraeffort") {
        if (!l.isExtraEffort) continue;
      } else if (filterStatus === "missingout") {
        if (!(l.checkIn && !l.checkOut && l.businessDate !== biz.businessDateIso)) continue;
      } else if (filterStatus === "missingin") {
        if (!(!l.checkIn && l.checkOut)) continue;
      } else if (l.status.toLowerCase().indexOf(filterStatus) === -1) {
        continue;
      }
    }
    if (search) {
      const hay = (l.empId + " " + displayName + " " + l.name + " " + dept + " " + l.projectName + " " + l.locationNote).toLowerCase();
      if (hay.indexOf(search) === -1) continue;
    }

    filtered.push({
      businessDate: l.businessDate,
      empId: l.empId,
      name: l.name,
      displayName: displayName,
      department: dept,
      workType: l.workType,
      projectName: l.projectName,
      checkIn: l.checkIn,
      checkOut: l.checkOut,
      status: l.status,
      lateMinutes: l.lateMinutes,
      isEarlyBird: l.isEarlyBird,
      isExtraEffort: l.isExtraEffort,
      locationNote: l.locationNote
    });
  }

  filtered.sort(function(a, b) {
    if (a.businessDate !== b.businessDate) return b.businessDate.localeCompare(a.businessDate);
    return String(a.empId || "").localeCompare(String(b.empId || ""), undefined, { numeric: true });
  });

  const total = filtered.length;
  const pageSize = exportAll ? Math.max(1, total) : Math.max(10, Math.min(200, Number(p.pageSize || 50)));
  const page = exportAll ? 1 : Math.max(1, Number(p.page || 1));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = exportAll ? 0 : (safePage - 1) * pageSize;
  const pageRows = exportAll ? filtered : filtered.slice(startIdx, startIdx + pageSize);

  return {
    status: "success",
    startDate: startDate,
    endDate: endDate,
    total: total,
    page: safePage,
    pageSize: pageSize,
    totalPages: totalPages,
    logs: pageRows,
    availableMonths: listAvailableLogMonths_()
  };
}

function handleGetMonthlyReport(params) {
  const p = params || {};
  const biz = getBusinessDateAndYearMonth(new Date());
  let ym = String(p.month || p.yearMonth || "").trim();
  let startDate = String(p.startDate || "").trim();
  let endDate = String(p.endDate || "").trim();

  if (!startDate || !endDate) {
    if (!/^\d{4}-\d{2}$/.test(ym)) ym = biz.yearMonth;
    const y = parseInt(ym.slice(0, 4), 10), mo = parseInt(ym.slice(5, 7), 10);
    const lastDay = new Date(y, mo, 0).getDate();
    startDate = ym + "-01";
    endDate = ym + "-" + ("0" + lastDay).slice(-2);
  } else {
    ym = startDate.slice(0, 7);
  }

  const holidayMap = getHolidayDateMap();
  const emps = getCachedEmployeesList_();
  const logs = readMonthlyLogsRange_(startDate, endDate);
  const logsByEmp = {};
  logs.forEach(function(l) {
    const idU = l.empId.toUpperCase();
    if (!logsByEmp[idU]) logsByEmp[idU] = [];
    logsByEmp[idU].push(l);
  });

  const leavesAll = readAllLeavesRows_();
  const rules = getLeaveRules();
  const todayIso = biz.businessDateIso;
  const currentYear = todayIso.slice(0, 4);

  // Build leave usage map per employee: clamped to [startDate, endDate] AND full-year for balance
  const leaveRangeByEmp = {};
  const leaveYearByEmp = {};
  leavesAll.forEach(function(l) {
    if (l.status !== "Approved" && l.status !== "อนุมัติ") return;
    if (!l.startDate || !l.endDate) return;
    const isHalf = String(l.reason || "").indexOf("ครึ่งวัน") !== -1;

    // In-report range (clamped strictly to [startDate, endDate])
    const daysInRange = countWorkingDaysBetweenClamped_(l.startDate, l.endDate, startDate, endDate, holidayMap);
    if (daysInRange > 0) {
      const val = isHalf ? 0.5 : daysInRange;
      if (!leaveRangeByEmp[l.empId]) leaveRangeByEmp[l.empId] = { personal: 0, sick: 0, annual: 0, other: 0, total: 0 };
      if (l.leaveType === "ลากิจ") leaveRangeByEmp[l.empId].personal += val;
      else if (l.leaveType === "ลาป่วย") leaveRangeByEmp[l.empId].sick += val;
      else if (l.leaveType === "ลาพักร้อน") leaveRangeByEmp[l.empId].annual += val;
      else leaveRangeByEmp[l.empId].other += val;
      leaveRangeByEmp[l.empId].total += val;
    }

    // Current year for live remaining leave balance
    const daysInYr = countWorkingDaysInYear(l.startDate, l.endDate, currentYear);
    if (daysInYr > 0) {
      const valYr = isHalf ? 0.5 : daysInYr;
      if (!leaveYearByEmp[l.empId]) leaveYearByEmp[l.empId] = { "ลากิจ": 0, "ลาป่วย": 0, "ลาพักร้อน": 0 };
      if (leaveYearByEmp[l.empId][l.leaveType] !== undefined) leaveYearByEmp[l.empId][l.leaveType] += valYr;
    }
  });

  const rows = [];
  const deptFilter = String(p.department || "").trim().toLowerCase();
  const workingDaysInRange = countWorkingDaysBetweenClamped_(startDate, endDate, startDate, endDate, holidayMap);

  emps.forEach(function(emp) {
    const idU = String(emp.empId || "").trim().toUpperCase();
    const empLogs = logsByEmp[idU] || [];
    const empLv = leaveRangeByEmp[idU] || { personal: 0, sick: 0, annual: 0, other: 0, total: 0 };
    const active = isActiveEmployee_(emp);
    if (!active && empLogs.length === 0 && empLv.total === 0) return;
    if (deptFilter && String(emp.department || "").toLowerCase() !== deptFilter) return;

    let workDays = 0, officeDays = 0, wfhDays = 0, onLocDays = 0;
    let earlyBird = 0, lateCount = 0, lateMinutes = 0, extraEffort = 0, missingIn = 0, missingOut = 0;

    empLogs.forEach(function(l) {
      if (l.status === "Leave") return;
      if (l.checkIn || l.checkOut) {
        workDays++;
        if (l.workType === "WFH") wfhDays++;
        else if (l.workType === "On Location") onLocDays++;
        else officeDays++;
      }
      if (l.isEarlyBird) earlyBird++;
      if (l.lateMinutes > 0 || l.status === "Late Check-in") {
        lateCount++;
        lateMinutes += Number(l.lateMinutes || 0);
      }
      if (l.isExtraEffort) extraEffort++;
      if (!l.checkIn && l.checkOut) missingIn++;
      if (l.checkIn && !l.checkOut && l.businessDate !== todayIso) missingOut++;
    });

    const elig = evaluateLeaveEligibility(emp, rules);
    const annualBase = getAnnualQuotaByTenure(elig.tenure, rules.annualQuota);
    const adj = getLeaveBalanceAdjustment_(emp.empId, currentYear);
    const baseP = Math.max(0, Number(rules.personalQuota) + adj.personal);
    const baseS = Math.max(0, Number(rules.sickQuota) + adj.sick);
    const baseA = Math.max(0, annualBase + adj.annual);
    const usedYr = leaveYearByEmp[idU] || { "ลากิจ": 0, "ลาป่วย": 0, "ลาพักร้อน": 0 };

    rows.push({
      empId: emp.empId,
      name: emp.name,
      nickname: emp.nickname || "",
      displayName: emp.displayName || formatEmpDisplayName(emp.name, emp.nickname),
      department: emp.department || "",
      role: emp.role || "Employee",
      empStatus: emp.status || "Active",
      workDays: workDays,
      officeDays: officeDays,
      wfhDays: wfhDays,
      onLocationDays: onLocDays,
      earlyBirdCount: earlyBird,
      lateCount: lateCount,
      lateMinutes: lateMinutes,
      extraEffortCount: extraEffort,
      missingInCount: missingIn,
      missingOutCount: missingOut,
      leavePersonal: empLv.personal,
      leaveSick: empLv.sick,
      leaveAnnual: empLv.annual,
      leaveOther: empLv.other,
      leaveTotal: empLv.total,
      balPersonal: Math.max(0, baseP - usedYr["ลากิจ"]),
      balSick: Math.max(0, baseS - usedYr["ลาป่วย"]),
      balAnnual: Math.max(0, baseA - usedYr["ลาพักร้อน"]),
      basePersonal: baseP,
      baseSick: baseS,
      baseAnnual: baseA,
      tenureLabel: (elig.tenure && elig.tenure.label) || ""
    });
  });

  rows.sort(function(a, b) {
    return String(a.empId || "").localeCompare(String(b.empId || ""), undefined, { numeric: true });
  });

  return {
    status: "success",
    yearMonth: ym,
    startDate: startDate,
    endDate: endDate,
    workingDaysInRange: workingDaysInRange,
    rows: rows,
    availableMonths: listAvailableLogMonths_()
  };
}

function handleGetMyAttendanceHistory(userId, yearMonthOpt) {
  const uid = String(userId || "").trim();
  const emp = findEmployeeByUserId(uid);
  if (!emp) return { status: "unregistered", message: "ไม่พบข้อมูลพนักงาน" };
  if (!isActiveEmployee_(emp)) return { status: "inactive", message: "บัญชีนี้ถูกระงับหรือพ้นสภาพพนักงานแล้ว" };

  const biz = getBusinessDateAndYearMonth(new Date());
  const ym = (yearMonthOpt && /^\d{4}-\d{2}$/.test(String(yearMonthOpt).trim()))
    ? String(yearMonthOpt).trim()
    : biz.yearMonth;

  const y = parseInt(ym.slice(0, 4), 10), mo = parseInt(ym.slice(5, 7), 10);
  const lastDay = new Date(y, mo, 0).getDate();
  const startIso = ym + "-01";
  const endIso = ym + "-" + ("0" + lastDay).slice(-2);

  const idU = String(emp.empId || "").trim().toUpperCase();
  const allLogs = readMonthlyLogsRange_(startIso, endIso).filter(function(l) {
    return l.empId.toUpperCase() === idU;
  });
  allLogs.sort(function(a, b) { return b.businessDate.localeCompare(a.businessDate); });

  let workDays = 0, earlyBird = 0, lateCount = 0, lateMinutes = 0, extraEffort = 0, missingOut = 0, leaveDays = 0;
  allLogs.forEach(function(l) {
    if (l.status === "Leave") { leaveDays++; return; }
    if (l.checkIn || l.checkOut) workDays++;
    if (l.isEarlyBird) earlyBird++;
    if (l.lateMinutes > 0 || l.status === "Late Check-in") { lateCount++; lateMinutes += Number(l.lateMinutes || 0); }
    if (l.isExtraEffort) extraEffort++;
    if (l.checkIn && !l.checkOut && l.businessDate !== biz.businessDateIso) missingOut++;
  });

  return {
    status: "success",
    yearMonth: ym,
    availableMonths: listAvailableLogMonths_(),
    stats: {
      totalDays: workDays,
      earlyBirdCount: earlyBird,
      lateCount: lateCount,
      lateMinutes: lateMinutes,
      extraEffortCount: extraEffort,
      missingCheckoutCount: missingOut,
      leaveDays: leaveDays
    },
    logs: allLogs
  };
}

function handleAdjustAttendanceLog(body, auth) {
  const b = body || {};
  const empId = String(b.empId || "").trim();
  const dateIso = String(b.date || b.businessDate || "").trim();
  const reason = sanitizeSheetCell_(String(b.reason || "").trim());
  if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return { status: "error", message: "กรุณาระบุรหัสพนักงานและวันที่ (YYYY-MM-DD) ให้ถูกต้อง" };
  }
  if (!reason || reason.length < 3) {
    return { status: "error", message: "กรุณาระบุเหตุผลในการแก้ไขเวลาทำงาน (อย่างน้อย 3 ตัวอักษร)" };
  }

  const emp = findEmployeeByEmpId(empId);
  if (!emp) return { status: "error", message: "ไม่พบพนักงานรหัส " + empId };

  const actor = (auth && auth.displayName) || "HR";
  const timeRe = /^\d{1,2}:\d{2}(:\d{2})?$/;
  const rawIn = String(b.checkIn || "").trim();
  const rawOut = String(b.checkOut || "").trim();
  const newIn = rawIn ? (timeRe.test(rawIn) ? normalizeTimeHMS(rawIn, "") : "__INVALID__") : "";
  const newOut = rawOut ? (timeRe.test(rawOut) ? normalizeTimeHMS(rawOut, "") : "__INVALID__") : "";
  if (newIn === "__INVALID__" || newOut === "__INVALID__") {
    return { status: "error", message: "รูปแบบเวลาไม่ถูกต้อง (กรุณาใช้ HH:mm)" };
  }

  const res = withScriptLock_(function () {
    const sheet = getMonthlyLogSheet(dateIso);
    const rows = sheet.getDataRange().getValues();
    let rowIdx = -1;
    let before = null;
    for (let i = 1; i < rows.length; i++) {
      if (formatSheetDateISO(rows[i][0]) === dateIso && String(rows[i][1] || "").trim().toUpperCase() === empId.toUpperCase()) {
        rowIdx = i + 1;
        before = {
          workType: String(rows[i][3] || ""),
          projectName: String(rows[i][4] || ""),
          checkIn: formatSheetTime(rows[i][5]),
          checkOut: formatSheetTime(rows[i][6]),
          status: String(rows[i][7] || ""),
          lateMinutes: Number(rows[i][8] || 0),
          locationNote: String(rows[i][11] || "")
        };
        break;
      }
    }

    const rawWt = String(b.workType || (before && before.workType) || "Office").trim();
    const workType = rawWt.toLowerCase() === "leave" ? "Leave" : normalizeWorkType_(rawWt);
    const projectName = sanitizeSheetCell_(String(b.projectName !== undefined ? b.projectName : ((before && before.projectName) || workType)).trim());

    let finalStatus = String(b.status || "").trim();
    let lateMins = 0;
    let isEarly = false;
    let isExtra = false;

    if (workType === "Leave" || finalStatus === "Leave") {
      finalStatus = "Leave";
    } else {
      // If On Location and project matches a scheduled project, use its Call_Time
      let customStart = "";
      if (workType === "On Location" && projectName) {
        const dayProjs = getProjectsList_({ date: dateIso });
        for (let p = 0; p < dayProjs.length; p++) {
          if (dayProjs[p].projectName.toLowerCase() === projectName.toLowerCase()) {
            customStart = dayProjs[p].callTime;
            break;
          }
        }
      }
      if (newIn) {
        const inM = evaluateCheckinMetrics(newIn, customStart);
        lateMins = inM.lateMinutes;
        isEarly = inM.isEarlyBird;
        if (!finalStatus) finalStatus = inM.status;
      } else if (newOut) {
        if (!finalStatus) finalStatus = "Missing Check-in";
      } else if (!finalStatus) {
        finalStatus = "Adjusted";
      }
      if (newOut) {
        const outM = evaluateCheckoutMetrics(newOut);
        isExtra = outM.isExtraEffort;
      }
    }

    const stampNote = "[HR-Adjusted by " + actor + "] " + reason;
    const prevNote = before ? before.locationNote : "";
    const mergedNote = sanitizeSheetCell_(b.locationNote ? String(b.locationNote).trim() + " | " + stampNote : (prevNote ? prevNote + " | " + stampNote : stampNote));

    const rowVals = [
      "'" + dateIso,
      emp.empId,
      emp.displayName || formatEmpDisplayName(emp.name, emp.nickname),
      workType,
      projectName,
      newIn ? ("'" + newIn) : "",
      newOut ? ("'" + newOut) : "",
      finalStatus,
      lateMins,
      isEarly ? "TRUE" : "FALSE",
      isExtra ? "TRUE" : "FALSE",
      mergedNote
    ];

    if (rowIdx !== -1) {
      sheet.getRange(rowIdx, 1, 1, 12).setValues([rowVals]);
    } else {
      sheet.appendRow(rowVals);
    }

    const after = {
      workType: workType, projectName: projectName, checkIn: newIn, checkOut: newOut,
      status: finalStatus, lateMinutes: lateMins, isEarlyBird: isEarly, isExtraEffort: isExtra
    };
    appendAuditLog_(auth, "ADJUST_ATTENDANCE_LOG", emp.empId + " @ " + dateIso, before, after, reason);
    return { status: "success", message: "บันทึกการแก้ไขเวลาทำงานเรียบร้อยแล้ว", after: after };
  });

  if (res.status === "success") {
    recalculateMonthlySummary(emp.empId, dateIso.slice(0, 7));
    invalidateUserInfoCache_(emp.userId || "");
  }
  return res;
}

function handleAdjustLeaveBalance(body, auth) {
  const b = body || {};
  const empId = String(b.empId || "").trim().toUpperCase();
  const reason = sanitizeSheetCell_(String(b.reason || "").trim());
  if (!empId) return { status: "error", message: "กรุณาระบุรหัสพนักงาน" };
  if (!reason || reason.length < 3) return { status: "error", message: "กรุณาระบุเหตุผลในการปรับวันลาคงเหลือ (อย่างน้อย 3 ตัวอักษร)" };

  const personal = Number(b.personal);
  const sick = Number(b.sick);
  const annual = Number(b.annual);
  if (isNaN(personal) || isNaN(sick) || isNaN(annual) || personal < 0 || sick < 0 || annual < 0) {
    return { status: "error", message: "จำนวนวันลาต้องเป็นตัวเลข >= 0" };
  }

  return withScriptLock_(function () {
    const sheet = getOrCreateSheet("Employees", EMPLOYEES_HEADERS);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1] || "").trim().toUpperCase() === empId) {
        const before = {
          personal: Number(rows[i][11] || 0),
          sick: Number(rows[i][12] || 0),
          annual: Number(rows[i][13] || 0)
        };
        const currentYear = Utilities.formatDate(new Date(), TIMEZONE, "yyyy");
        const empObj = {
          empId: empId,
          startDate: formatSheetDateISO(rows[i][9])
        };
        const rules = getLeaveRules();
        const eligInfo = evaluateLeaveEligibility(empObj, rules);
        const annualBase = getAnnualQuotaByTenure(eligInfo.tenure, rules.annualQuota);
        const leavesAll = readAllLeavesRows_();
        let usedP = 0, usedS = 0, usedA = 0;
        for (let r = 0; r < leavesAll.length; r++) {
          const lv = leavesAll[r];
          if (lv.empId !== empId) continue;
          if (lv.status !== "Approved" && lv.status !== "อนุมัติ") continue;
          const isHalf = String(lv.reason || "").indexOf("ครึ่งวัน") !== -1;
          const wdYr = countWorkingDaysInYear(lv.startDate, lv.endDate, currentYear);
          const days = isHalf ? (wdYr > 0 ? 0.5 : 0) : wdYr;
          if (lv.leaveType === "ลากิจ") usedP += days;
          else if (lv.leaveType === "ลาป่วย") usedS += days;
          else if (lv.leaveType === "ลาพักร้อน") usedA += days;
        }
        const unadjP = Number(rules.personalQuota) - usedP;
        const unadjS = Number(rules.sickQuota) - usedS;
        const unadjA = annualBase - usedA;
        const delta = {
          personal: Math.round((personal - unadjP) * 100) / 100,
          sick: Math.round((sick - unadjS) * 100) / 100,
          annual: Math.round((annual - unadjA) * 100) / 100
        };
        PropertiesService.getScriptProperties().setProperty("LEAVE_BAL_ADJ_" + currentYear + "_" + empId, JSON.stringify(delta));

        sheet.getRange(i + 1, 12, 1, 3).setValues([[personal, sick, annual]]);
        const uid = String(rows[i][0] || "").trim();
        invalidateCache(["CACHE_EMPLOYEES", "CACHE_ADMIN_DATA"]);
        invalidateUserInfoCache_(uid);
        appendAuditLog_(auth, "ADJUST_LEAVE_BALANCE", empId, before, { personal: personal, sick: sick, annual: annual, delta: delta }, reason);
        return {
          status: "success",
          message: "ปรับปรุงสิทธิ์วันลาคงเหลือของ " + empId + " เรียบร้อยแล้ว",
          balance: { personal: personal, sick: sick, annual: annual },
          delta: delta
        };
      }
    }
    return { status: "error", message: "ไม่พบพนักงานรหัส " + empId };
  });
}

function buildPayrollPublishFlexCard_(periodLabel, empDisplay, netPay) {
  const slipUrl = getLiffUrl_("slip");
  return {
    type: "flex",
    altText: "สลิปเงินเดือนประจำเดือน " + periodLabel + " พร้อมให้ตรวจสอบแล้ว",
    contents: {
      type: "bubble",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#222222",
        paddingAll: "16px",
        contents: [
          { type: "text", text: "MESATI e-Slip", color: "#F4B400", weight: "bold", size: "xs" },
          { type: "text", text: "สลิปเงินเดือนออกแล้ว", color: "#FFFFFF", weight: "bold", size: "lg", margin: "xs" },
          { type: "text", text: "ประจำเดือน " + periodLabel, color: "#D4D4D8", size: "xs", margin: "xs" }
        ]
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "16px",
        spacing: "sm",
        contents: [
          { type: "text", text: empDisplay, weight: "bold", size: "sm", color: "#222222" },
          { type: "text", text: "สลิปเงินเดือนประจำงวด " + periodLabel + " พร้อมให้เปิดดูแล้ว กรุณากดปุ่มด้านล่างและกรอกรหัส PIN เพื่อยืนยันตัวตน", size: "xs", color: "#52525B", wrap: true },
          {
            type: "box", layout: "horizontal", margin: "md", paddingAll: "12px", backgroundColor: "#FFF9E6", cornerRadius: "8px",
            contents: [
              { type: "text", text: "สถานะ", size: "xs", color: "#71717A", flex: 2 },
              { type: "text", text: "เผยแพร่แล้ว (Published)", size: "xs", color: "#15803D", weight: "bold", align: "end", flex: 3 }
            ]
          }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#F4B400",
            action: { type: "uri", label: "เปิดดูสลิปเงินเดือน", uri: slipUrl }
          }
        ]
      }
    }
  };
}

function handleGetPayrollMonth(params) {
  const p = params || {};
  const biz = getBusinessDateAndYearMonth(new Date());
  const ym = /^\d{4}-\d{2}$/.test(String(p.yearMonth || p.month || "").trim())
    ? String(p.yearMonth || p.month).trim()
    : biz.yearMonth;

  const sheet = getOrCreateSheet("Payroll_Monthly", PAYROLL_HEADERS);
  const rows = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
  const list = [];
  const availSet = {};
  availSet[biz.yearMonth] = true;
  availSet[ym] = true;

  let totalBase = 0, totalAllow = 0, totalOt = 0, totalOtherInc = 0, totalDeduct = 0, totalNet = 0;
  let draftCount = 0, publishedCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const rYm = formatPayrollYearMonth_(rows[i][0]);
    if (rYm) availSet[rYm] = true;
    if (rYm !== ym) continue;
    const item = {
      yearMonth: rYm,
      empId: String(rows[i][1] || "").trim(),
      name: String(rows[i][2] || "").trim(),
      department: String(rows[i][3] || "").trim(),
      baseSalary: Number(rows[i][4] || 0),
      allowance: Number(rows[i][5] || 0),
      otBonus: Number(rows[i][6] || 0),
      otherIncome: Number(rows[i][7] || 0),
      lateMinutes: Number(rows[i][8] || 0),
      lateDeduction: Number(rows[i][9] || 0),
      absentDeduction: Number(rows[i][10] || 0),
      sso: Number(rows[i][11] || 0),
      tax: Number(rows[i][12] || 0),
      otherDeduction: Number(rows[i][13] || 0),
      netPay: Number(rows[i][14] || 0),
      status: String(rows[i][15] || "Draft").trim() || "Draft",
      publishedAt: String(rows[i][16] || "").trim(),
      note: String(rows[i][17] || "").trim(),
      updatedBy: String(rows[i][18] || "").trim()
    };
    totalBase += item.baseSalary;
    totalAllow += item.allowance;
    totalOt += item.otBonus;
    totalOtherInc += item.otherIncome;
    totalDeduct += item.lateDeduction + item.absentDeduction + item.sso + item.tax + item.otherDeduction;
    totalNet += item.netPay;
    if (item.status === "Published") publishedCount++;
    else draftCount++;
    list.push(item);
  }

  list.sort(function(a, b) {
    return String(a.empId || "").localeCompare(String(b.empId || ""), undefined, { numeric: true });
  });

  return {
    status: "success",
    yearMonth: ym,
    availableMonths: Object.keys(availSet).sort(function(a, b) { return b.localeCompare(a); }),
    summary: {
      count: list.length,
      draftCount: draftCount,
      publishedCount: publishedCount,
      totalBase: totalBase,
      totalAllowance: totalAllow,
      totalOtBonus: totalOt,
      totalOtherIncome: totalOtherInc,
      totalDeduction: totalDeduct,
      totalNetPay: totalNet
    },
    rows: list
  };
}

function handleGeneratePayrollMonth(body, auth) {
  const b = body || {};
  const biz = getBusinessDateAndYearMonth(new Date());
  const ym = /^\d{4}-\d{2}$/.test(String(b.yearMonth || b.month || "").trim())
    ? String(b.yearMonth || b.month).trim()
    : biz.yearMonth;
  const overwriteDrafts = Boolean(b.overwriteDrafts);
  const actor = (auth && auth.displayName) || "HR";

  const y = parseInt(ym.slice(0, 4), 10), mo = parseInt(ym.slice(5, 7), 10);
  const lastDay = new Date(y, mo, 0).getDate();
  const logs = readMonthlyLogsRange_(ym + "-01", ym + "-" + ("0" + lastDay).slice(-2));
  const lateByEmp = {};
  const workedSet = {};
  logs.forEach(function(l) {
    const idU = l.empId.toUpperCase();
    workedSet[idU] = true;
    if (l.status !== "Leave") {
      lateByEmp[idU] = (lateByEmp[idU] || 0) + Number(l.lateMinutes || 0);
    }
  });

  const emps = getCachedEmployeesList_();
  let created = 0, updated = 0, skipped = 0;

  withScriptLock_(function () {
    const sheet = getOrCreateSheet("Payroll_Monthly", PAYROLL_HEADERS);
    if (sheet.getFrozenRows() === 0) sheet.setFrozenRows(1);
    const existing = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
    const idxMap = {};
    for (let i = 1; i < existing.length; i++) {
      const rYm = formatPayrollYearMonth_(existing[i][0]);
      const rEmp = String(existing[i][1] || "").trim().toUpperCase();
      if (rYm === ym && rEmp) {
        idxMap[rEmp] = { rowNum: i + 1, status: String(existing[i][15] || "Draft").trim() };
      }
    }

    const toAppend = [];
    emps.forEach(function(emp) {
      const idU = String(emp.empId || "").trim().toUpperCase();
      if (!isActiveEmployee_(emp) && !workedSet[idU]) return;
      const baseSalary = Number(emp.baseSalary || 0);
      const allowance = Number(emp.allowance || 0);
      const lateMins = Number(lateByEmp[idU] || 0);
      const sso = calcThaiSso2026_(baseSalary);
      const netPay = calcNetPay_({ baseSalary: baseSalary, allowance: allowance, sso: sso });
      const rowVals = [
        "'" + ym,
        emp.empId,
        sanitizeSheetCell_(emp.displayName || formatEmpDisplayName(emp.name, emp.nickname)),
        sanitizeSheetCell_(emp.department || ""),
        baseSalary,
        allowance,
        0, // OT_Bonus
        0, // Other_Income
        lateMins,
        0, // Late_Deduction default 0
        0, // Absent_Deduction
        sso,
        0, // Tax
        0, // Other_Deduction
        netPay,
        "Draft",
        "",
        "",
        actor
      ];

      if (idxMap[idU]) {
        if (idxMap[idU].status === "Published" || !overwriteDrafts) {
          skipped++;
          return;
        }
        sheet.getRange(idxMap[idU].rowNum, 1, 1, PAYROLL_HEADERS.length).setValues([rowVals]);
        updated++;
      } else {
        toAppend.push(rowVals);
        created++;
      }
    });

    if (toAppend.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, PAYROLL_HEADERS.length).setValues(toAppend);
    }
    appendAuditLog_(auth, "GENERATE_PAYROLL_MONTH", ym, "", { created: created, updated: updated, skipped: skipped, overwriteDrafts: overwriteDrafts }, "");
  });

  const data = handleGetPayrollMonth({ yearMonth: ym });
  data.message = "สร้างร่างสลิปเดือน " + ym + " สำเร็จ (สร้างใหม่ " + created + ", อัปเดต " + updated + ", ข้าม " + skipped + ")";
  return data;
}

function handleSavePayrollRow(body, auth) {
  const b = body || {};
  const ym = formatPayrollYearMonth_(b.yearMonth || b.month);
  const empId = String(b.empId || "").trim().toUpperCase();
  if (!ym || !empId) return { status: "error", message: "กรุณาระบุเดือนและรหัสพนักงาน" };
  const actor = (auth && auth.displayName) || "HR";

  const res = withScriptLock_(function () {
    const sheet = getOrCreateSheet("Payroll_Monthly", PAYROLL_HEADERS);
    const rows = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
    let rowNum = -1;
    let prevRow = null;
    for (let i = 1; i < rows.length; i++) {
      if (formatPayrollYearMonth_(rows[i][0]) === ym && String(rows[i][1] || "").trim().toUpperCase() === empId) {
        rowNum = i + 1;
        prevRow = rows[i];
        break;
      }
    }
    if (prevRow && String(prevRow[15] || "").trim() === "Published" && getRoleTier_(auth && auth.role) !== "SUPER_ADMIN") {
      return { status: "error", message: "สลิปนี้เผยแพร่แล้ว เฉพาะ Super Admin เท่านั้นที่แก้ไขได้" };
    }

    const emp = findEmployeeByEmpId(empId);
    const num = function(val, fallback) {
      if (val === undefined || val === null || val === "") return fallback;
      const n = Number(val);
      return isNaN(n) ? fallback : Math.max(0, n);
    };
    const baseSalary = num(b.baseSalary, prevRow ? Number(prevRow[4] || 0) : (emp ? Number(emp.baseSalary || 0) : 0));
    const allowance = num(b.allowance, prevRow ? Number(prevRow[5] || 0) : (emp ? Number(emp.allowance || 0) : 0));
    const otBonus = num(b.otBonus, prevRow ? Number(prevRow[6] || 0) : 0);
    const otherIncome = num(b.otherIncome, prevRow ? Number(prevRow[7] || 0) : 0);
    const lateMinutes = num(b.lateMinutes, prevRow ? Number(prevRow[8] || 0) : 0);
    const lateDeduction = num(b.lateDeduction, prevRow ? Number(prevRow[9] || 0) : 0);
    const absentDeduction = num(b.absentDeduction, prevRow ? Number(prevRow[10] || 0) : 0);
    const sso = (b.sso !== undefined && b.sso !== "") ? num(b.sso, 0) : (prevRow ? Number(prevRow[11] || 0) : calcThaiSso2026_(baseSalary));
    const tax = num(b.tax, prevRow ? Number(prevRow[12] || 0) : 0);
    const otherDeduction = num(b.otherDeduction, prevRow ? Number(prevRow[13] || 0) : 0);
    const netPay = calcNetPay_({
      baseSalary: baseSalary, allowance: allowance, otBonus: otBonus, otherIncome: otherIncome,
      lateDeduction: lateDeduction, absentDeduction: absentDeduction, sso: sso, tax: tax, otherDeduction: otherDeduction
    });
    const status = (b.status === "Draft" || b.status === "Published") ? b.status : (prevRow ? String(prevRow[15] || "Draft") : "Draft");
    const publishedAt = prevRow ? String(prevRow[16] || "") : "";
    const note = sanitizeSheetCell_(b.note !== undefined ? String(b.note).trim() : (prevRow ? String(prevRow[17] || "") : ""));
    const name = sanitizeSheetCell_(b.name ? String(b.name).trim() : (prevRow ? String(prevRow[2] || "") : (emp ? (emp.displayName || emp.name) : empId)));
    const dept = sanitizeSheetCell_(b.department ? String(b.department).trim() : (prevRow ? String(prevRow[3] || "") : (emp ? emp.department : "")));

    const vals = [
      "'" + ym, emp ? emp.empId : empId, name, dept,
      baseSalary, allowance, otBonus, otherIncome,
      lateMinutes, lateDeduction, absentDeduction, sso, tax, otherDeduction,
      netPay, status, publishedAt, note, actor
    ];
    if (rowNum !== -1) {
      sheet.getRange(rowNum, 1, 1, PAYROLL_HEADERS.length).setValues([vals]);
    } else {
      sheet.appendRow(vals);
    }
    appendAuditLog_(auth, "SAVE_PAYROLL_ROW", ym + ":" + empId, prevRow ? { netPay: prevRow[14], status: prevRow[15] } : "", { netPay: netPay, status: status }, note);
    return { status: "success", message: "บันทึกข้อมูลสลิป " + empId + " เรียบร้อยแล้ว", netPay: netPay };
  });
  return res;
}

function handleImportPayrollRows(body, auth) {
  const b = body || {};
  const ym = formatPayrollYearMonth_(b.yearMonth || b.month);
  const inputRows = Array.isArray(b.rows) ? b.rows : [];
  if (!ym || inputRows.length === 0) return { status: "error", message: "ไม่มีข้อมูลสำหรับนำเข้า" };
  const actor = (auth && auth.displayName) || "HR";
  const isSuper = getRoleTier_(auth && auth.role) === "SUPER_ADMIN";
  const overwritePublished = Boolean(b.overwritePublished) && isSuper;

  let imported = 0, skipped = 0;
  const emps = getCachedEmployeesList_();
  const empMap = {};
  emps.forEach(function(e) { empMap[String(e.empId || "").trim().toUpperCase()] = e; });

  withScriptLock_(function () {
    const sheet = getOrCreateSheet("Payroll_Monthly", PAYROLL_HEADERS);
    if (sheet.getFrozenRows() === 0) sheet.setFrozenRows(1);
    const existing = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
    const idxMap = {};
    for (let i = 1; i < existing.length; i++) {
      const rYm = formatPayrollYearMonth_(existing[i][0]);
      const rEmp = String(existing[i][1] || "").trim().toUpperCase();
      if (rYm === ym && rEmp) idxMap[rEmp] = { rowNum: i + 1, status: String(existing[i][15] || "Draft").trim(), pubAt: String(existing[i][16] || "") };
    }

    const toAppend = [];
    for (let r = 0; r < inputRows.length; r++) {
      const row = inputRows[r] || {};
      const empId = String(row.empId || row.EmpID || "").trim().toUpperCase();
      if (!empId) { skipped++; continue; }
      const ex = idxMap[empId];
      if (ex && ex.status === "Published" && !overwritePublished) { skipped++; continue; }

      const emp = empMap[empId] || null;
      const baseSalary = Math.max(0, Number(row.baseSalary !== undefined ? row.baseSalary : (row.Base_Salary !== undefined ? row.Base_Salary : (emp ? emp.baseSalary : 0))) || 0);
      const allowance = Math.max(0, Number(row.allowance !== undefined ? row.allowance : (row.Allowance !== undefined ? row.Allowance : (emp ? emp.allowance : 0))) || 0);
      const otBonus = Math.max(0, Number(row.otBonus !== undefined ? row.otBonus : (row.OT_Bonus || 0)) || 0);
      const otherIncome = Math.max(0, Number(row.otherIncome !== undefined ? row.otherIncome : (row.Other_Income || 0)) || 0);
      const lateMinutes = Math.max(0, Number(row.lateMinutes !== undefined ? row.lateMinutes : (row.Late_Minutes || 0)) || 0);
      const lateDeduction = Math.max(0, Number(row.lateDeduction !== undefined ? row.lateDeduction : (row.Late_Deduction || 0)) || 0);
      const absentDeduction = Math.max(0, Number(row.absentDeduction !== undefined ? row.absentDeduction : (row.Absent_Deduction || 0)) || 0);
      const rawSso = row.sso !== undefined ? row.sso : row.SSO;
      const sso = (rawSso !== undefined && rawSso !== "") ? Math.max(0, Number(rawSso) || 0) : calcThaiSso2026_(baseSalary);
      const tax = Math.max(0, Number(row.tax !== undefined ? row.tax : (row.Tax || 0)) || 0);
      const otherDeduction = Math.max(0, Number(row.otherDeduction !== undefined ? row.otherDeduction : (row.Other_Deduction || 0)) || 0);
      const netPay = calcNetPay_({ baseSalary: baseSalary, allowance: allowance, otBonus: otBonus, otherIncome: otherIncome, lateDeduction: lateDeduction, absentDeduction: absentDeduction, sso: sso, tax: tax, otherDeduction: otherDeduction });
      const note = sanitizeSheetCell_(String(row.note || row.Note || "").trim());
      const name = sanitizeSheetCell_(String(row.name || row.Name || (emp ? (emp.displayName || emp.name) : empId)).trim());
      const dept = sanitizeSheetCell_(String(row.department || row.Department || (emp ? emp.department : "")).trim());

      const vals = [
        "'" + ym, emp ? emp.empId : empId, name, dept,
        baseSalary, allowance, otBonus, otherIncome,
        lateMinutes, lateDeduction, absentDeduction, sso, tax, otherDeduction,
        netPay, (ex && ex.status === "Published") ? "Published" : "Draft", ex ? ex.pubAt : "", note, actor
      ];
      if (ex) sheet.getRange(ex.rowNum, 1, 1, PAYROLL_HEADERS.length).setValues([vals]);
      else toAppend.push(vals);
      imported++;
    }
    if (toAppend.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, PAYROLL_HEADERS.length).setValues(toAppend);
    }
    appendAuditLog_(auth, "IMPORT_PAYROLL_ROWS", ym, "", { imported: imported, skipped: skipped }, "");
  });

  const data = handleGetPayrollMonth({ yearMonth: ym });
  data.message = "นำเข้าข้อมูลสลิปสำเร็จ " + imported + " รายการ (ข้าม " + skipped + " รายการ)";
  return data;
}

function handlePublishPayrollMonth(body, auth) {
  const b = body || {};
  const ym = formatPayrollYearMonth_(b.yearMonth || b.month);
  if (!ym) return { status: "error", message: "กรุณาระบุเดือน (YYYY-MM)" };
  const empFilter = Array.isArray(b.empIds) && b.empIds.length > 0
    ? b.empIds.map(function(id) { return String(id || "").trim().toUpperCase(); })
    : null;
  const sendNotify = b.notify !== false;
  const actor = (auth && auth.displayName) || "HR";
  const nowIso = new Date().toISOString();
  const ymParts = ym.split("-");
  const mIdx = Math.max(0, Math.min(11, parseInt(ymParts[1], 10) - 1));
  const periodLabel = THAI_MONTHS[mIdx] + " " + (parseInt(ymParts[0], 10) + 543);

  const emps = getCachedEmployeesList_();
  const empMap = {};
  emps.forEach(function(e) { empMap[String(e.empId || "").trim().toUpperCase()] = e; });

  const toNotify = [];
  let publishedCount = 0;

  withScriptLock_(function () {
    const sheet = getOrCreateSheet("Payroll_Monthly", PAYROLL_HEADERS);
    if (sheet.getLastRow() <= 1) return;
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (formatPayrollYearMonth_(rows[i][0]) !== ym) continue;
      const idU = String(rows[i][1] || "").trim().toUpperCase();
      if (empFilter && empFilter.indexOf(idU) === -1) continue;
      const curStatus = String(rows[i][15] || "Draft").trim();
      if (curStatus === "Published" && !b.renotify) continue;
      sheet.getRange(i + 1, 16, 1, 2).setValues([["Published", nowIso]]);
      sheet.getRange(i + 1, 19).setValue(actor);
      publishedCount++;
      const emp = empMap[idU];
      if (sendNotify && emp && emp.userId) {
        toNotify.push({
          userId: emp.userId,
          displayName: emp.displayName || formatEmpDisplayName(emp.name, emp.nickname),
          netPay: Number(rows[i][14] || 0)
        });
      }
    }
    appendAuditLog_(auth, "PUBLISH_PAYROLL_MONTH", ym, "", { publishedCount: publishedCount, notified: toNotify.length }, "");
  });

  // Parallel LINE Flex Push via UrlFetchApp.fetchAll (no PII amounts in notification!)
  let notifiedCount = 0;
  if (toNotify.length > 0) {
    const token = getLineAccessToken();
    if (token) {
      const reqs = [];
      for (let i = 0; i < toNotify.length; i++) {
        const n = toNotify[i];
        reqs.push({
          url: "https://api.line.me/v2/bot/message/push",
          method: "post",
          contentType: "application/json",
          headers: { Authorization: "Bearer " + token },
          payload: JSON.stringify({
            to: n.userId,
            messages: [buildPayrollPublishFlexCard_(periodLabel, n.displayName, n.netPay)]
          }),
          muteHttpExceptions: true
        });
      }
      try {
        const resArr = UrlFetchApp.fetchAll(reqs);
        resArr.forEach(function(r) {
          if (r.getResponseCode() >= 200 && r.getResponseCode() < 300) notifiedCount++;
        });
      } catch (err) {
        logSystemError_("publishPayrollMonth.push", err);
      }
    }
  }

  const data = handleGetPayrollMonth({ yearMonth: ym });
  data.publishedCount = publishedCount;
  data.notifiedCount = notifiedCount;
  data.message = "เผยแพร่สลิปเดือน " + periodLabel + " แล้ว " + publishedCount + " รายการ" + (sendNotify ? (" (ส่งแจ้งเตือน LINE " + notifiedCount + " คน)") : "");
  return data;
}

function handleGetAuditLogs(params) {
  const p = params || {};
  const actionFilter = String(p.filterAction || p.auditAction || "").trim().toUpperCase();
  const actorFilter = String(p.actor || "").trim().toLowerCase();
  const search = String(p.search || "").trim().toLowerCase();
  const limit = Math.max(10, Math.min(1000, Number(p.limit || 200)));

  const sheet = getOrCreateSheet("Audit_Log", AUDIT_LOG_HEADERS);
  if (sheet.getLastRow() <= 1) {
    return { status: "success", logs: [], total: 0 };
  }
  const rows = sheet.getDataRange().getValues();
  const out = [];
  for (let i = rows.length - 1; i >= 1 && out.length < limit; i--) {
    const tsRaw = rows[i][0];
    const ts = tsRaw instanceof Date ? Utilities.formatDate(tsRaw, TIMEZONE, "yyyy-MM-dd HH:mm:ss") : String(tsRaw || "");
    const actor = String(rows[i][1] || "");
    const actorRole = String(rows[i][2] || "");
    const act = String(rows[i][3] || "");
    const target = String(rows[i][4] || "");
    const before = String(rows[i][5] || "");
    const after = String(rows[i][6] || "");
    const reason = String(rows[i][7] || "");

    if (actionFilter && act.toUpperCase().indexOf(actionFilter) === -1) continue;
    if (actorFilter && actor.toLowerCase().indexOf(actorFilter) === -1) continue;
    if (search) {
      const hay = (ts + " " + actor + " " + actorRole + " " + act + " " + target + " " + before + " " + after + " " + reason).toLowerCase();
      if (hay.indexOf(search) === -1) continue;
    }

    out.push({
      timestamp: ts,
      actor: actor,
      actorRole: actorRole,
      action: act,
      target: target,
      before: before,
      after: after,
      reason: reason
    });
  }
  return { status: "success", logs: out, total: rows.length - 1 };
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Lightweight Time-Driven Trigger function (e.g. every 5-10 mins) to keep Apps Script warm.
 */
function keepWarm() {
  return true;
}
