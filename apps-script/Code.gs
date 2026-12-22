/**
 * ระบบหลังบ้านฟรี (Google Apps Script Web App Bridge)
 * สำหรับเว็บแอป "บันทึกภาพ — คลังเก็บไฟล์ภาพและอัลบั้ม"
 *
 * วิธีติดตั้ง (ใช้ฟรี 100% ไม่ต้องผูกบัตรเครดิต):
 * 1. เปิด https://script.google.com ด้วยบัญชี Google เจ้าของโฟลเดอร์บริษัท แล้วกด "โครงการใหม่ (New project)"
 * 2. ลบโค้ดเดิมออกทั้งหมด แล้วคัดลอกไฟล์ Code.gs นี้ไปวางแทนที่ แล้วกดบันทึก (Save)
 * 3. (แนะนำ) เปิดแท็บ Services (+) ทางซ้าย แล้วตรวจสอบว่าสามารถใช้งาน Drive/Sheets ได้
 *    โค้ดนี้ใช้ Drive REST API v3 และ Sheets REST API v4 ผ่าน UrlFetchApp + ScriptApp.getOAuthToken()
 *    จึงรองรับทั้ง My Drive และ Shared Drive โดยอัตโนมัติ
 * 4. กด "Deploy (ทำให้ใช้งานได้)" -> "New deployment (การทำให้ใช้งานได้ใหม่)"
 *    - Select type: "Web app"
 *    - Execute as: "Me (ตัวฉันเอง)"
 *    - Who has access: "Anyone (ทุกคน)"
 * 5. กด Deploy -> อนุญาตสิทธิ์ Google Drive และ Google Sheets เมื่อระบบถาม
 * 6. คัดลอก "Web app URL" (ลงท้ายด้วย /exec) ไปใส่ในไฟล์ .env ช่อง VITE_APPS_SCRIPT_URL
 *    หรือวางในหน้าเข้าสู่ระบบ -> "ตั้งค่าลิงก์หลังบ้าน" แล้วสร้างบัญชีผู้ดูแลระบบครั้งแรกผ่านหน้าเว็บได้เลย
 *
 * หมายเหตุด้านความปลอดภัย:
 * - ไม่มีการฝังรหัสผ่านไว้ในโค้ดนี้
 * - รหัสผ่านของผู้ใช้ทุกคนถูกสุ่ม Salt แยกต่อบัญชี และเข้ารหัสแบบ Iterative SHA-256 (500 รอบ)
 *   เก็บไว้ใน Script Properties (แยกต่างหากจาก Google Sheet Log ทำให้คนทั่วไปเปิดดูไม่ได้)
 * - Session Token เก็บเฉพาะค่า Hash ไว้ฝั่งเซิร์ฟเวอร์ (อายุ 6 ชั่วโมง) และต้องส่ง Token ตรวจสิทธิ์ทุกคำขอ
 * - การแก้ไขชื่อ / ลบรายการ / จัดการผู้ใช้ ตรวจสิทธิ์เจ้าของรายการหรือผู้ดูแลระบบฝั่งเซิร์ฟเวอร์เสมอ
 */

var PROP_DRIVE_FOLDER_ID = 'DRIVE_FOLDER_ID';
var PROP_LOG_SHEET_ID = 'LOG_SHEET_ID';
var PROP_USER_PREFIX = 'USER_';
var PROP_SESSION_PREFIX = 'SESS_';
var PROP_LOGIN_FAIL_PREFIX = 'FAIL_';

var SESSION_TTL_SECONDS = 6 * 60 * 60; // 6 ชั่วโมง
var MAX_LOGIN_FAILS = 5;
var LOGIN_LOCKOUT_SECONDS = 10 * 60; // 10 นาที
var HASH_ITERATIONS = 500;
var MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB ต่อไฟล์สำหรับ Apps Script bridge
var MAX_INLINE_PREVIEW_BYTES = 25 * 1024 * 1024; // 25 MB สูงสุดในการส่งกลับแบบ base64

var DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
var DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
var SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

var ALLOWED_UPLOAD_MIMES = {
  'image/jpeg': true,
  'image/jpg': true,
  'image/png': true,
  'image/webp': true,
  'image/gif': true,
  'image/heic': true,
  'image/heif': true,
};

var ALLOWED_ROLES = {
  admin: true,
  user: true,
};

/**
 * ฟังก์ชันบังคับให้ Google Apps Script ขอสิทธิ์ Google Drive และ Google Sheets ครบถ้วน
 * (เลือกฟังก์ชันนี้แล้วกด Run ครั้งเดียวหลังวางโค้ด หรือเมื่อเจอ Request had insufficient authentication scopes)
 */
function authorizeScopes() {
  // บรรทัดด้านล่างไม่ถูกเรียกใช้งานจริง แต่ช่วยให้ Apps Script ขอสิทธิ์อ่าน+เขียนครบ (drive และ spreadsheets แทน readonly)
  if (false) {
    DriveApp.createFolder('__scope_check__');
    SpreadsheetApp.create('__scope_check__');
  }
  DriveApp.getRootFolder();
  SpreadsheetApp.getActiveSpreadsheet();
  UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
    method: 'get',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  Logger.log('อนุญาตสิทธิ์ Google Drive และ Google Sheets (อ่าน+เขียน) เรียบร้อยแล้ว');
}

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'photo-archive-bridge',
    message: 'Google Apps Script Bridge พร้อมใช้งาน',
  });
}

function doPost(e) {
  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (parseErr) {
      return jsonResponse({ ok: false, error: 'รูปแบบข้อมูลคำขอไม่ถูกต้อง (Invalid JSON)' });
    }

    var action = typeof payload.action === 'string' ? payload.action.trim() : '';
    var token = typeof payload.token === 'string' ? payload.token.trim() : '';

    if (!action) {
      return jsonResponse({ ok: false, error: 'ไม่พบคำสั่งที่ต้องการดำเนินการ' });
    }

    // คำสั่งสาธารณะ (ไม่ต้องใช้ Session Token)
    if (action === 'status' || action === 'ping') {
      return handleStatus();
    }
    if (action === 'setupAdmin') {
      return handleSetupAdmin(payload);
    }
    if (action === 'login') {
      return handleLogin(payload);
    }

    // คำสั่งที่ต้องผ่านการยืนยันตัวตน
    var session = requireSession(token);
    if (!session) {
      return jsonResponse({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'เซสชันหมดอายุหรือยังไม่ได้เข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
      });
    }

    switch (action) {
      case 'logout':
        return handleLogout(token);
      case 'me':
        return handleMe(session);
      case 'listAlbums':
        return handleListAlbums(session, payload);
      case 'listPhotos':
        return handleListPhotos(session, payload);
      case 'searchDeep':
        return handleSearchDeep(session, payload);
      case 'getAlbumCover':
        return handleGetAlbumCover(payload);
      case 'getPhotoData':
        return handleGetPhotoData(payload);
      case 'createFolder':
        return handleCreateFolder(session, payload);
      case 'renameFolder':
        return handleRenameFolder(session, payload);
      case 'trashItem':
        return handleTrashItem(session, payload);
      case 'uploadPhoto':
        return handleUploadPhoto(session, payload);
      case 'logUploadBatch':
        return handleLogUploadBatch(session, payload);
      case 'listUsers':
        requireAdmin(session);
        return handleListUsers();
      case 'createUser':
        requireAdmin(session);
        return handleCreateUser(payload);
      case 'resetUserPassword':
        requireAdmin(session);
        return handleResetUserPassword(payload);
      case 'deleteUser':
        requireAdmin(session);
        return handleDeleteUser(session, payload);
      case 'updateWorkspaceConfig':
        requireAdmin(session);
        return handleUpdateWorkspaceConfig(payload);
      default:
        return jsonResponse({ ok: false, error: 'ไม่รองรับคำสั่ง: ' + action });
    }
  } catch (err) {
    var message = err && err.message ? String(err.message) : 'เกิดข้อผิดพลาดที่ไม่คาดคิดฝั่งเซิร์ฟเวอร์';
    var code = err && err.code ? String(err.code) : undefined;
    var out = { ok: false, error: message };
    if (code) out.code = code;
    return jsonResponse(out);
  }
}

