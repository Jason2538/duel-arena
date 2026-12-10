/**
 * DUEL ARENA - Google Apps Script (GAS) Multiplayer, Auth, Ranking & Admin Backend
 * Database: Google Drive Folder ("DUEL_ARENA_DB") storing users.json, matches.json, system.json
 * Ephemeral Rooms & Signaling: CacheService + PropertiesService + LockService
 *
 * Deployment:
 * 1. Open https://script.google.com and create a new project.
 * 2. Paste this entire file into Code.gs.
 * 3. Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    (First run will prompt Google Drive permission to auto-create/access the "DUEL_ARENA_DB" folder.)
 * 4. Copy the Web App URL into js/config.js (GAS_WEBAPP_URL).
 * 5. 관리자 비밀번호 설정: Apps Script 왼쪽 톱니바퀴(프로젝트 설정) -> 스크립트 속성 -> 속성 추가
 *    - 이름: ADMIN_PASSWORD / 값: 6자 이상 비밀번호 (관리자 아이디는 admin)
 *    이 저장소는 누구나 볼 수 있으므로 비밀번호를 코드에 적지 마세요.
 */

var ROOM_PREFIX = 'DUEL_ROOM_';
var ACTIVE_ROOMS_KEY = 'DUEL_ACTIVE_ROOMS';
var QM_KEY = 'DUEL_QM_QUEUE';
var QM_MATCH_PREFIX = 'DUEL_QM_MATCH_';
var SESS_PREFIX = 'DUEL_SESS_';
var ADM_SESS_PREFIX = 'DUEL_ADM_';
var ADMIN_PASS_PROP = 'ADMIN_PASSWORD';
var ADMIN_USERNAME = 'admin'; // 관리자 로그인 아이디 (일반 회원은 이 아이디로 가입 불가)
var ADMIN_PASS_MIN_LEN = 6;
var ADMIN_SESSION_MS = 12 * 60 * 60 * 1000; // 12시간
var USER_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30일
var DB_FILE_PROP_PREFIX = 'DUEL_DB_FILE_';
var FAIL_PREFIX = 'DUEL_FAIL_';
var MIN_MATCH_MS = 4000; // 시작 요청 뒤 이 시간이 지나야 정식 경기로 인정
var RATED_PAIR_DAILY_LIMIT = 10; // 같은 회원끼리 하루에 랭킹에 반영되는 최대 경기 수
var ROOM_PHASES = ['lobby', 'countdown', 'playing', 'result'];
var CLIENT_EVENT_TYPES = ['chat', 'emote', 'game_evt', 'rt_delta', 'rematch_vote', 'start_match', 'phase_change', 'round_result', 'match_leave'];
var HOST_ONLY_EVENT_TYPES = ['start_match', 'phase_change', 'round_result'];
var DB_FOLDER_NAME = 'DUEL_ARENA_DB';
var DB_FOLDER_PROP = 'DUEL_DB_FOLDER_ID';
var DB_CACHE_PREFIX = 'DUEL_DB_TBL_';
var CACHE_TTL_SEC = 21600; // 6 hours
var DB_CACHE_TTL_SEC = 300; // 5 minutes
var GHOST_TIMEOUT_MS = 25000;
var QM_STALE_MS = 8000; // 매칭 화면을 벗어난 사람과 짝지어지지 않도록 짧게
var GAME_GHOST_TIMEOUT_MS = 30000; // 경기 중 이 시간 동안 소식이 없으면 나간 것으로 처리
var ROOM_MAX_CHARS = 80000; // 캐시 저장 한도(100KB)를 넘지 않도록 오래된 기록을 정리하는 기준
var EVENT_BATCH_MAX = 30;
var CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

var SLOTS_BY_MAX = {
  2: ['host', 'guest'],
  3: ['host', 'guest', 'guest2'],
  4: ['host', 'guest', 'guest2', 'guest3']
};

function doGet(e) {
  return jsonOut({
    ok: true,
    service: 'DUEL_ARENA_GAS',
    serverTime: Date.now(),
    version: '2.0.0'
  });
}

function doPost(e) {
  var body = {};
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    body = JSON.parse(raw) || {};
  } catch (err) {
    return jsonOut({ ok: false, error: 'INVALID_JSON', message: '잘못된 요청 형식입니다.' });
  }

  var action = String(body.action || '');
  try {
    switch (action) {
      case 'probe_room':
        return jsonOut(handleProbeRoom(body));
      case 'sync_state':
        return jsonOut(handleSyncState(body));
      case 'poll_events':
        return jsonOut(handlePollEvents(body));
      case 'auth_me':
        return jsonOut(handleAuthMe(body));
      case 'get_rankings':
        return jsonOut(handleGetRankings(body));
      case 'admin_overview':
        return jsonOut(handleAdminOverview(body));
      case 'admin_list_users':
        return jsonOut(handleAdminListUsers(body));
      case 'create_room':
        return jsonOut(withLock(function () { return handleCreateRoom(body); }));
      case 'join_room':
        return jsonOut(withLock(function () { return handleJoinRoom(body); }));
      case 'update_settings':
        return jsonOut(withLock(function () { return handleUpdateSettings(body); }));
      case 'set_ready':
        return jsonOut(withLock(function () { return handleSetReady(body); }));
      case 'leave_room':
        return jsonOut(withLock(function () { return handleLeaveRoom(body); }));
      case 'heartbeat':
        return jsonOut(withLock(function () { return handleHeartbeat(body); }));
      case 'push_event':
        return jsonOut(withLock(function () { return handlePushEvent(body); }));
      case 'quick_match':
        return jsonOut(withLock(function () { return handleQuickMatch(body); }));
      case 'quick_cancel':
        return jsonOut(withLock(function () { return handleQuickCancel(body); }));
      case 'rtc_signal':
        return jsonOut(withLock(function () { return handleRtcSignal(body); }));
      case 'auth_register':
        return jsonOut(withLock(function () { return handleAuthRegister(body); }));
      case 'auth_login':
        return jsonOut(withLock(function () { return handleAuthLogin(body); }));
      case 'auth_logout':
        return jsonOut(withLock(function () { return handleAuthLogout(body); }));
      case 'admin_auth':
        return jsonOut(withLock(function () { return handleAdminAuth(body); }));
      case 'admin_logout':
        return jsonOut(withLock(function () { return handleAdminLogout(body); }));
      case 'admin_update_user':
        return jsonOut(withLock(function () { return handleAdminUpdateUser(body); }));
      case 'admin_delete_user':
        return jsonOut(withLock(function () { return handleAdminDeleteUser(body); }));
      case 'admin_close_room':
        return jsonOut(withLock(function () { return handleAdminCloseRoom(body); }));
      case 'admin_update_system':
        return jsonOut(withLock(function () { return handleAdminUpdateSystem(body); }));
      case 'admin_reset_rankings':
        return jsonOut(withLock(function () { return handleAdminResetRankings(body); }));
      case 'admin_create_user':
        return jsonOut(withLock(function () { return handleAdminCreateUser(body); }));
      case 'admin_close_all_rooms':
        return jsonOut(withLock(function () { return handleAdminCloseAllRooms(body); }));
      case 'admin_change_password':
        return jsonOut(withLock(function () { return handleAdminChangePassword(body); }));
      case 'admin_export_db':
        return jsonOut(handleAdminExportDb(body));
      case 'record_ai_match':
        return jsonOut(withLock(function () { return handleRecordAiMatch(body); }));
      default:
        return jsonOut({ ok: false, error: 'UNKNOWN_ACTION', message: '지원하지 않는 요청입니다: ' + action });
    }
  } catch (err2) {
    return jsonOut({
      ok: false,
      error: 'SERVER_ERROR',
      message: String(err2 && err2.message ? err2.message : err2)
    });
  }
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return { ok: false, error: 'LOCK_TIMEOUT', message: '서버가 혼잡합니다. 잠시 후 다시 시도해 주세요.' };
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// ============================================================================
// Google Drive Folder Database (DUEL_ARENA_DB) + ScriptCache Acceleration
// ============================================================================

function getDbFolder() {
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty(DB_FOLDER_PROP);
  if (folderId) {
    // 이미 쓰던 폴더를 못 열었을 때 새 폴더를 만들면 회원 정보가 빈 상태로 시작되므로, 오류로 멈춘다.
    var existing = DriveApp.getFolderById(folderId);
    if (existing.isTrashed && existing.isTrashed()) {
      throw new Error('데이터 폴더(' + DB_FOLDER_NAME + ')가 휴지통에 있습니다. Google Drive에서 복원해 주세요.');
    }
    return existing;
  }
  var iter = DriveApp.getFoldersByName(DB_FOLDER_NAME);
  var folder = null;
  while (!folder && iter.hasNext()) {
    var cand = iter.next();
    if (!cand.isTrashed || !cand.isTrashed()) folder = cand;
  }
  if (!folder) folder = DriveApp.createFolder(DB_FOLDER_NAME);
  props.setProperty(DB_FOLDER_PROP, folder.getId());
  return folder;
}

/** 저장 파일을 찾는다. 한 번도 만든 적이 없을 때만 null, 있던 파일을 못 열면 오류. */
function findTableFile(name) {
  var props = PropertiesService.getScriptProperties();
  var fileId = props.getProperty(DB_FILE_PROP_PREFIX + name);
  if (fileId) {
    var known = DriveApp.getFileById(fileId);
    if (known.isTrashed && known.isTrashed()) {
      throw new Error(name + '.json 파일이 휴지통에 있습니다. Google Drive에서 복원해 주세요.');
    }
    return known;
  }
  var files = getDbFolder().getFilesByName(name + '.json');
  while (files.hasNext()) {
    var f = files.next();
    if (!f.isTrashed || !f.isTrashed()) {
      props.setProperty(DB_FILE_PROP_PREFIX + name, f.getId());
      return f;
    }
  }
  return null;
}

/**
 * fresh=true: 캐시를 건너뛰고 Drive에서 바로 읽는다. 읽은 값을 고쳐서 다시 저장할 때는 반드시 사용.
 * 읽기에 실패하면 빈 목록을 돌려주지 않고 오류를 낸다(빈 목록이 저장되어 회원이 모두 지워지는 일을 막음).
 */
function loadTable(name, fallbackObj, fresh) {
  var cacheKey = DB_CACHE_PREFIX + name;
  if (!fresh) {
    try {
      var cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
  }

  var file = findTableFile(name);
  if (!file) return JSON.parse(JSON.stringify(fallbackObj));

  var raw = file.getBlob().getDataAsString();
  var obj = raw ? JSON.parse(raw) : null;
  if (!obj || typeof obj !== 'object') {
    throw new Error(name + '.json 파일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
  if (!fresh) cacheTable(cacheKey, raw);
  return obj;
}

function saveTable(name, obj) {
  var raw = JSON.stringify(obj);
  var cacheKey = DB_CACHE_PREFIX + name;
  var file = findTableFile(name);
  if (file) {
    file.setContent(raw);
  } else {
    file = getDbFolder().createFile(name + '.json', raw, 'application/json');
    PropertiesService.getScriptProperties().setProperty(DB_FILE_PROP_PREFIX + name, file.getId());
  }
  cacheTable(cacheKey, raw);
}

function cacheTable(cacheKey, raw) {
  var cache = CacheService.getScriptCache();
  try {
    cache.put(cacheKey, raw, DB_CACHE_TTL_SEC);
  } catch (e) {
    // 100KB를 넘으면 캐시에 못 넣는다. 옛 내용이 남지 않도록 지운다.
    try { cache.remove(cacheKey); } catch (e2) {}
  }
}

function getDefaultSystem() {
  return {
    announcement: '',
    allowSignup: true,
    allowGuestPlay: true,
    maintenanceMode: false,
    disabledGames: [],
    featuredGames: []
  };
}

function loadSystem(fresh) {
  var sys = loadTable('system', getDefaultSystem(), fresh);
  if (!Array.isArray(sys.disabledGames)) sys.disabledGames = [];
  if (!Array.isArray(sys.featuredGames)) sys.featuredGames = [];
  if (typeof sys.allowSignup !== 'boolean') sys.allowSignup = true;
  if (typeof sys.allowGuestPlay !== 'boolean') sys.allowGuestPlay = true;
  if (typeof sys.maintenanceMode !== 'boolean') sys.maintenanceMode = false;
  if (typeof sys.announcement !== 'string') sys.announcement = '';
  return sys;
}

function loadUsers(fresh) {
  var tbl = loadTable('users', { users: [] }, fresh);
  if (!Array.isArray(tbl.users)) tbl.users = [];
  return tbl;
}

function loadMatches(fresh) {
  var tbl = loadTable('matches', { matches: [] }, fresh);
  if (!Array.isArray(tbl.matches)) tbl.matches = [];
  return tbl;
}

// ============================================================================
// Ephemeral Cache/Properties Helpers (Rooms & Sessions)
// ============================================================================

function loadJson(key) {
  var cache = CacheService.getScriptCache();
  var raw = cache.get(key);
  if (!raw) {
    var props = PropertiesService.getScriptProperties();
    raw = props.getProperty(key);
    if (raw) {
      try { cache.put(key, raw, CACHE_TTL_SEC); } catch (e) {}
    }
  }
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function saveJson(key, obj) {
  var raw = JSON.stringify(obj);
  try { CacheService.getScriptCache().put(key, raw, CACHE_TTL_SEC); } catch (e) {}
  try { PropertiesService.getScriptProperties().setProperty(key, raw); } catch (e) {}
}

function deleteJson(key) {
  try { CacheService.getScriptCache().remove(key); } catch (e) {}
  try { PropertiesService.getScriptProperties().deleteProperty(key); } catch (e) {}
}

function trackActiveRoom(code, add) {
  var list = loadJson(ACTIVE_ROOMS_KEY) || [];
  var idx = list.indexOf(code);
  if (add && idx === -1) {
    list.push(code);
    saveJson(ACTIVE_ROOMS_KEY, list);
  } else if (!add && idx !== -1) {
    list.splice(idx, 1);
    saveJson(ACTIVE_ROOMS_KEY, list);
  }
}

// ============================================================================
// Authentication & Session Helpers
// ============================================================================

function hashPassword(salt, password) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password));
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = (bytes[i] < 0) ? bytes[i] + 256 : bytes[i];
    hex += (v < 16 ? '0' : '') + v.toString(16);
  }
  return hex;
}

function sanitizeUserForClient(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    role: u.role,
    banned: Boolean(u.banned),
    rating: u.rating || 1000,
    wins: u.wins || 0,
    losses: u.losses || 0,
    draws: u.draws || 0,
    gamesPlayed: u.gamesPlayed || 0,
    streak: u.streak || 0,
    bestStreak: u.bestStreak || 0,
    byPlayers: u.byPlayers || { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } },
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt
  };
}