/* =========================
 * Helpers: Response & Crypto
 * ========================= */

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function bytesToHex(bytes) {
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = (bytes[i] + 256) % 256;
    hex += (v < 16 ? '0' : '') + v.toString(16);
  }
  return hex;
}

function sha256Hex(text) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8
  );
  return bytesToHex(digest);
}

function hashPassword(password, salt) {
  var acc = salt + ':' + password;
  for (var i = 0; i < HASH_ITERATIONS; i++) {
    acc = sha256Hex(acc + ':' + salt + ':' + i);
  }
  return acc;
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var len = Math.max(a.length, b.length);
  var diff = a.length ^ b.length;
  for (var i = 0; i < len; i++) {
    var ca = i < a.length ? a.charCodeAt(i) : 0;
    var cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function normalizeUsername(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function validateUsername(username) {
  if (!username || username.length < 3 || username.length > 40) {
    throw new Error('ชื่อผู้ใช้ต้องมีความยาว 3 ถึง 40 ตัวอักษร');
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    throw new Error('ชื่อผู้ใช้ใช้ได้เฉพาะตัวอักษรภาษาอังกฤษพิมพ์เล็ก ตัวเลข จุด (.) ขีดล่าง (_) และขีดกลาง (-)');
  }
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 4) {
    throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 4 ตัว');
  }
  if (password.length > 128) {
    throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  }
}

function extractResourceId(input) {
  var trimmed = typeof input === 'string' ? input.trim() : '';
  if (!trimmed) return '';
  var folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch && folderMatch[1]) return folderMatch[1];
  var sheetMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetMatch && sheetMatch[1]) return sheetMatch[1];
  var idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam && idParam[1]) return idParam[1];
  return trimmed;
}

/* =========================
 * Helpers: Properties & Users
 * ========================= */

function getWorkspaceIds() {
  var props = PropertiesService.getScriptProperties();
  return {
    driveFolderId: (props.getProperty(PROP_DRIVE_FOLDER_ID) || '').trim(),
    logSheetId: (props.getProperty(PROP_LOG_SHEET_ID) || '').trim(),
  };
}

function getAllUserRecords() {
  var props = PropertiesService.getScriptProperties().getProperties();
  var users = [];
  for (var key in props) {
    if (key.indexOf(PROP_USER_PREFIX) === 0) {
      try {
        var parsed = JSON.parse(props[key]);
        if (parsed && parsed.username) {
          users.push(parsed);
        }
      } catch (e) {
        // ข้ามรายการที่เสียหาย
      }
    }
  }
  users.sort(function (a, b) {
    return (a.username || '').localeCompare(b.username || '');
  });
  return users;
}