function randomToken(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

// ----- 비밀번호를 계속 틀리면 잠시 막기 -----
function isFailLocked(key, limit, lockMs) {
  var rec = loadJson(FAIL_PREFIX + key);
  if (!rec) return false;
  if (Date.now() - rec.ts > lockMs) {
    deleteJson(FAIL_PREFIX + key);
    return false;
  }
  return rec.count >= limit;
}

function addFail(key, lockMs) {
  var rec = loadJson(FAIL_PREFIX + key);
  var now = Date.now();
  if (!rec || now - rec.ts > lockMs) rec = { count: 0, ts: now };
  rec.count += 1;
  rec.ts = now;
  saveJson(FAIL_PREFIX + key, rec);
}

function createSessionToken(userId) {
  var token = randomToken('tk_');
  saveJson(SESS_PREFIX + token, { userId: userId, createdAt: Date.now() });
  return token;
}

function resolveSessionUser(token) {
  if (!token) return null;
  var sess = loadJson(SESS_PREFIX + String(token));
  if (!sess || !sess.userId) return null;
  if (Date.now() - (sess.createdAt || 0) > USER_SESSION_MS) {
    deleteJson(SESS_PREFIX + String(token));
    return null;
  }
  var usersTbl = loadUsers();
  for (var i = 0; i < usersTbl.users.length; i++) {
    if (usersTbl.users[i].id === sess.userId) {
      return usersTbl.users[i];
    }
  }
  return null;
}

/** 스크립트 속성에 저장한 관리자 비밀번호. 없거나 6자보다 짧으면 null(관리자 기능 잠김). */
function getAdminPassword() {
  var p = PropertiesService.getScriptProperties().getProperty(ADMIN_PASS_PROP);
  return (p && String(p).length >= ADMIN_PASS_MIN_LEN) ? String(p) : null;
}

/** 비밀번호가 바뀌면 값이 달라져서, 예전 비밀번호로 들어온 관리자가 모두 쫓겨난다. */
function adminPassTag(token, password) {
  return hashPassword(token, password);
}

function createAdminSession(password) {
  var adminToken = randomToken('adm_');
  saveJson(ADM_SESS_PREFIX + adminToken, { createdAt: Date.now(), passTag: adminPassTag(adminToken, password) });
  return adminToken;
}

function handleAdminAuth(body) {
  var pw = String(body.password || '');
  var current = getAdminPassword();
  if (!current) {
    return {
      ok: false,
      error: 'ADMIN_NOT_CONFIGURED',
      message: '관리자 비밀번호가 아직 없습니다. Apps Script의 프로젝트 설정 → 스크립트 속성에 ADMIN_PASSWORD를 6자 이상으로 추가해 주세요.'
    };
  }
  var lockMs = 10 * 60 * 1000;
  if (isFailLocked('admin', 5, lockMs)) {
    return { ok: false, error: 'TOO_MANY_ATTEMPTS', message: '비밀번호를 여러 번 틀려 잠시 막혔습니다. 10분 뒤에 다시 시도해 주세요.' };
  }
  if (String(body.username || '').trim().toLowerCase() !== ADMIN_USERNAME || pw !== current) {
    addFail('admin', lockMs);
    return { ok: false, error: 'INVALID_ADMIN_PASSWORD', message: '관리자 아이디 또는 비밀번호가 올바르지 않습니다.' };
  }
  deleteJson(FAIL_PREFIX + 'admin');
  return { ok: true, adminToken: createAdminSession(pw), serverTime: Date.now() };
}

function handleAdminLogout(body) {
  if (body.adminToken) {
    deleteJson(ADM_SESS_PREFIX + String(body.adminToken));
  }
  return { ok: true, serverTime: Date.now() };
}

function requireAdmin(body) {
  var admToken = String(body.adminToken || '');
  if (!admToken) {
    return { ok: false, error: 'ADMIN_AUTH_REQUIRED', message: '관리자 비밀번호 인증이 필요합니다.' };
  }
  var sess = loadJson(ADM_SESS_PREFIX + admToken);
  var current = getAdminPassword();
  if (!sess || !current ||
      Date.now() - (sess.createdAt || 0) > ADMIN_SESSION_MS ||
      sess.passTag !== adminPassTag(admToken, current)) {
    if (sess) deleteJson(ADM_SESS_PREFIX + admToken);
    return { ok: false, error: 'ADMIN_AUTH_REQUIRED', message: '관리자 인증이 만료되었습니다. 비밀번호를 다시 입력하세요.' };
  }
  var curUser = resolveSessionUser(body.token);
  return { ok: true, user: curUser || null };
}

function handleAuthRegister(body) {
  var sys = loadSystem();
  if (!sys.allowSignup) {
    return { ok: false, error: 'SIGNUP_DISABLED', message: '현재 회원가입이 중단되었습니다.' };
  }
  var usernameRaw = String(body.username || '').trim();
  var username = usernameRaw.toLowerCase();
  var password = String(body.password || '');
  var nickname = sanitizeNickname(body.nickname || usernameRaw, '플레이어');

  if (username === ADMIN_USERNAME) {
    return { ok: false, error: 'USERNAME_TAKEN', message: '사용할 수 없는 아이디입니다.' };
  }
  if (!/^[a-z0-9_]{3,16}$/.test(username)) {
    return { ok: false, error: 'INVALID_USERNAME', message: '아이디는 영문 소문자·숫자·밑줄 3~16자여야 합니다.' };
  }
  if (password.length < 4) {
    return { ok: false, error: 'INVALID_PASSWORD', message: '비밀번호는 4자 이상이어야 합니다.' };
  }

  var tbl = loadUsers(true);
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].username === username) {
      return { ok: false, error: 'USERNAME_TAKEN', message: '이미 사용 중인 아이디입니다.' };
    }
  }

  var now = Date.now();
  var salt = randomToken('');
  var user = {
    id: randomToken('u_').slice(0, 26),
    username: username,
    nickname: nickname,
    salt: salt,
    passwordHash: hashPassword(salt, password),
    role: 'user',
    banned: false,
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0,
    gamesPlayed: 0,
    streak: 0,
    bestStreak: 0,
    byPlayers: {
      '2': { wins: 0, games: 0 },
      '3': { wins: 0, games: 0 },
      '4': { wins: 0, games: 0 }
    },
    createdAt: now,
    lastLoginAt: now
  };
  tbl.users.push(user);
  saveTable('users', tbl);

  var token = createSessionToken(user.id);
  return {
    ok: true,
    token: token,
    user: sanitizeUserForClient(user),
    system: sys,
    serverTime: now
  };
}

function handleAuthLogin(body) {
  var username = String(body.username || '').trim().toLowerCase();
  var password = String(body.password || '');
  var failKey = 'login_' + username.slice(0, 16);
  var lockMs = 5 * 60 * 1000;
  if (isFailLocked(failKey, 10, lockMs)) {
    return { ok: false, error: 'TOO_MANY_ATTEMPTS', message: '비밀번호를 여러 번 틀려 잠시 막혔습니다. 5분 뒤에 다시 시도해 주세요.' };
  }
  var tbl = loadUsers(true);
  var user = null;
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].username === username) {
      user = tbl.users[i];
      break;
    }
  }
  if (!user || hashPassword(user.salt, password) !== user.passwordHash) {
    if (user) addFail(failKey, lockMs);
    return { ok: false, error: 'INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  }
  if (user.banned) {
    return { ok: false, error: 'USER_BANNED', message: '관리자에 의해 이용이 정지된 계정입니다.' };
  }
  deleteJson(FAIL_PREFIX + failKey);
  user.lastLoginAt = Date.now();
  saveTable('users', tbl);

  var token = createSessionToken(user.id);
  return {
    ok: true,
    token: token,
    user: sanitizeUserForClient(user),
    system: loadSystem(),
    serverTime: Date.now()
  };
}

function handleAuthMe(body) {
  var sys = loadSystem();
  var user = resolveSessionUser(body.token);
  if (!user) {
    return { ok: false, error: 'UNAUTHORIZED', message: '세션이 만료되었습니다.', system: sys };
  }
  if (user.banned) {
    return { ok: false, error: 'USER_BANNED', message: '이용이 정지된 계정입니다.', system: sys };
  }
  return {
    ok: true,
    user: sanitizeUserForClient(user),
    system: sys,
    serverTime: Date.now()
  };
}

function handleAuthLogout(body) {
  if (body.token) {
    deleteJson(SESS_PREFIX + String(body.token));
  }
  return { ok: true, serverTime: Date.now() };
}

// ============================================================================
// Ranking & Match History
// ============================================================================

/** 같은 회원들끼리 최근 24시간 동안 랭킹에 반영된 경기 수 */
function countRatedToday(matches, pairKey, now) {
  var n = 0;
  for (var i = 0; i < matches.length; i++) {
    if (now - matches[i].ts > 24 * 60 * 60 * 1000) break; // 최신순으로 저장됨
    if (matches[i].pairKey === pairKey) n++;
  }
  return n;
}

/**
 * 랭킹은 서로 다른 로그인 회원이 2명 이상 참여한 경기만 반영한다.
 * (비회원 상대나 같은 계정 두 개로 점수를 쌓는 것을 막음. 경기 기록 자체는 남긴다.)
 */
function recordMatchStats(room, winners, reason) {
  var players = room.players || {};
  var slots = Object.keys(players);
  var userIds = [];
  for (var i = 0; i < slots.length; i++) {
    var uid = players[slots[i]] ? players[slots[i]].userId : null;
    if (uid) userIds.push(uid);
  }
  if (userIds.length === 0 || slots.length < 2) return;

  userIds.sort();
  var hasDuplicate = false;
  for (var d = 1; d < userIds.length; d++) {
    if (userIds[d] === userIds[d - 1]) hasDuplicate = true;
  }
  var now = Date.now();
  var pairKey = userIds.join('|');
  var mTbl = loadMatches(true);
  var rated = userIds.length >= 2 && !hasDuplicate &&
    countRatedToday(mTbl.matches, pairKey, now) < RATED_PAIR_DAILY_LIMIT;

  var tbl = rated ? loadUsers(true) : { users: [] };
  var userMap = {};
  for (var j = 0; j < tbl.users.length; j++) {
    userMap[tbl.users[j].id] = tbl.users[j];
  }

  var pKey = String(room.maxPlayers || 2);
  var participants = [];

  for (var k = 0; k < slots.length; k++) {
    var s = slots[k];
    var p = players[s];
    if (!p) continue;
    var isWin = winners.indexOf(s) !== -1;
    var isDraw = winners.length === 0;
    participants.push({
      slot: s,
      userId: p.userId || null,
      nickname: p.nickname,
      win: isWin
    });

    var u = (rated && p.userId) ? userMap[p.userId] : null;
    if (u && !u.banned) {
      u.gamesPlayed = (u.gamesPlayed || 0) + 1;
      u.byPlayers = u.byPlayers || { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } };
      u.byPlayers[pKey] = u.byPlayers[pKey] || { wins: 0, games: 0 };
      u.byPlayers[pKey].games += 1;

      if (isDraw) {
        u.draws = (u.draws || 0) + 1;
      } else if (isWin) {
        u.wins = (u.wins || 0) + 1;
        u.byPlayers[pKey].wins += 1;
        u.rating = (u.rating || 1000) + 25;
        u.streak = (u.streak || 0) + 1;
        if (u.streak > (u.bestStreak || 0)) u.bestStreak = u.streak;
      } else {
        u.losses = (u.losses || 0) + 1;
        u.rating = Math.max(100, (u.rating || 1000) - 15);
        u.streak = 0;
      }
    }
  }
  if (rated) saveTable('users', tbl);

  mTbl.matches.unshift({
    id: 'm_' + now.toString(36),
    ts: now,
    code: room.code,
    maxPlayers: room.maxPlayers,
    gameId: room.settings ? room.settings.gameId : 'omok',
    winnerSlot: winners[0] || null,
    winnerName: winners.map(function (w) { return players[w] ? players[w].nickname : w; }).join(', ') || null,
    reason: String(reason || '').slice(0, 80),
    rated: rated,
    pairKey: rated ? pairKey : null,
    participants: participants
  });
  if (mTbl.matches.length > 500) {
    mTbl.matches = mTbl.matches.slice(0, 500);
  }
  saveTable('matches', mTbl);
}