function getUserRecord(username) {
  var raw = PropertiesService.getScriptProperties().getProperty(
    PROP_USER_PREFIX + username
  );
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function saveUserRecord(record) {
  PropertiesService.getScriptProperties().setProperty(
    PROP_USER_PREFIX + record.username,
    JSON.stringify(record)
  );
}

function publicUserView(record) {
  return {
    username: record.username,
    displayName: record.displayName || record.username,
    role: record.role === 'admin' ? 'admin' : 'user',
    createdAt: record.createdAt || '',
  };
}

/* =========================
 * Helpers: Sessions & Throttle
 * ========================= */

function createSession(userRecord) {
  var rawToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var tokenHash = sha256Hex(rawToken);
  var expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  var sessionObj = {
    username: userRecord.username,
    displayName: userRecord.displayName || userRecord.username,
    role: userRecord.role === 'admin' ? 'admin' : 'user',
    expiresAt: expiresAt,
  };
  var serialized = JSON.stringify(sessionObj);

  CacheService.getScriptCache().put(
    PROP_SESSION_PREFIX + tokenHash,
    serialized,
    SESSION_TTL_SECONDS
  );
  PropertiesService.getScriptProperties().setProperty(
    PROP_SESSION_PREFIX + tokenHash,
    serialized
  );

  return rawToken;
}

function requireSession(rawToken) {
  if (!rawToken || rawToken.length < 32) return null;
  var tokenHash = sha256Hex(rawToken);
  var key = PROP_SESSION_PREFIX + tokenHash;
  var cache = CacheService.getScriptCache();
  var serialized = cache.get(key);

  if (!serialized) {
    serialized = PropertiesService.getScriptProperties().getProperty(key);
    if (!serialized) return null;
  }

  var parsed;
  try {
    parsed = JSON.parse(serialized);
  } catch (e) {
    deleteSessionByHash(tokenHash);
    return null;
  }

  if (!parsed || !parsed.username || !parsed.expiresAt || Date.now() > parsed.expiresAt) {
    deleteSessionByHash(tokenHash);
    return null;
  }

  // ยืนยันว่าผู้ใช้ยังอยู่ในระบบและใช้ role ปัจจุบันเสมอ
  var currentUser = getUserRecord(parsed.username);
  if (!currentUser) {
    deleteSessionByHash(tokenHash);
    return null;
  }

  return {
    username: currentUser.username,
    displayName: currentUser.displayName || currentUser.username,
    role: currentUser.role === 'admin' ? 'admin' : 'user',
    expiresAt: parsed.expiresAt,
  };
}

function deleteSessionByHash(tokenHash) {
  var key = PROP_SESSION_PREFIX + tokenHash;
  CacheService.getScriptCache().remove(key);
  PropertiesService.getScriptProperties().deleteProperty(key);
}

function requireAdmin(session) {
  if (!session || session.role !== 'admin') {
    var err = new Error('คำสั่งนี้สงวนไว้สำหรับผู้ดูแลระบบ (Admin) เท่านั้น');
    err.code = 'FORBIDDEN';
    throw err;
  }
}

function cleanupExpiredSessionsBestEffort() {
  try {
    var props = PropertiesService.getScriptProperties();
    var all = props.getProperties();
    var now = Date.now();
    for (var key in all) {
      if (key.indexOf(PROP_SESSION_PREFIX) === 0) {
        try {
          var parsed = JSON.parse(all[key]);
          if (!parsed || !parsed.expiresAt || now > parsed.expiresAt) {
            props.deleteProperty(key);
          }
        } catch (e) {
          props.deleteProperty(key);
        }
      }
    }
  } catch (e) {
    // ไม่ให้ขัดจังหวะคำขอหลัก
  }
}

function checkLoginThrottle(username) {
  var key = PROP_LOGIN_FAIL_PREFIX + username;
  var raw = CacheService.getScriptCache().get(key);
  if (!raw) return;
  var count = Number(raw);
  if (count >= MAX_LOGIN_FAILS) {
    throw new Error('พยายามเข้าสู่ระบบผิดพลาดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่อีกครั้ง');
  }
}

function recordLoginFailure(username) {
  var cache = CacheService.getScriptCache();
  var key = PROP_LOGIN_FAIL_PREFIX + username;
  var raw = cache.get(key);
  var next = (raw ? Number(raw) : 0) + 1;
  cache.put(key, String(next), LOGIN_LOCKOUT_SECONDS);
}

function clearLoginFailure(username) {
  CacheService.getScriptCache().remove(PROP_LOGIN_FAIL_PREFIX + username);
}

/* =========================
 * Auth & Setup Handlers
 * ========================= */

function handleStatus() {
  var users = getAllUserRecords();
  var ids = getWorkspaceIds();
  return jsonResponse({
    ok: true,
    needsSetup: users.length === 0,
    hasWorkspaceTarget: Boolean(ids.driveFolderId && ids.logSheetId),
  });
}

function handleSetupAdmin(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var existingUsers = getAllUserRecords();
    if (existingUsers.length > 0) {
      return jsonResponse({
        ok: false,
        code: 'SETUP_LOCKED',
        error: 'ระบบได้รับการตั้งค่าผู้ดูแลระบบไปแล้ว ไม่สามารถตั้งค่าซ้ำได้',
      });
    }

    var username = normalizeUsername(payload.username);
    var displayName = typeof payload.displayName === 'string' ? payload.displayName.trim() : '';
    var password = typeof payload.password === 'string' ? payload.password : '';
    var driveFolderId = extractResourceId(payload.driveFolderId || '');
    var logSheetId = extractResourceId(payload.logSheetId || '');

    validateUsername(username);
    validatePassword(password);
    if (!displayName) {
      displayName = username;
    }

    var props = PropertiesService.getScriptProperties();
    var currentDriveId = (props.getProperty(PROP_DRIVE_FOLDER_ID) || '').trim();
    var currentSheetId = (props.getProperty(PROP_LOG_SHEET_ID) || '').trim();
    var finalDriveId = driveFolderId || currentDriveId;
    var finalSheetId = logSheetId || currentSheetId;

    if (!finalDriveId || !finalSheetId) {
      throw new Error('กรุณาระบุทั้ง Google Drive Folder ID และ Google Sheet Log ID');
    }

    verifyDriveFolderInternal(finalDriveId);
    verifyLogSheetInternal(finalSheetId);

    props.setProperty(PROP_DRIVE_FOLDER_ID, finalDriveId);
    props.setProperty(PROP_LOG_SHEET_ID, finalSheetId);

    var salt = Utilities.getUuid() + Utilities.getUuid();
    var adminRecord = {
      username: username,
      displayName: displayName,
      role: 'admin',
      salt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString(),
    };
    saveUserRecord(adminRecord);

    var token = createSession(adminRecord);
    return jsonResponse({
      ok: true,
      token: token,
      user: publicUserView(adminRecord),
      workspace: {
        driveFolderId: finalDriveId,
        logSheetId: finalSheetId,
      },
    });
  } finally {
    lock.releaseLock();
  }
}

function handleLogin(payload) {
  var username = normalizeUsername(payload.username);
  var password = typeof payload.password === 'string' ? payload.password : '';

  if (!username || !password) {
    return jsonResponse({
      ok: false,
      error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน',
    });
  }

  checkLoginThrottle(username);

  var record = getUserRecord(username);
  if (!record || !record.salt || !record.passwordHash) {
    recordLoginFailure(username);
    return jsonResponse({
      ok: false,
      error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    });
  }

  var candidateHash = hashPassword(password, record.salt);
  if (!timingSafeEqualStr(candidateHash, record.passwordHash)) {
    recordLoginFailure(username);
    return jsonResponse({
      ok: false,
      error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    });
  }

  clearLoginFailure(username);
  cleanupExpiredSessionsBestEffort();

  var token = createSession(record);
  var ids = getWorkspaceIds();
  return jsonResponse({
    ok: true,
    token: token,
    user: publicUserView(record),
    workspace: {
      driveFolderId: ids.driveFolderId,
      logSheetId: ids.logSheetId,
    },
  });
}

function handleLogout(rawToken) {
  if (rawToken) {
    deleteSessionByHash(sha256Hex(rawToken));
  }
  return jsonResponse({ ok: true });
}

function handleMe(session) {
  var ids = getWorkspaceIds();
  return jsonResponse({
    ok: true,
    user: {
      username: session.username,
      displayName: session.displayName,
      role: session.role,
    },
    workspace: {
      driveFolderId: ids.driveFolderId,
      logSheetId: ids.logSheetId,
    },
  });
}

/* =========================
 * Admin User Management
 * ========================= */

function handleListUsers() {
  var users = getAllUserRecords().map(publicUserView);
  return jsonResponse({ ok: true, users: users });
}

function handleCreateUser(payload) {
  var username = normalizeUsername(payload.username);
  var displayName = typeof payload.displayName === 'string' ? payload.displayName.trim() : '';
  var password = typeof payload.password === 'string' ? payload.password : '';
  var role = payload.role === 'admin' ? 'admin' : 'user';

  validateUsername(username);
  validatePassword(password);
  if (!ALLOWED_ROLES[role]) {
    throw new Error('สิทธิ์ผู้ใช้งานไม่ถูกต้อง');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (getUserRecord(username)) {
      throw new Error('มีชื่อผู้ใช้ "' + username + '" อยู่ในระบบแล้ว กรุณาใช้ชื่ออื่น');
    }

    var salt = Utilities.getUuid() + Utilities.getUuid();
    var record = {
      username: username,
      displayName: displayName || username,
      role: role,
      salt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString(),
    };
    saveUserRecord(record);

    return jsonResponse({ ok: true, user: publicUserView(record) });
  } finally {
    lock.releaseLock();
  }
}