function handleGetRankings(body) {
  var filter = String(body.filter || 'all'); // 'all' | '2' | '3' | '4'
  var sortBy = String(body.sortBy || 'rating'); // 'rating' | 'wins' | 'streak'
  var limit = Math.min(100, Math.max(5, Number(body.limit || 50)));
  var me = resolveSessionUser(body.token);

  var tbl = loadUsers();
  var activeUsers = [];
  for (var i = 0; i < tbl.users.length; i++) {
    var u = tbl.users[i];
    if (!u.banned) activeUsers.push(sanitizeUserForClient(u));
  }

  activeUsers.sort(function (a, b) {
    if (filter === '2' || filter === '3' || filter === '4') {
      var aw = (a.byPlayers && a.byPlayers[filter]) ? a.byPlayers[filter].wins : 0;
      var bw = (b.byPlayers && b.byPlayers[filter]) ? b.byPlayers[filter].wins : 0;
      if (bw !== aw) return bw - aw;
    }
    if (sortBy === 'wins') {
      if (b.wins !== a.wins) return b.wins - a.wins;
    } else if (sortBy === 'streak') {
      if (b.bestStreak !== a.bestStreak) return b.bestStreak - a.bestStreak;
    }
    if (b.rating !== a.rating) return b.rating - a.rating;
    return b.wins - a.wins;
  });

  var myRank = null;
  var myEntry = null;
  for (var r = 0; r < activeUsers.length; r++) {
    var entry = activeUsers[r];
    entry.rank = r + 1;
    if (filter === '2' || filter === '3' || filter === '4') {
      var stat = (entry.byPlayers && entry.byPlayers[filter]) ? entry.byPlayers[filter] : { wins: 0, games: 0 };
      entry.filterWins = stat.wins || 0;
      entry.filterGames = stat.games || 0;
    } else {
      entry.filterWins = entry.wins || 0;
      entry.filterGames = entry.gamesPlayed || 0;
    }
    entry.filterWinRate = entry.filterGames > 0 ? Math.round((entry.filterWins / entry.filterGames) * 100) : 0;
    if (me && entry.id === me.id) {
      myRank = r + 1;
      myEntry = entry;
    }
  }

  // 누구나 볼 수 있는 응답이므로 회원 번호와 로그인 아이디는 빼고 보낸다.
  for (var h = 0; h < activeUsers.length; h++) {
    delete activeUsers[h].id;
    delete activeUsers[h].username;
    delete activeUsers[h].lastLoginAt;
  }

  var mTbl = loadMatches();
  var recentMatches = mTbl.matches.filter(function (m) {
    return (filter === 'all') || String(m.maxPlayers) === filter;
  }).slice(0, 20).map(function (m) {
    return {
      id: m.id,
      ts: m.ts,
      code: m.code,
      maxPlayers: m.maxPlayers,
      gameId: m.gameId,
      winnerName: m.winnerName,
      reason: m.reason
    };
  });

  return {
    ok: true,
    rankings: activeUsers.slice(0, limit),
    totalRanked: activeUsers.length,
    myRank: myRank,
    myEntry: myEntry,
    recentMatches: recentMatches,
    serverTime: Date.now()
  };
}

// ============================================================================
// Admin Endpoints
// ============================================================================

function handleAdminOverview(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;

  var tbl = loadUsers();
  var mTbl = loadMatches();
  var sys = loadSystem();
  var bannedCount = 0;
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].banned) bannedCount++;
  }

  var codes = loadJson(ACTIVE_ROOMS_KEY) || [];
  var activeRooms = [];
  var keptCodes = [];
  for (var j = 0; j < codes.length; j++) {
    var rm = getRoom(codes[j]);
    if (rm) {
      keptCodes.push(codes[j]);
      activeRooms.push({
        code: rm.code,
        maxPlayers: rm.maxPlayers,
        playerCount: Object.keys(rm.players || {}).length,
        phase: rm.phase,
        gameId: rm.settings ? rm.settings.gameId : '',
        createdAt: rm.createdAt
      });
    }
  }
  if (keptCodes.length !== codes.length) {
    saveJson(ACTIVE_ROOMS_KEY, keptCodes);
  }

  return {
    ok: true,
    stats: {
      totalUsers: tbl.users.length,
      bannedUsers: bannedCount,
      activeRoomsCount: activeRooms.length,
      totalMatches: mTbl.matches.length
    },
    dbFolderName: DB_FOLDER_NAME,
    system: sys,
    activeRooms: activeRooms,
    serverTime: Date.now()
  };
}

function handleAdminListUsers(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;

  var query = String(body.query || '').trim().toLowerCase();
  var tbl = loadUsers();
  var list = [];
  for (var i = 0; i < tbl.users.length; i++) {
    var u = tbl.users[i];
    if (!query || u.username.indexOf(query) !== -1 || u.nickname.toLowerCase().indexOf(query) !== -1) {
      list.push(sanitizeUserForClient(u));
    }
  }
  return { ok: true, users: list, serverTime: Date.now() };
}

function handleAdminUpdateUser(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;

  var userId = String(body.userId || '');
  var patch = body.patch || {};
  var tbl = loadUsers(true);
  var target = null;
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].id === userId) { target = tbl.users[i]; break; }
  }
  if (!target) return { ok: false, error: 'USER_NOT_FOUND', message: '회원을 찾을 수 없습니다.' };

  if (patch.role === 'admin' || patch.role === 'user') target.role = patch.role;
  if (typeof patch.banned === 'boolean') target.banned = patch.banned;
  if (typeof patch.rating === 'number') target.rating = Math.max(0, Math.round(patch.rating));
  if (typeof patch.wins === 'number') target.wins = Math.max(0, Math.round(patch.wins));
  if (typeof patch.losses === 'number') target.losses = Math.max(0, Math.round(patch.losses));
  if (patch.nickname) target.nickname = sanitizeNickname(patch.nickname, target.nickname);
  if (patch.resetStats) {
    target.rating = 1000;
    target.wins = 0;
    target.losses = 0;
    target.draws = 0;
    target.gamesPlayed = 0;
    target.streak = 0;
    target.bestStreak = 0;
    target.byPlayers = { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } };
  }

  saveTable('users', tbl);
  return { ok: true, user: sanitizeUserForClient(target), serverTime: Date.now() };
}