function handleResetUserPassword(payload) {
  var username = normalizeUsername(payload.username);
  var newPassword = typeof payload.newPassword === 'string' ? payload.newPassword : '';
  validateUsername(username);
  validatePassword(newPassword);

  var record = getUserRecord(username);
  if (!record) {
    throw new Error('ไม่พบผู้ใช้งานชื่อ "' + username + '"');
  }

  var salt = Utilities.getUuid() + Utilities.getUuid();
  record.salt = salt;
  record.passwordHash = hashPassword(newPassword, salt);
  saveUserRecord(record);
  clearLoginFailure(username);

  return jsonResponse({ ok: true, user: publicUserView(record) });
}

function handleDeleteUser(session, payload) {
  var username = normalizeUsername(payload.username);
  validateUsername(username);

  if (username === session.username) {
    throw new Error('ไม่สามารถลบบัญชีของตัวเองที่กำลังใช้งานอยู่ได้');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var record = getUserRecord(username);
    if (!record) {
      throw new Error('ไม่พบผู้ใช้งานชื่อ "' + username + '"');
    }

    if (record.role === 'admin') {
      var adminCount = getAllUserRecords().filter(function (u) {
        return u.role === 'admin';
      }).length;
      if (adminCount <= 1) {
        throw new Error('ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายออกจากระบบได้');
      }
    }

    PropertiesService.getScriptProperties().deleteProperty(
      PROP_USER_PREFIX + username
    );
    return jsonResponse({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function handleUpdateWorkspaceConfig(payload) {
  var driveFolderId = extractResourceId(payload.driveFolderId || '');
  var logSheetId = extractResourceId(payload.logSheetId || '');

  if (!driveFolderId || !logSheetId) {
    throw new Error('กรุณาระบุทั้ง Google Drive Folder ID และ Google Sheet Log ID');
  }

  var folderInfo = verifyDriveFolderInternal(driveFolderId);
  var sheetInfo = verifyLogSheetInternal(logSheetId);

  var props = PropertiesService.getScriptProperties();
  props.setProperty(PROP_DRIVE_FOLDER_ID, driveFolderId);
  props.setProperty(PROP_LOG_SHEET_ID, logSheetId);

  return jsonResponse({
    ok: true,
    workspace: {
      driveFolderId: driveFolderId,
      logSheetId: logSheetId,
      folderName: folderInfo.name,
      sheetTitle: sheetInfo.title,
    },
  });
}

/* =========================
 * Google Drive & Sheets Helpers
 * ========================= */

function getOAuthHeaders(contentType) {
  var headers = {
    Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
  };
  if (contentType) {
    headers['Content-Type'] = contentType;
  }
  return headers;
}

function escapeDriveQueryValue(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function driveFetchJson(url, options, contextLabel) {
  var res = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options));
  var status = res.getResponseCode();
  var text = res.getContentText() || '';
  if (status < 200 || status >= 300) {
    var apiMsg = '';
    try {
      var parsed = JSON.parse(text);
      apiMsg = (parsed.error && parsed.error.message) || '';
    } catch (e) {}
    if (status === 404) {
      throw new Error('ไม่พบรายการที่ต้องการขณะ' + contextLabel);
    }
    if (status === 403) {
      throw new Error('บัญชีเจ้าของระบบไม่มีสิทธิ์' + contextLabel + (apiMsg ? ' (' + apiMsg + ')' : ''));
    }
    throw new Error('ไม่สามารถ' + contextLabel + 'ได้ (รหัส ' + status + (apiMsg ? ': ' + apiMsg : '') + ')');
  }
  return text ? JSON.parse(text) : {};
}

function verifyDriveFolderInternal(folderId) {
  var url =
    DRIVE_FILES_API +
    '/' +
    encodeURIComponent(folderId) +
    '?supportsAllDrives=true&fields=id,name,mimeType,trashed,capabilities(canAddChildren)';
  var meta = driveFetchJson(
    url,
    { method: 'get', headers: getOAuthHeaders() },
    'ตรวจสอบโฟลเดอร์ Google Drive'
  );
  if (meta.trashed) {
    throw new Error('โฟลเดอร์ Google Drive นี้อยู่ในถังขยะ กรุณาเลือกโฟลเดอร์อื่น');
  }
  if (meta.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('รหัสที่ระบุไม่ใช่โฟลเดอร์ Google Drive');
  }
  if (meta.capabilities && meta.capabilities.canAddChildren === false) {
    throw new Error('บัญชีเจ้าของสคริปต์ไม่มีสิทธิ์เพิ่มไฟล์ในโฟลเดอร์ "' + meta.name + '"');
  }
  return { id: meta.id, name: meta.name };
}

function verifyLogSheetInternal(sheetId) {
  var url =
    SHEETS_API +
    '/' +
    encodeURIComponent(sheetId) +
    '?fields=spreadsheetId,properties(title)';
  var meta = driveFetchJson(
    url,
    { method: 'get', headers: getOAuthHeaders() },
    'ตรวจสอบ Google Sheet Log'
  );
  return {
    spreadsheetId: meta.spreadsheetId,
    title: (meta.properties && meta.properties.title) || 'Google Sheet Log',
  };
}

function formatBangkokLogTimestamp(isoString) {
  var date = isoString ? new Date(isoString) : new Date();
  if (isNaN(date.getTime())) date = new Date();
  var day = Utilities.formatDate(date, 'Asia/Bangkok', 'dd');
  var month = Utilities.formatDate(date, 'Asia/Bangkok', 'MM');
  var yearCE = Number(Utilities.formatDate(date, 'Asia/Bangkok', 'yyyy'));
  var time = Utilities.formatDate(date, 'Asia/Bangkok', 'HH:mm:ss');
  return day + '/' + month + '/' + (yearCE + 543) + ' ' + time;
}

function appendSheetLogRowsInternal(rows) {
  var ids = getWorkspaceIds();
  if (!ids.logSheetId || !rows || rows.length === 0) return;

  var url =
    SHEETS_API +
    '/' +
    encodeURIComponent(ids.logSheetId) +
    '/values/A:G:append?valueInputOption=RAW';

  var values = rows.map(function (entry) {
    return [
      formatBangkokLogTimestamp(entry.timestampIso),
      String(entry.userName || ''),
      String(entry.userEmail || ''),
      String(entry.action || ''),
      String(entry.albumName || ''),
      String(entry.fileName || ''),
      String(entry.fileId || ''),
    ];
  });

  driveFetchJson(
    url,
    {
      method: 'post',
      headers: getOAuthHeaders('application/json; charset=UTF-8'),
      payload: JSON.stringify({
        majorDimension: 'ROWS',
        values: values,
      }),
    },
    'บันทึก Log ลง Google Sheets'
  );
}

function resolveFileOwnership(file, session) {
  var appProps = file.appProperties || {};
  var archiveOwner = normalizeUsername(appProps.archiveOwner || '');
  var archiveOwnerName = appProps.archiveOwnerName || '';

  var ownerMeta = (file.owners && file.owners[0]) || file.lastModifyingUser || {};
  var uploaderEmail = archiveOwner || ownerMeta.emailAddress || '';
  var uploaderName =
    archiveOwnerName || archiveOwner || ownerMeta.displayName || uploaderEmail || 'ไม่ระบุผู้อัปโหลด';

  var isOwner =
    session.role === 'admin' ||
    (Boolean(archiveOwner) && archiveOwner === session.username);

  return {
    uploaderName: uploaderName,
    uploaderEmail: uploaderEmail,
    isOwner: isOwner,
  };
}

function assertItemOwnership(fileId, session, actionLabel) {
  var url =
    DRIVE_FILES_API +
    '/' +
    encodeURIComponent(fileId) +
    '?supportsAllDrives=true&fields=id,name,appProperties,trashed';
  var meta = driveFetchJson(
    url,
    { method: 'get', headers: getOAuthHeaders() },
    'ตรวจสอบสิทธิ์รายการ'
  );
  if (meta.trashed) {
    throw new Error('รายการนี้ถูกย้ายไปถังขยะแล้ว');
  }
  var appProps = meta.appProperties || {};
  var archiveOwner = normalizeUsername(appProps.archiveOwner || '');
  if (session.role !== 'admin' && (!archiveOwner || archiveOwner !== session.username)) {
    var err = new Error('คุณไม่มีสิทธิ์' + actionLabel + 'รายการนี้ (เฉพาะผู้สร้างหรือผู้ดูแลระบบเท่านั้น)');
    err.code = 'FORBIDDEN';
    throw err;
  }
  return meta;
}

/* =========================
 * Drive & Sheets Action Handlers
 * ========================= */

function handleListAlbums(session, payload) {
  var ids = getWorkspaceIds();
  var parentId =
    typeof payload.parentFolderId === 'string' && payload.parentFolderId.trim()
      ? payload.parentFolderId.trim()
      : ids.driveFolderId;

  if (!parentId) {
    throw new Error('ยังไม่ได้ตั้งค่าโฟลเดอร์กลาง Google Drive');
  }

  var albums = [];
  var pageToken = '';
  var escaped = escapeDriveQueryValue(parentId);
  var q =
    "'" +
    escaped +
    "' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false";

  do {
    var url =
      DRIVE_FILES_API +
      '?q=' +
      encodeURIComponent(q) +
      '&orderBy=' +
      encodeURIComponent('createdTime desc') +
      '&pageSize=100' +
      '&supportsAllDrives=true&includeItemsFromAllDrives=true' +
      '&fields=' +
      encodeURIComponent(
        'nextPageToken,files(id,name,createdTime,appProperties,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress))'
      ) +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');

    var data = driveFetchJson(
      url,
      { method: 'get', headers: getOAuthHeaders() },
      'ดึงรายการโฟลเดอร์'
    );

    var files = data.files || [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var own = resolveFileOwnership(f, session);
      albums.push({
        id: f.id,
        name: f.name,
        createdTime: f.createdTime || '',
        uploaderName: own.uploaderName,
        uploaderEmail: own.uploaderEmail,
        isOwner: own.isOwner,
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return jsonResponse({ ok: true, albums: albums });
}

function handleListPhotos(session, payload) {
  var albumId = typeof payload.albumId === 'string' ? payload.albumId.trim() : '';
  if (!albumId) {
    throw new Error('ไม่พบรหัสโฟลเดอร์');
  }

  var photos = [];
  var pageToken = '';
  var escaped = escapeDriveQueryValue(albumId);
  var q =
    "'" +
    escaped +
    "' in parents and mimeType contains 'image/' and trashed = false";

  do {
    var url =
      DRIVE_FILES_API +
      '?q=' +
      encodeURIComponent(q) +
      '&orderBy=' +
      encodeURIComponent('createdTime desc') +
      '&pageSize=200' +
      '&supportsAllDrives=true&includeItemsFromAllDrives=true' +
      '&fields=' +
      encodeURIComponent(
        'nextPageToken,files(id,name,mimeType,size,createdTime,thumbnailLink,appProperties,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress))'
      ) +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');

    var data = driveFetchJson(
      url,
      { method: 'get', headers: getOAuthHeaders() },
      'ดึงรูปภาพในโฟลเดอร์'
    );

    var files = data.files || [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var own = resolveFileOwnership(f, session);
      photos.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        size: f.size,
        createdTime: f.createdTime || '',
        uploaderName: own.uploaderName,
        uploaderEmail: own.uploaderEmail,
        isOwner: own.isOwner,
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return jsonResponse({ ok: true, photos: photos });
}

function handleSearchDeep(session, payload) {
  var ids = getWorkspaceIds();
  var rootId =
    typeof payload.parentFolderId === 'string' && payload.parentFolderId.trim()
      ? payload.parentFolderId.trim()
      : ids.driveFolderId;

  var rawQuery = typeof payload.query === 'string' ? payload.query.trim() : '';
  if (!rootId) {
    throw new Error('ยังไม่ได้ตั้งค่าโฟลเดอร์กลาง Google Drive');
  }
  if (!rawQuery) {
    return jsonResponse({ ok: true, folders: [], photos: [], truncated: false });
  }

  var MAX_FOLDERS = 120;
  var MAX_PHOTOS = 100;
  var BATCH_SIZE = 12;
  var qLower = rawQuery.toLowerCase();
  var escapedQuery = escapeDriveQueryValue(rawQuery);

  var folderMetaById = {};
  var pathById = {};
  var visited = {};
  visited[rootId] = true;
  pathById[rootId] = [];

  var frontier = [rootId];
  var allFolderIds = [rootId];
  var truncated = false;

  while (frontier.length > 0 && allFolderIds.length < MAX_FOLDERS) {
    var nextFrontier = [];
    for (var b = 0; b < frontier.length; b += BATCH_SIZE) {
      if (allFolderIds.length >= MAX_FOLDERS) {
        truncated = true;
        break;
      }
      var batch = frontier.slice(b, b + BATCH_SIZE);
      var parentClauses = [];
      for (var p = 0; p < batch.length; p++) {
        parentClauses.push("'" + escapeDriveQueryValue(batch[p]) + "' in parents");
      }
      var folderQ =
        '(' +
        parentClauses.join(' or ') +
        ") and mimeType = 'application/vnd.google-apps.folder' and trashed = false";

      var pageToken = '';
      do {
        var folderUrl =
          DRIVE_FILES_API +
          '?q=' +
          encodeURIComponent(folderQ) +
          '&orderBy=' +
          encodeURIComponent('createdTime desc') +
          '&pageSize=100' +
          '&supportsAllDrives=true&includeItemsFromAllDrives=true' +
          '&fields=' +
          encodeURIComponent(
            'nextPageToken,files(id,name,parents,createdTime,appProperties,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress))'
          ) +
          (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');

        var folderData = driveFetchJson(
          folderUrl,
          { method: 'get', headers: getOAuthHeaders() },
          'ค้นหาโฟลเดอร์ย่อย'
        );

        var foundFolders = folderData.files || [];
        for (var i = 0; i < foundFolders.length; i++) {
          var f = foundFolders[i];
          if (visited[f.id]) continue;
          if (allFolderIds.length >= MAX_FOLDERS) {
            truncated = true;
            break;
          }
          visited[f.id] = true;

          var parentId = '';
          if (f.parents && f.parents.length > 0) {
            for (var pi = 0; pi < f.parents.length; pi++) {
              if (pathById[f.parents[pi]]) {
                parentId = f.parents[pi];
                break;
              }
            }
          }
          if (!parentId && batch.length === 1) {
            parentId = batch[0];
          }

          var own = resolveFileOwnership(f, session);
          var albumItem = {
            id: f.id,
            name: f.name,
            createdTime: f.createdTime || '',
            uploaderName: own.uploaderName,
            uploaderEmail: own.uploaderEmail,
            isOwner: own.isOwner,
          };
          var parentPath = parentId && pathById[parentId] ? pathById[parentId] : [];
          var fullPath = parentPath.concat([albumItem]);
          pathById[f.id] = fullPath;
          folderMetaById[f.id] = albumItem;
          allFolderIds.push(f.id);
          nextFrontier.push(f.id);
        }

        pageToken = folderData.nextPageToken || '';
      } while (pageToken && allFolderIds.length < MAX_FOLDERS);
    }
    frontier = nextFrontier;
  }

  var matchedFolders = [];
  for (var fi = 1; fi < allFolderIds.length; fi++) {
    var fid = allFolderIds[fi];
    var fItem = folderMetaById[fid];
    var fPath = pathById[fid] || [fItem];
    var pathNames = [];
    for (var pn = 0; pn < fPath.length; pn++) {
      pathNames.push(fPath[pn].name);
    }
    var pathLabel = pathNames.join(' / ');
    if (
      String(fItem.name || '').toLowerCase().indexOf(qLower) !== -1 ||
      pathLabel.toLowerCase().indexOf(qLower) !== -1 ||
      String(fItem.uploaderName || '').toLowerCase().indexOf(qLower) !== -1 ||
      String(fItem.uploaderEmail || '').toLowerCase().indexOf(qLower) !== -1
    ) {
      matchedFolders.push({
        id: fItem.id,
        name: fItem.name,
        createdTime: fItem.createdTime,
        uploaderName: fItem.uploaderName,
        uploaderEmail: fItem.uploaderEmail,
        isOwner: fItem.isOwner,
        folderPath: fPath,
        pathLabel: pathLabel,
      });
    }
  }

  var matchedPhotos = [];
  var seenPhotoIds = {};
  for (var pb = 0; pb < allFolderIds.length && matchedPhotos.length < MAX_PHOTOS; pb += BATCH_SIZE) {
    var pBatch = allFolderIds.slice(pb, pb + BATCH_SIZE);
    var pClauses = [];
    for (var pp = 0; pp < pBatch.length; pp++) {
      pClauses.push("'" + escapeDriveQueryValue(pBatch[pp]) + "' in parents");
    }
    var photoQ =
      '(' +
      pClauses.join(' or ') +
      ") and mimeType contains 'image/' and name contains '" +
      escapedQuery +
      "' and trashed = false";

    var photoPageToken = '';
    do {
      var photoUrl =
        DRIVE_FILES_API +
        '?q=' +
        encodeURIComponent(photoQ) +
        '&orderBy=' +
        encodeURIComponent('createdTime desc') +
        '&pageSize=100' +
        '&supportsAllDrives=true&includeItemsFromAllDrives=true' +
        '&fields=' +
        encodeURIComponent(
          'nextPageToken,files(id,name,parents,mimeType,size,createdTime,thumbnailLink,appProperties,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress))'
        ) +
        (photoPageToken ? '&pageToken=' + encodeURIComponent(photoPageToken) : '');

      var photoData = driveFetchJson(
        photoUrl,
        { method: 'get', headers: getOAuthHeaders() },
        'ค้นหารูปภาพในโฟลเดอร์ย่อย'
      );

      var foundPhotos = photoData.files || [];
      for (var k = 0; k < foundPhotos.length; k++) {
        var ph = foundPhotos[k];
        if (seenPhotoIds[ph.id]) continue;
        if (matchedPhotos.length >= MAX_PHOTOS) {
          truncated = true;
          break;
        }
        seenPhotoIds[ph.id] = true;

        var phParentId = rootId;
        if (ph.parents && ph.parents.length > 0) {
          for (var ppi = 0; ppi < ph.parents.length; ppi++) {
            if (pathById[ph.parents[ppi]]) {
              phParentId = ph.parents[ppi];
              break;
            }
          }
        }
        var phPath = pathById[phParentId] || [];
        var phPathNames = [];
        for (var qn = 0; qn < phPath.length; qn++) {
          phPathNames.push(phPath[qn].name);
        }
        var phPathLabel = phPathNames.length > 0 ? phPathNames.join(' / ') : 'คลังบันทึกภาพ';
        var phFolderName =
          phPath.length > 0 ? phPath[phPath.length - 1].name : 'คลังบันทึกภาพ';
        var phOwn = resolveFileOwnership(ph, session);

        matchedPhotos.push({
          id: ph.id,
          name: ph.name,
          mimeType: ph.mimeType,
          size: ph.size,
          createdTime: ph.createdTime || '',
          uploaderName: phOwn.uploaderName,
          uploaderEmail: phOwn.uploaderEmail,
          isOwner: phOwn.isOwner,
          folderId: phParentId,
          folderName: phFolderName,
          folderPath: phPath,
          pathLabel: phPathLabel,
        });
      }

      photoPageToken = photoData.nextPageToken || '';
    } while (photoPageToken && matchedPhotos.length < MAX_PHOTOS);
  }

  return jsonResponse({
    ok: true,
    folders: matchedFolders,
    photos: matchedPhotos,
    truncated: truncated,
  });
}

function buildSizedThumbUrl(thumbnailLink, size) {
  if (/=s\d+$/.test(thumbnailLink)) {
    return thumbnailLink.replace(/=s\d+$/, '=s' + size);
  }
  if (/=[^/]+$/.test(thumbnailLink)) {
    return thumbnailLink.replace(/=[^/]+$/, '=s' + size);
  }
  return thumbnailLink + '=s' + size;
}

function fetchImageBase64FromDrive(fileId, preferFull, thumbSize) {
  var metaUrl =
    DRIVE_FILES_API +
    '/' +
    encodeURIComponent(fileId) +
    '?supportsAllDrives=true&fields=id,name,mimeType,size,thumbnailLink';
  var meta = driveFetchJson(
    metaUrl,
    { method: 'get', headers: getOAuthHeaders() },
    'โหลดข้อมูลรูปภาพ'
  );

  if (!preferFull && meta.thumbnailLink) {
    var thumbUrl = buildSizedThumbUrl(meta.thumbnailLink, thumbSize || 480);
    var thumbRes = UrlFetchApp.fetch(thumbUrl, {
      method: 'get',
      headers: getOAuthHeaders(),
      muteHttpExceptions: true,
    });
    if (thumbRes.getResponseCode() >= 200 && thumbRes.getResponseCode() < 300) {
      var thumbBlob = thumbRes.getBlob();
      var thumbBytes = thumbBlob.getBytes();
      if (thumbBytes && thumbBytes.length > 0) {
        return {
          mimeType: thumbBlob.getContentType() || 'image/jpeg',
          base64Data: Utilities.base64Encode(thumbBytes),
        };
      }
    }
  }

  var fileSize = Number(meta.size || 0);
  if (fileSize > MAX_INLINE_PREVIEW_BYTES) {
    if (meta.thumbnailLink) {
      var largeThumbUrl = buildSizedThumbUrl(meta.thumbnailLink, 2400);
      var largeThumbRes = UrlFetchApp.fetch(largeThumbUrl, {
        method: 'get',
        headers: getOAuthHeaders(),
        muteHttpExceptions: true,
      });
      if (largeThumbRes.getResponseCode() >= 200 && largeThumbRes.getResponseCode() < 300) {
        var largeThumbBlob = largeThumbRes.getBlob();
        var largeThumbBytes = largeThumbBlob.getBytes();
        if (largeThumbBytes && largeThumbBytes.length > 0) {
          return {
            mimeType: largeThumbBlob.getContentType() || 'image/jpeg',
            base64Data: Utilities.base64Encode(largeThumbBytes),
          };
        }
      }
    }
    throw new Error(
      'ไฟล์ภาพมีขนาดใหญ่เกินกว่า 25 MB สำหรับเปิดผ่านโหมดนี้ กรุณาเปิดไฟล์จาก Google Drive โดยตรง'
    );
  }

  var mediaUrl =
    DRIVE_FILES_API +
    '/' +
    encodeURIComponent(fileId) +
    '?alt=media&supportsAllDrives=true';
  var mediaRes = UrlFetchApp.fetch(mediaUrl, {
    method: 'get',
    headers: getOAuthHeaders(),
    muteHttpExceptions: true,
  });

  if (mediaRes.getResponseCode() < 200 || mediaRes.getResponseCode() >= 300) {
    throw new Error('ไม่สามารถดาวน์โหลดรูปภาพ "' + (meta.name || '') + '" ได้');
  }

  var blob = mediaRes.getBlob();
  return {
    mimeType: meta.mimeType || blob.getContentType() || 'image/jpeg',
    base64Data: Utilities.base64Encode(blob.getBytes()),
  };
}

function handleGetAlbumCover(payload) {
  var albumId = typeof payload.albumId === 'string' ? payload.albumId.trim() : '';
  if (!albumId) {
    return jsonResponse({ ok: true, cover: null });
  }

  var escaped = escapeDriveQueryValue(albumId);
  var q =
    "'" +
    escaped +
    "' in parents and mimeType contains 'image/' and trashed = false";
  var url =
    DRIVE_FILES_API +
    '?q=' +
    encodeURIComponent(q) +
    '&orderBy=' +
    encodeURIComponent('createdTime desc') +
    '&pageSize=1' +
    '&supportsAllDrives=true&includeItemsFromAllDrives=true' +
    '&fields=files(id,name)';

  var data = driveFetchJson(
    url,
    { method: 'get', headers: getOAuthHeaders() },
    'โหลดภาพปกโฟลเดอร์'
  );

  var first = data.files && data.files[0];
  if (!first) {
    return jsonResponse({ ok: true, cover: null });
  }

  var img = fetchImageBase64FromDrive(first.id, false, 600);
  return jsonResponse({ ok: true, cover: img });
}

function handleGetPhotoData(payload) {
  var fileId = typeof payload.fileId === 'string' ? payload.fileId.trim() : '';
  var full = Boolean(payload.full);
  if (!fileId) {
    throw new Error('ไม่พบรหัสรูปภาพ');
  }
  var img = fetchImageBase64FromDrive(fileId, full, full ? 1600 : 480);
  return jsonResponse({ ok: true, photo: img });
}

function handleCreateFolder(session, payload) {
  var ids = getWorkspaceIds();
  var parentId =
    typeof payload.parentFolderId === 'string' && payload.parentFolderId.trim()
      ? payload.parentFolderId.trim()
      : ids.driveFolderId;
  var name = typeof payload.name === 'string' ? payload.name.trim() : '';

  if (!parentId) {
    throw new Error('ยังไม่ได้ตั้งค่าโฟลเดอร์กลาง Google Drive');
  }
  if (!name) {
    throw new Error('กรุณาระบุชื่อโฟลเดอร์');
  }

  var url =
    DRIVE_FILES_API +
    '?supportsAllDrives=true&fields=id,name,createdTime,appProperties';
  var created = driveFetchJson(
    url,
    {
      method: 'post',
      headers: getOAuthHeaders('application/json; charset=UTF-8'),
      payload: JSON.stringify({
        name: name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
        appProperties: {
          archiveOwner: session.username,
          archiveOwnerName: session.displayName,
        },
      }),
    },
    'สร้างโฟลเดอร์'
  );

  if (payload.logSubfolderCreation && payload.parentFolderName) {
    try {
      appendSheetLogRowsInternal([
        {
          timestampIso: new Date().toISOString(),
          userName: session.displayName,
          userEmail: session.username,
          action: 'สร้างโฟลเดอร์',
          albumName: created.name,
          fileName: '(โฟลเดอร์ย่อยใน "' + payload.parentFolderName + '")',
          fileId: created.id,
        },
      ]);
    } catch (logErr) {
      // คืนผลสำเร็จของการสร้างโฟลเดอร์พร้อมแจ้งเตือน logWarning
      return jsonResponse({
        ok: true,
        album: {
          id: created.id,
          name: created.name,
          createdTime: created.createdTime || new Date().toISOString(),
          uploaderName: session.displayName,
          uploaderEmail: session.username,
          isOwner: true,
        },
        logWarning: logErr.message || 'ไม่สามารถบันทึก Log ลง Google Sheets ได้',
      });
    }
  }

  return jsonResponse({
    ok: true,
    album: {
      id: created.id,
      name: created.name,
      createdTime: created.createdTime || new Date().toISOString(),
      uploaderName: session.displayName,
      uploaderEmail: session.username,
      isOwner: true,
    },
  });
}

function handleRenameFolder(session, payload) {
  var folderId = typeof payload.folderId === 'string' ? payload.folderId.trim() : '';
  var newName = typeof payload.newName === 'string' ? payload.newName.trim() : '';
  if (!folderId || !newName) {
    throw new Error('กรุณาระบุรหัสโฟลเดอร์และชื่อใหม่ให้ครบถ้วน');
  }

  var existing = assertItemOwnership(folderId, session, 'แก้ไขชื่อ');
  var oldName = existing.name || '';

  var url =
    DRIVE_FILES_API +
    '/' +
    encodeURIComponent(folderId) +
    '?supportsAllDrives=true&fields=id,name';
  var updated = driveFetchJson(
    url,
    {
      method: 'patch',
      headers: getOAuthHeaders('application/json; charset=UTF-8'),
      payload: JSON.stringify({ name: newName }),
    },
    'แก้ไขชื่อโฟลเดอร์'
  );

  var savedName = updated.name || newName;
  var logWarning = null;
  try {
    appendSheetLogRowsInternal([
      {
        timestampIso: new Date().toISOString(),
        userName: session.displayName,
        userEmail: session.username,
        action: 'เปลี่ยนชื่อ',
        albumName: savedName,
        fileName: '(เปลี่ยนจาก "' + oldName + '")',
        fileId: folderId,
      },
    ]);
  } catch (logErr) {
    logWarning = logErr.message || 'ไม่สามารถบันทึก Log ลง Google Sheets ได้';
  }

  return jsonResponse({ ok: true, name: savedName, logWarning: logWarning });
}

function handleTrashItem(session, payload) {
  var fileId = typeof payload.fileId === 'string' ? payload.fileId.trim() : '';
  var type = payload.type === 'album' ? 'album' : 'photo';
  var albumName = typeof payload.albumName === 'string' ? payload.albumName : '';
  var itemName = typeof payload.itemName === 'string' ? payload.itemName : '';

  if (!fileId) {
    throw new Error('ไม่พบรหัสรายการที่ต้องการลบ');
  }

  var existing = assertItemOwnership(fileId, session, 'ลบ');
  var resolvedName = itemName || existing.name || '';

  var url =
    DRIVE_FILES_API +
    '/' +
    encodeURIComponent(fileId) +
    '?supportsAllDrives=true&fields=id,trashed';
  driveFetchJson(
    url,
    {
      method: 'patch',
      headers: getOAuthHeaders('application/json; charset=UTF-8'),
      payload: JSON.stringify({ trashed: true }),
    },
    'ย้ายรายการไปถังขยะ'
  );

  var logWarning = null;
  try {
    appendSheetLogRowsInternal([
      {
        timestampIso: new Date().toISOString(),
        userName: session.displayName,
        userEmail: session.username,
        action: 'ลบ',
        albumName: type === 'album' ? resolvedName : albumName,
        fileName: type === 'album' ? '(ทั้งอัลบั้ม)' : resolvedName,
        fileId: fileId,
      },
    ]);
  } catch (logErr) {
    logWarning = logErr.message || 'ไม่สามารถบันทึก Log ลง Google Sheets ได้';
  }

  return jsonResponse({ ok: true, logWarning: logWarning });
}

function handleUploadPhoto(session, payload) {
  var albumId = typeof payload.albumId === 'string' ? payload.albumId.trim() : '';
  var fileName = typeof payload.fileName === 'string' ? payload.fileName.trim() : '';
  var mimeType =
    typeof payload.mimeType === 'string' ? payload.mimeType.trim().toLowerCase() : '';
  var base64Data = typeof payload.base64Data === 'string' ? payload.base64Data : '';

  if (!albumId || !fileName || !base64Data) {
    throw new Error('ข้อมูลไฟล์รูปภาพไม่ครบถ้วน');
  }
  if (!ALLOWED_UPLOAD_MIMES[mimeType]) {
    throw new Error('ไม่รองรับชนิดไฟล์ "' + mimeType + '"');
  }
  if (mimeType === 'image/jpg') {
    mimeType = 'image/jpeg';
  }

  var bytes = Utilities.base64Decode(base64Data);
  if (!bytes || bytes.length === 0) {
    throw new Error('ไฟล์รูปภาพ "' + fileName + '" ว่างเปล่า');
  }
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new Error(
      'ไฟล์ "' +
        fileName +
        '" มีขนาดเกิน 25 MB สำหรับการอัปโหลดผ่านโหมด User / Pass กรุณาย่อขนาดภาพก่อนอัปโหลด'
    );
  }

  var boundary = '-------PhotoArchiveBoundary' + Utilities.getUuid().replace(/-/g, '');
  var metadata = {
    name: fileName,
    parents: [albumId],
    appProperties: {
      archiveOwner: session.username,
      archiveOwnerName: session.displayName,
    },
  };

  var prefix =
    '--' +
    boundary +
    '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    '\r\n' +
    '--' +
    boundary +
    '\r\n' +
    'Content-Type: ' +
    mimeType +
    '\r\n' +
    'Content-Transfer-Encoding: base64\r\n\r\n' +
    base64Data +
    '\r\n' +
    '--' +
    boundary +
    '--';

  var uploadUrl = DRIVE_UPLOAD_API + '?uploadType=multipart&supportsAllDrives=true&fields=id,name';
  var uploaded = driveFetchJson(
    uploadUrl,
    {
      method: 'post',
      headers: getOAuthHeaders('multipart/related; boundary=' + boundary),
      payload: prefix,
    },
    'อัปโหลดรูปภาพ "' + fileName + '"'
  );

  return jsonResponse({
    ok: true,
    file: { id: uploaded.id, name: uploaded.name || fileName },
  });
}

function handleLogUploadBatch(session, payload) {
  var albumId = typeof payload.albumId === 'string' ? payload.albumId.trim() : '';
  var albumName = typeof payload.albumName === 'string' ? payload.albumName.trim() : '';
  var files = Array.isArray(payload.files) ? payload.files : [];

  if (!albumId || files.length === 0) {
    return jsonResponse({ ok: true });
  }

  var count = files.length;
  var fileNameText;
  var loggedFileId;

  if (count === 1) {
    fileNameText = String((files[0] && files[0].name) || '');
    loggedFileId = String((files[0] && files[0].id) || albumId);
  } else {
    var preview = files
      .slice(0, 3)
      .map(function (f) {
        return String((f && f.name) || '');
      })
      .join(', ');
    var remaining = count - 3;
    fileNameText =
      remaining > 0
        ? count + ' รูป (' + preview + ' และอีก ' + remaining + ' ไฟล์)'
        : count + ' รูป (' + preview + ')';
    loggedFileId = albumId;
  }

  appendSheetLogRowsInternal([
    {
      timestampIso: new Date().toISOString(),
      userName: session.displayName,
      userEmail: session.username,
      action: 'อัปโหลด',
      albumName: albumName,
      fileName: fileNameText,
      fileId: loggedFileId,
    },
  ]);

  return jsonResponse({ ok: true });
}