function handleAdminDeleteUser(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var userId = String(body.userId || '');
  if (auth.user && userId === auth.user.id) {
    return { ok: false, error: 'CANNOT_DELETE_SELF', message: '현재 로그인된 계정은 삭제할 수 없습니다.' };
  }
  var tbl = loadUsers(true);
  var next = [];
  var removed = false;
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].id === userId) removed = true;
    else next.push(tbl.users[i]);
  }
  if (!removed) return { ok: false, error: 'USER_NOT_FOUND', message: '회원을 찾을 수 없습니다.' };
  tbl.users = next;
  saveTable('users', tbl);
  return { ok: true, serverTime: Date.now() };
}

function handleAdminCloseRoom(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var code = normalizeCode(body.code);
  deleteJson(ROOM_PREFIX + code);
  trackActiveRoom(code, false);
  return { ok: true, code: code, serverTime: Date.now() };
}

function handleAdminUpdateSystem(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var sys = loadSystem(true);
  var patch = body.patch || {};

  if (typeof patch.announcement === 'string') sys.announcement = patch.announcement.slice(0, 200);
  if (typeof patch.allowSignup === 'boolean') sys.allowSignup = patch.allowSignup;
  if (typeof patch.allowGuestPlay === 'boolean') sys.allowGuestPlay = patch.allowGuestPlay;
  if (typeof patch.maintenanceMode === 'boolean') sys.maintenanceMode = patch.maintenanceMode;
  if (Array.isArray(patch.disabledGames)) sys.disabledGames = patch.disabledGames;
  if (Array.isArray(patch.featuredGames)) sys.featuredGames = patch.featuredGames;

  if (patch.toggleDisabledGame) {
    var gid = String(patch.toggleDisabledGame);
    var di = sys.disabledGames.indexOf(gid);
    if (di >= 0) sys.disabledGames.splice(di, 1);
    else sys.disabledGames.push(gid);
  }
  if (patch.toggleFeaturedGame) {
    var fid = String(patch.toggleFeaturedGame);
    var fi = sys.featuredGames.indexOf(fid);
    if (fi >= 0) sys.featuredGames.splice(fi, 1);
    else sys.featuredGames.push(fid);
  }

  saveTable('system', sys);
  return { ok: true, system: sys, serverTime: Date.now() };
}

function handleAdminResetRankings(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var tbl = loadUsers(true);
  for (var i = 0; i < tbl.users.length; i++) {
    var u = tbl.users[i];
    u.rating = 1000;
    u.wins = 0;
    u.losses = 0;
    u.draws = 0;
    u.gamesPlayed = 0;
    u.streak = 0;
    u.bestStreak = 0;
    u.byPlayers = { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } };
  }
  saveTable('users', tbl);
  saveTable('matches', { matches: [] });
  return { ok: true, serverTime: Date.now() };
}

function handleAdminCreateUser(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var username = String(body.username || '').trim().toLowerCase();
  var password = String(body.password || '');
  var nickname = sanitizeNickname(body.nickname || username, '회원');
  var rating = Math.max(100, Number(body.rating || 1000));
  if (username === ADMIN_USERNAME) {
    return { ok: false, error: 'USERNAME_TAKEN', message: '사용할 수 없는 아이디입니다.' };
  }
  if (!/^[a-z0-9_]{3,16}$/.test(username)) {
    return { ok: false, error: 'INVALID_USERNAME', message: '아이디는 영문 소문자·숫자·밑줄 3~16자여야 합니다.' };
  }
  if (password.length < 4) {
    return { ok: false, error: 'INVALID_PASSWORD', message: '비밀번호는 4자 이상이어야 합니다.' };
  }
  var tbl = loadUsers(true);
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].username === username) {
      return { ok: false, error: 'USERNAME_TAKEN', message: '이미 사용 중인 아이디입니다.' };
    }
  }
  var now = Date.now();
  var salt = randomToken('');
  var user = {
    id: randomToken('u_').slice(0, 26),
    username: username,
    nickname: nickname,
    salt: salt,
    passwordHash: hashPassword(salt, password),
    role: 'user',
    banned: false,
    rating: rating,
    wins: 0,
    losses: 0,
    draws: 0,
    gamesPlayed: 0,
    streak: 0,
    bestStreak: 0,
    byPlayers: { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } },
    createdAt: now,
    lastLoginAt: now
  };
  tbl.users.push(user);
  saveTable('users', tbl);
  return { ok: true, user: sanitizeUserForClient(user), serverTime: now };
}

function handleAdminCloseAllRooms(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var codes = loadJson(ACTIVE_ROOMS_KEY) || [];
  for (var i = 0; i < codes.length; i++) {
    deleteJson(ROOM_PREFIX + codes[i]);
  }
  saveJson(ACTIVE_ROOMS_KEY, []);
  return { ok: true, closedCount: codes.length, serverTime: Date.now() };
}

function handleAdminChangePassword(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  var nextPw = String(body.newPassword || '').trim();
  if (nextPw.length < ADMIN_PASS_MIN_LEN) {
    return { ok: false, error: 'INVALID_PASSWORD', message: '새 비밀번호는 6자 이상이어야 합니다.' };
  }
  PropertiesService.getScriptProperties().setProperty(ADMIN_PASS_PROP, nextPw);
  deleteJson(ADM_SESS_PREFIX + String(body.adminToken));
  // 다른 곳에 로그인된 관리자는 모두 로그아웃되고, 지금 바꾼 사람만 새 토큰을 받는다.
  return { ok: true, adminToken: createAdminSession(nextPw), serverTime: Date.now() };
}

function handleAdminExportDb(body) {
  var auth = requireAdmin(body);
  if (!auth.ok) return auth;
  return {
    ok: true,
    exportedAt: Date.now(),
    users: loadUsers().users.map(sanitizeUserForClient),
    matches: loadMatches().matches,
    system: loadSystem(),
    serverTime: Date.now()
  };
}

/**
 * AI 연습 경기는 전부 사용자 기기 안에서 진행되어 서버가 진짜인지 확인할 수 없다.
 * 그래서 온라인 랭킹과 경기 기록에는 남기지 않는다(요청만 보내 점수를 올리는 조작을 막음).
 */
function handleRecordAiMatch() {
  return { ok: true, user: null, ranked: false, serverTime: Date.now() };
}

// ============================================================================
// Room Management & Multiplayer Sync (Preserved + userId integration)
// ============================================================================

function getRoom(code) {
  var clean = normalizeCode(code);
  if (!clean) return null;
  return loadJson(ROOM_PREFIX + clean);
}

function saveRoom(room) {
  room.updatedAt = Date.now();
  room.version = (room.version || 0) + 1;
  trimRoom(room);
  saveJson(ROOM_PREFIX + room.code, room);
}

/** 방 자료가 너무 커지면 저장이 조용히 실패해 게임이 멈추므로, 오래된 기록부터 덜어 낸다. */
function trimRoom(room) {
  while (JSON.stringify(room).length > ROOM_MAX_CHARS) {
    if (room.rtcSignals && room.rtcSignals.length > 0) {
      room.rtcSignals = room.rtcSignals.slice(Math.ceil(room.rtcSignals.length / 2));
    } else if (room.rt && Object.keys(room.rt).length > 0) {
      room.rt = {};
    } else if (room.events && room.events.length > 0) {
      room.events = room.events.slice(Math.ceil(room.events.length / 2));
    } else {
      return;
    }
  }
}

function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

function generateRoomCode() {
  for (var attempt = 0; attempt < 25; attempt++) {
    var code = '';
    for (var i = 0; i < 5; i++) {
      code += CODE_ALPHABET.charAt(Math.floor(Math.random() * CODE_ALPHABET.length));
    }
    if (!getRoom(code)) return code;
  }
  return 'A' + String(Date.now()).slice(-4);
}

function sanitizeNickname(name, fallback) {
  var s = String(name || '').trim().slice(0, 16);
  return s || fallback;
}

/** clientId는 본인 확인용 열쇠이므로 다른 사람에게 절대 보내지 않는다. */
function sanitizePlayersForClient(players) {
  var out = {};
  var slots = Object.keys(players || {});
  for (var i = 0; i < slots.length; i++) {
    var p = players[slots[i]];
    out[slots[i]] = {
      slot: p.slot,
      nickname: p.nickname,
      ready: p.ready,
      joinedAt: p.joinedAt,
      lastSeen: p.lastSeen
    };
  }
  return out;
}

/** 요청을 보낸 사람이 실제로 앉아 있는 자리. 요청에 적힌 slot 값은 믿지 않는다. */
function findSlot(room, body) {
  var clientId = String((body && body.clientId) || '');
  if (!clientId) return null;
  var slots = Object.keys(room.players || {});
  for (var i = 0; i < slots.length; i++) {
    if (room.players[slots[i]].clientId === clientId) return slots[i];
  }
  return null;
}

function notInRoom() {
  return { ok: false, error: 'NOT_IN_ROOM', message: '이 방의 참가자가 아닙니다.' };
}

/** 점검 모드·비회원 금지·정지 계정을 서버에서 확인하고, 로그인한 회원을 함께 돌려준다. */
function checkPlayAllowed(body) {
  var sys = loadSystem();
  var user = resolveSessionUser(body.token);
  if (user && user.banned) {
    return { ok: false, error: 'USER_BANNED', message: '관리자에 의해 이용이 정지된 계정입니다.' };
  }
  if ((sys.maintenanceMode || !sys.allowGuestPlay) && body.adminToken && requireAdmin(body).ok) {
    return { ok: true, user: user };
  }
  if (sys.maintenanceMode) {
    return { ok: false, error: 'MAINTENANCE', message: '시스템 점검 중입니다. 잠시 후 이용해 주세요.' };
  }
  if (!sys.allowGuestPlay && !user) {
    return { ok: false, error: 'LOGIN_REQUIRED', message: '로그인한 회원만 이용할 수 있습니다.' };
  }
  return { ok: true, user: user };
}

function sanitizeRoomForClient(room) {
  return {
    code: room.code,
    maxPlayers: room.maxPlayers,
    phase: room.phase,
    version: room.version,
    seq: room.seq,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    settings: room.settings,
    players: sanitizePlayersForClient(room.players),
    seriesScores: room.seriesScores || {},
    streak: room.streak || { slot: null, count: 0 },
    rematchVotes: room.rematchVotes || {}
  };
}

function isInMatch(room) {
  return room.phase === 'playing' || room.phase === 'countdown';
}

function pruneGhosts(room, now) {
  var changed = false;
  var slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
  for (var i = 0; i < slots.length; i++) {
    var slot = slots[i];
    var p = room.players[slot];
    var limit = isInMatch(room) ? GAME_GHOST_TIMEOUT_MS : GHOST_TIMEOUT_MS;
    if (p && (now - p.lastSeen > limit)) {
      removePlayer(room, slot, now);
      changed = true;
    }
  }
  if (!room.players.host) {
    promoteHostIfNeeded(room);
    changed = true;
  }
  return changed;
}

/** 참가자를 방에서 뺀다. 경기 중이었다면 경기도 함께 끝낸다. */
function removePlayer(room, slot, now) {
  if (!room.players[slot]) return;
  var nickname = room.players[slot].nickname;
  if (isInMatch(room)) abortMatch(room, slot, now, true);
  delete room.players[slot];
  if (room.rematchVotes) delete room.rematchVotes[slot];
  // 나간 사람의 누적 승수와 연승은 다음에 그 자리에 앉는 사람에게 넘어가지 않는다.
  if (room.seriesScores) delete room.seriesScores[slot];
  if (room.streak && room.streak.slot === slot) room.streak = { slot: null, count: 0 };
  appendRoomEvent(room, slot, 'player_left', { slot: slot, nickname: nickname });
}

function addSeriesWins(room, winners) {
  for (var i = 0; i < winners.length; i++) {
    room.seriesScores[winners[i]] = (room.seriesScores[winners[i]] || 0) + 1;
  }
  if (winners.length === 1) {
    if (room.streak && room.streak.slot === winners[0]) room.streak.count += 1;
    else room.streak = { slot: winners[0], count: 1 };
  } else if (winners.length > 1) {
    room.streak = { slot: null, count: 0 };
  }
}

/**
 * 경기 중에 누가 나가거나 기권했을 때 경기를 끝낸다.
 * 2인 경기는 남은 사람이 이기고, 3·4인 경기는 승자 없이 끝난다.
 */
function abortMatch(room, leaverSlot, now, gone) {
  var winnerSlot = null;
  if (room.maxPlayers === 2) {
    var other = leaverSlot === 'host' ? 'guest' : 'host';
    if (room.players[other]) winnerSlot = other;
  }
  var startedAt = room.matchStartedAt || 0;
  room.matchStartedAt = 0;
  if (winnerSlot && startedAt) {
    addSeriesWins(room, [winnerSlot]);
    if (now - startedAt >= MIN_MATCH_MS) {
      try { recordMatchStats(room, [winnerSlot], '상대 기권'); } catch (e) {}
    }
  }
  room.phase = 'lobby';
  room.rematchVotes = {};
  var slots = Object.keys(room.players);
  for (var i = 0; i < slots.length; i++) {
    room.players[slots[i]].ready = slots[i] === 'host';
  }
  appendRoomEvent(room, leaverSlot, 'match_aborted', {
    leftSlot: leaverSlot,
    nickname: room.players[leaverSlot] ? room.players[leaverSlot].nickname : '',
    winnerSlot: winnerSlot,
    gone: Boolean(gone)
  });
}

function promoteHostIfNeeded(room) {
  if (room.players.host) return;
  var slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
  for (var i = 0; i < slots.length; i++) {
    var slot = slots[i];
    if (slot !== 'host' && room.players[slot]) {
      var promoted = room.players[slot];
      delete room.players[slot];
      promoted.slot = 'host';
      promoted.ready = true;
      room.players.host = promoted;
      if (room.seriesScores && room.seriesScores[slot] != null) {
        room.seriesScores.host = room.seriesScores[slot];
        delete room.seriesScores[slot];
      }
      if (room.streak && room.streak.slot === slot) {
        room.streak.slot = 'host';
      }
      appendRoomEvent(room, 'host', 'host_promoted', { previousSlot: slot });
      return;
    }
  }
}

function appendRoomEvent(room, fromSlot, type, payload) {
  room.seq = (room.seq || 0) + 1;
  var evt = {
    seq: room.seq,
    ts: Date.now(),
    fromSlot: fromSlot || 'system',
    type: type,
    payload: payload || {}
  };
  room.events.push(evt);
  if (room.events.length > 250) {
    room.events = room.events.slice(room.events.length - 250);
  }
  return evt;
}

function defaultGameForPlayers(maxPlayers) {
  if (maxPlayers === 2) return 'omok';
  if (maxPlayers === 3) return 'sumo-3p';
  return 'sumo-4p';
}

function createRoomRecord(maxPlayers, clientId, nickname, now, userId) {
  var code = generateRoomCode();
  var room = {
    code: code,
    maxPlayers: maxPlayers,
    phase: 'lobby',
    version: 1,
    seq: 0,
    signalSeq: 0,
    createdAt: now,
    updatedAt: now,
    settings: {
      gameId: defaultGameForPlayers(maxPlayers),
      matchFormat: 'single',
      medleyGames: [],
      medleyIndex: 0,
      omokTimeoutMode: 'random'
    },
    players: {
      host: {
        slot: 'host',
        clientId: clientId,
        userId: userId || null,
        nickname: sanitizeNickname(nickname, '호스트'),
        ready: true,
        joinedAt: now,
        lastSeen: now
      }
    },
    seriesScores: { host: 0 },
    streak: { slot: null, count: 0 },
    rematchVotes: {},
    events: [],
    rtcSignals: []
  };
  saveRoom(room);
  trackActiveRoom(code, true);
  return room;
}

function handleCreateRoom(body) {
  var maxPlayers = Number(body.maxPlayers);
  if (maxPlayers !== 2 && maxPlayers !== 3 && maxPlayers !== 4) {
    return { ok: false, error: 'INVALID_MAX_PLAYERS', message: '인원수는 2, 3, 4명 중 하나여야 합니다.' };
  }
  var allowed = checkPlayAllowed(body);
  if (!allowed.ok) return allowed;
  var clientId = String(body.clientId || randomToken('c_'));
  var now = Date.now();
  var room = createRoomRecord(maxPlayers, clientId, body.nickname, now, allowed.user ? allowed.user.id : null);
  return {
    ok: true,
    slot: 'host',
    clientId: clientId,
    room: sanitizeRoomForClient(room),
    serverTime: now
  };
}

function handleJoinRoom(body) {
  var code = normalizeCode(body.code);
  var room = getRoom(code);
  if (!room) {
    return { ok: false, error: 'ROOM_NOT_FOUND', message: '존재하지 않거나 만료된 방 코드입니다.' };
  }
  var allowed = checkPlayAllowed(body);
  if (!allowed.ok) return allowed;
  var userId = allowed.user ? allowed.user.id : null;
  var now = Date.now();
  var pruned = pruneGhosts(room, now);
  if (Object.keys(room.players).length === 0) {
    deleteJson(ROOM_PREFIX + code);
    trackActiveRoom(code, false);
    return { ok: false, error: 'ROOM_NOT_FOUND', message: '방이 종료되었습니다.' };
  }

  var clientId = String(body.clientId || randomToken('c_'));
  var slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];

  for (var i = 0; i < slots.length; i++) {
    var s = slots[i];
    if (room.players[s] && room.players[s].clientId === clientId) {
      room.players[s].lastSeen = now;
      if (userId) room.players[s].userId = userId;
      if (body.nickname) {
        room.players[s].nickname = sanitizeNickname(body.nickname, room.players[s].nickname);
      }
      saveRoom(room);
      return {
        ok: true,
        slot: s,
        clientId: clientId,
        reconnected: true,
        room: sanitizeRoomForClient(room),
        serverTime: now
      };
    }
  }

  if (room.phase === 'playing' || room.phase === 'countdown') {
    if (pruned) saveRoom(room);
    return { ok: false, error: 'GAME_IN_PROGRESS', message: '이미 게임이 진행 중인 방입니다.' };
  }

  var assignedSlot = null;
  for (var j = 0; j < slots.length; j++) {
    if (!room.players[slots[j]]) {
      assignedSlot = slots[j];
      break;
    }
  }

  if (!assignedSlot) {
    if (pruned) saveRoom(room);
    return {
      ok: false,
      error: 'ROOM_FULL',
      message: room.maxPlayers + '인 방 정원이 가득 찼습니다.'
    };
  }

  var defaultName = '플레이어 ' + (slots.indexOf(assignedSlot) + 1);
  room.players[assignedSlot] = {
    slot: assignedSlot,
    clientId: clientId,
    userId: userId,
    nickname: sanitizeNickname(body.nickname, defaultName),
    ready: false,
    joinedAt: now,
    lastSeen: now
  };
  if (room.seriesScores[assignedSlot] == null) {
    room.seriesScores[assignedSlot] = 0;
  }

  appendRoomEvent(room, assignedSlot, 'player_joined', {
    slot: assignedSlot,
    nickname: room.players[assignedSlot].nickname
  });
  saveRoom(room);

  return {
    ok: true,
    slot: assignedSlot,
    clientId: clientId,
    room: sanitizeRoomForClient(room),
    serverTime: now
  };
}

function handleProbeRoom(body) {
  var code = normalizeCode(body.code);
  var room = getRoom(code);
  if (!room) {
    return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  }
  return {
    ok: true,
    room: sanitizeRoomForClient(room),
    serverTime: Date.now()
  };
}

function handleSyncState(body) {
  var code = normalizeCode(body.code);
  var room = getRoom(code);
  if (!room) {
    return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  }
  return {
    ok: true,
    room: sanitizeRoomForClient(room),
    mySlot: findSlot(room, body),
    serverTime: Date.now()
  };
}

function handleUpdateSettings(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  if (findSlot(room, body) !== 'host') {
    return { ok: false, error: 'FORBIDDEN', message: '방장만 설정을 변경할 수 있습니다.' };
  }
  var patch = body.settings || {};
  if (patch.gameId) room.settings.gameId = String(patch.gameId);
  if (patch.matchFormat) room.settings.matchFormat = String(patch.matchFormat);
  if (Array.isArray(patch.medleyGames)) room.settings.medleyGames = patch.medleyGames.slice(0, 7);
  if (typeof patch.medleyIndex === 'number') room.settings.medleyIndex = patch.medleyIndex;
  if (patch.omokTimeoutMode) room.settings.omokTimeoutMode = String(patch.omokTimeoutMode);

  appendRoomEvent(room, 'host', 'settings_updated', { settings: room.settings });
  saveRoom(room);
  return { ok: true, room: sanitizeRoomForClient(room), serverTime: Date.now() };
}

function handleSetReady(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var slot = findSlot(room, body);
  if (!slot) return notInRoom();
  room.players[slot].ready = Boolean(body.ready);
  room.players[slot].lastSeen = Date.now();
  appendRoomEvent(room, slot, 'ready_changed', { slot: slot, ready: room.players[slot].ready });
  saveRoom(room);
  return { ok: true, room: sanitizeRoomForClient(room), serverTime: Date.now() };
}

function handleLeaveRoom(body) {
  var code = normalizeCode(body.code);
  var room = getRoom(code);
  if (!room) return { ok: true, serverTime: Date.now() };
  var slot = findSlot(room, body);
  if (!slot) return { ok: true, serverTime: Date.now() };
  deleteJson(QM_MATCH_PREFIX + String(body.clientId));
  removePlayer(room, slot, Date.now());
  if (Object.keys(room.players).length === 0) {
    deleteJson(ROOM_PREFIX + code);
    trackActiveRoom(code, false);
    return { ok: true, closed: true, serverTime: Date.now() };
  }
  if (!room.players.host) {
    promoteHostIfNeeded(room);
  }
  saveRoom(room);
  return { ok: true, room: sanitizeRoomForClient(room), serverTime: Date.now() };
}

function handleHeartbeat(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var now = Date.now();
  var slot = findSlot(room, body);
  if (!slot) return notInRoom();
  room.players[slot].lastSeen = now;
  pruneGhosts(room, now);
  if (Object.keys(room.players).length === 0) {
    deleteJson(ROOM_PREFIX + room.code);
    trackActiveRoom(room.code, false);
    return { ok: false, error: 'ROOM_CLOSED', message: '방이 종료되었습니다.' };
  }
  saveRoom(room);
  return { ok: true, room: sanitizeRoomForClient(room), mySlot: findSlot(room, body), serverTime: now };
}

function handlePushEvent(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var now = Date.now();
  var fromSlot = findSlot(room, body);
  if (!fromSlot) return notInRoom();
  var type = String(body.type || '');
  var payload = body.payload || {};

  if (CLIENT_EVENT_TYPES.indexOf(type) === -1) {
    return { ok: false, error: 'INVALID_EVENT', message: '허용되지 않는 요청입니다.' };
  }
  if (HOST_ONLY_EVENT_TYPES.indexOf(type) !== -1 && fromSlot !== 'host') {
    return { ok: false, error: 'FORBIDDEN', message: '방장만 할 수 있습니다.' };
  }
  var winners = [];
  if (type === 'round_result') {
    winners = Array.isArray(payload.winnerSlots) ? payload.winnerSlots.map(String)
      : payload.winnerSlot ? [String(payload.winnerSlot)] : [];
    winners = winners.filter(function (w, idx) { return winners.indexOf(w) === idx; });
  }
  if ((payload.phase && ROOM_PHASES.indexOf(String(payload.phase)) === -1) ||
      winners.some(function (w) { return !room.players[w]; })) {
    return { ok: false, error: 'INVALID_EVENT', message: '허용되지 않는 요청입니다.' };
  }

  room.players[fromSlot].lastSeen = now;

  // 실시간 위치 정보는 마지막 것만 있으면 되므로 사건 기록에 쌓지 않는다.
  if (type === 'rt_delta') {
    room.rt = room.rt || {};
    room.rtSeq = (room.rtSeq || 0) + 1;
    room.rt[fromSlot] = { n: room.rtSeq, payload: payload };
    saveRoom(room);
    return { ok: true, seq: room.seq, room: sanitizeRoomForClient(room), mySlot: fromSlot, serverTime: now };
  }

  // 경기 도중 기권하거나, 방장이 경기 중에 대기실로 돌아가면 기권으로 처리한다.
  var leavingMatch = type === 'match_leave' || (type === 'phase_change' && payload.phase === 'lobby' && isInMatch(room));
  if (leavingMatch) {
    if (isInMatch(room)) {
      abortMatch(room, fromSlot, now, false);
      saveRoom(room);
    }
    return { ok: true, seq: room.seq, room: sanitizeRoomForClient(room), mySlot: fromSlot, serverTime: now };
  }
  // 이미 끝난 경기에서 뒤늦게 도착한 '경기 중' 알림은 무시한다.
  if (type === 'phase_change' && payload.phase === 'playing' && !isInMatch(room)) {
    return { ok: true, seq: room.seq, room: sanitizeRoomForClient(room), mySlot: fromSlot, serverTime: now };
  }

  if (type === 'phase_change' && payload.phase) {
    room.phase = String(payload.phase);
    if (room.phase === 'lobby' || room.phase === 'countdown' || room.phase === 'playing') {
      room.rematchVotes = {};
    }
  }

  if (type === 'start_match') {
    var needSlots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    for (var n = 0; n < needSlots.length; n++) {
      var np = room.players[needSlots[n]];
      if (!np || (needSlots[n] !== 'host' && !np.ready)) {
        return { ok: false, error: 'NOT_READY', message: '모든 참가자가 준비해야 시작할 수 있습니다.' };
      }
    }
    room.matchStartedAt = now;
    room.phase = 'countdown';
    room.rematchVotes = {};
    room.rt = {};
  }

  if (type === 'round_result' && payload) {
    // 시작되지 않았거나 이미 끝난 경기의 결과는 반영하지 않는다.
    if (!room.matchStartedAt) {
      return { ok: true, seq: room.seq, room: sanitizeRoomForClient(room), mySlot: fromSlot, serverTime: now };
    }
    addSeriesWins(room, winners);
    room.phase = payload.phase ? String(payload.phase) : 'result';
    // 실제로 시작된 경기만, 한 경기에 한 번만 기록한다.
    var startedAt = room.matchStartedAt || 0;
    room.matchStartedAt = 0;
    if (startedAt && now - startedAt >= MIN_MATCH_MS) {
      try {
        recordMatchStats(room, winners, payload.reason || '');
      } catch (e) {}
    }
  }

  var evt;
  if (type === 'game_evt' && Array.isArray(payload.batch)) {
    var batch = payload.batch.slice(0, EVENT_BATCH_MAX);
    evt = { seq: room.seq };
    for (var b = 0; b < batch.length; b++) {
      evt = appendRoomEvent(room, fromSlot, type, batch[b]);
    }
  } else {
    evt = appendRoomEvent(room, fromSlot, type, payload);
  }

  if (type === 'rematch_vote') {
    room.rematchVotes = room.rematchVotes || {};
    room.rematchVotes[fromSlot] = true;
    var activeSlots = Object.keys(room.players);
    var allVoted = activeSlots.length === room.maxPlayers && activeSlots.every(function (s) {
      return Boolean(room.rematchVotes[s]);
    });
    if (allVoted) {
      room.rematchVotes = {};
      room.matchStartedAt = now;
      room.phase = 'countdown';
      appendRoomEvent(room, 'system', 'rematch_approved', {
        roundToken: String(now) + '_' + room.seq,
        seriesScores: room.seriesScores,
        streak: room.streak
      });
    }
  }

  saveRoom(room);
  return {
    ok: true,
    seq: evt.seq,
    room: sanitizeRoomForClient(room),
    mySlot: fromSlot,
    serverTime: now
  };
}

function handlePollEvents(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var lastSeq = Number(body.lastSeq || 0);
  var lastSignalId = Number(body.lastSignalId || 0);
  var mySlot = findSlot(room, body);
  if (!mySlot) return notInRoom();

  var events = [];
  for (var i = 0; i < room.events.length; i++) {
    if (room.events[i].seq > lastSeq) {
      events.push(room.events[i]);
    }
  }

  var signals = [];
  var allSignals = room.rtcSignals || [];
  for (var j = 0; j < allSignals.length; j++) {
    var sig = allSignals[j];
    if (sig.id > lastSignalId && (!sig.toSlot || sig.toSlot === mySlot)) {
      signals.push(sig);
    }
  }

  return {
    ok: true,
    events: events,
    rt: room.rt || {},
    rtcSignals: signals,
    room: sanitizeRoomForClient(room),
    mySlot: mySlot,
    serverTime: Date.now()
  };
}

function handleQuickMatch(body) {
  var now = Date.now();
  var clientId = String(body.clientId || '');
  if (!clientId) {
    return { ok: false, error: 'INVALID_CLIENT', message: '클라이언트 ID가 필요합니다.' };
  }
  var nickname = sanitizeNickname(body.nickname, '플레이어');
  var allowed = checkPlayAllowed(body);
  if (!allowed.ok) return allowed;
  var userId = allowed.user ? allowed.user.id : null;

  var existingMatch = loadJson(QM_MATCH_PREFIX + clientId);
  if (existingMatch) {
    // 같은 요청이 겹쳐 와도 이미 잡힌 방을 그대로 알려 준다. (다시 줄 세우면 다른 사람과 또 매칭됨)
    var existingRoom = getRoom(existingMatch.code);
    var seat = existingRoom ? findSlot(existingRoom, body) : null;
    if (seat) {
      return {
        ok: true,
        matched: true,
        slot: seat,
        room: sanitizeRoomForClient(existingRoom),
        serverTime: now
      };
    }
    deleteJson(QM_MATCH_PREFIX + clientId);
  }

  var queue = loadJson(QM_KEY) || [];
  var cleanQueue = [];
  for (var i = 0; i < queue.length; i++) {
    if (now - queue[i].ts <= QM_STALE_MS && queue[i].clientId !== clientId) {
      cleanQueue.push(queue[i]);
    }
  }

  if (cleanQueue.length > 0) {
    var partner = cleanQueue.shift();
    saveJson(QM_KEY, cleanQueue);

    var room = createRoomRecord(2, partner.clientId, partner.nickname, now, partner.userId || null);
    room.players.guest = {
      slot: 'guest',
      clientId: clientId,
      userId: userId,
      nickname: nickname,
      ready: false,
      joinedAt: now,
      lastSeen: now
    };
    room.seriesScores.guest = 0;
    appendRoomEvent(room, 'guest', 'player_joined', {
      slot: 'guest',
      nickname: nickname
    });
    saveRoom(room);

    saveJson(QM_MATCH_PREFIX + partner.clientId, { code: room.code, ts: now });
    saveJson(QM_MATCH_PREFIX + clientId, { code: room.code, ts: now });

    return {
      ok: true,
      matched: true,
      slot: 'guest',
      room: sanitizeRoomForClient(room),
      serverTime: now
    };
  }

  cleanQueue.push({ clientId: clientId, userId: userId, nickname: nickname, ts: now });
  saveJson(QM_KEY, cleanQueue);
  return {
    ok: true,
    matched: false,
    waiting: true,
    serverTime: now
  };
}

/** 빠른 매칭 취소: 대기열에서 빼고, 그 사이 잡힌 방이 있으면 그 방에서도 나간다. */
function handleQuickCancel(body) {
  var clientId = String(body.clientId || '');
  if (!clientId) return { ok: false, error: 'INVALID_CLIENT', message: '클라이언트 ID가 필요합니다.' };
  var queue = loadJson(QM_KEY) || [];
  saveJson(QM_KEY, queue.filter(function (q) { return q.clientId !== clientId; }));
  var match = loadJson(QM_MATCH_PREFIX + clientId);
  if (match) {
    deleteJson(QM_MATCH_PREFIX + clientId);
    handleLeaveRoom({ code: match.code, clientId: clientId });
  }
  return { ok: true, serverTime: Date.now() };
}

function handleRtcSignal(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var fromSlot = findSlot(room, body);
  if (!fromSlot) return notInRoom();
  room.signalSeq = (room.signalSeq || 0) + 1;
  var sig = {
    id: room.signalSeq,
    ts: Date.now(),
    fromSlot: fromSlot,
    toSlot: String(body.toSlot || ''),
    signal: body.signal || {}
  };
  room.rtcSignals = room.rtcSignals || [];
  room.rtcSignals.push(sig);
  if (room.rtcSignals.length > 120) {
    room.rtcSignals = room.rtcSignals.slice(room.rtcSignals.length - 120);
  }
  saveRoom(room);
  return { ok: true, id: sig.id, serverTime: Date.now() };
}
