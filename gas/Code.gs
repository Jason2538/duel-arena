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
 */

var ROOM_PREFIX = 'DUEL_ROOM_';
var ACTIVE_ROOMS_KEY = 'DUEL_ACTIVE_ROOMS';
var QM_KEY = 'DUEL_QM_QUEUE';
var QM_MATCH_PREFIX = 'DUEL_QM_MATCH_';
var SESS_PREFIX = 'DUEL_SESS_';
var ADM_SESS_PREFIX = 'DUEL_ADM_';
var DEFAULT_ADMIN_PASS = '113050';
var DB_FOLDER_NAME = 'DUEL_ARENA_DB';
var DB_FOLDER_PROP = 'DUEL_DB_FOLDER_ID';
var DB_CACHE_PREFIX = 'DUEL_DB_TBL_';
var CACHE_TTL_SEC = 21600; // 6 hours
var DB_CACHE_TTL_SEC = 300; // 5 minutes
var GHOST_TIMEOUT_MS = 25000;
var QM_STALE_MS = 30000;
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
    body = JSON.parse(raw);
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
    try {
      var existing = DriveApp.getFolderById(folderId);
      if (existing && (!existing.isTrashed || !existing.isTrashed())) {
        return existing;
      }
    } catch (e) {}
  }
  var iter = DriveApp.getFoldersByName(DB_FOLDER_NAME);
  var folder = iter.hasNext() ? iter.next() : DriveApp.createFolder(DB_FOLDER_NAME);
  try { props.setProperty(DB_FOLDER_PROP, folder.getId()); } catch (e2) {}
  return folder;
}

function loadTable(name, fallbackObj) {
  var cacheKey = DB_CACHE_PREFIX + name;
  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (e) {}

  var fileName = name + '.json';
  try {
    var folder = getDbFolder();
    var files = folder.getFilesByName(fileName);
    if (files.hasNext()) {
      var raw = files.next().getBlob().getDataAsString();
      if (raw) {
        try { CacheService.getScriptCache().put(cacheKey, raw, DB_CACHE_TTL_SEC); } catch (e2) {}
        return JSON.parse(raw);
      }
    }
  } catch (e3) {}

  return JSON.parse(JSON.stringify(fallbackObj));
}

function saveTable(name, obj) {
  var raw = JSON.stringify(obj);
  var cacheKey = DB_CACHE_PREFIX + name;
  try { CacheService.getScriptCache().put(cacheKey, raw, DB_CACHE_TTL_SEC); } catch (e) {}
  var fileName = name + '.json';
  var folder = getDbFolder();
  var files = folder.getFilesByName(fileName);
  if (files.hasNext()) {
    files.next().setContent(raw);
  } else {
    folder.createFile(fileName, raw, 'application/json');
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

function loadSystem() {
  var sys = loadTable('system', getDefaultSystem());
  if (!Array.isArray(sys.disabledGames)) sys.disabledGames = [];
  if (!Array.isArray(sys.featuredGames)) sys.featuredGames = [];
  if (typeof sys.allowSignup !== 'boolean') sys.allowSignup = true;
  if (typeof sys.allowGuestPlay !== 'boolean') sys.allowGuestPlay = true;
  if (typeof sys.maintenanceMode !== 'boolean') sys.maintenanceMode = false;
  if (typeof sys.announcement !== 'string') sys.announcement = '';
  return sys;
}

function loadUsers() {
  var tbl = loadTable('users', { users: [] });
  if (!Array.isArray(tbl.users)) tbl.users = [];
  return tbl;
}

function loadMatches() {
  var tbl = loadTable('matches', { matches: [] });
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

function createSessionToken(userId) {
  var token = 'tk_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  saveJson(SESS_PREFIX + token, { userId: userId, createdAt: Date.now() });
  return token;
}

function resolveSessionUser(token) {
  if (!token) return null;
  var sess = loadJson(SESS_PREFIX + String(token));
  if (!sess || !sess.userId) return null;
  var usersTbl = loadUsers();
  for (var i = 0; i < usersTbl.users.length; i++) {
    if (usersTbl.users[i].id === sess.userId) {
      return usersTbl.users[i];
    }
  }
  return null;
}

function getAdminPassword() {
  try {
    var p = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
    if (p) return String(p);
  } catch (e) {}
  return DEFAULT_ADMIN_PASS;
}

function handleAdminAuth(body) {
  var pw = String(body.password || '');
  if (pw !== getAdminPassword()) {
    return { ok: false, error: 'INVALID_ADMIN_PASSWORD', message: '관리자 비밀번호가 올바르지 않습니다.' };
  }
  var adminToken = 'adm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  saveJson(ADM_SESS_PREFIX + adminToken, { createdAt: Date.now() });
  return { ok: true, adminToken: adminToken, serverTime: Date.now() };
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
  if (!sess) {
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

  if (!/^[a-z0-9_]{3,16}$/.test(username)) {
    return { ok: false, error: 'INVALID_USERNAME', message: '아이디는 영문 소문자·숫자·밑줄 3~16자여야 합니다.' };
  }
  if (password.length < 4) {
    return { ok: false, error: 'INVALID_PASSWORD', message: '비밀번호는 4자 이상이어야 합니다.' };
  }

  var tbl = loadUsers();
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].username === username) {
      return { ok: false, error: 'USERNAME_TAKEN', message: '이미 사용 중인 아이디입니다.' };
    }
  }

  var now = Date.now();
  var salt = Math.random().toString(36).slice(2) + now.toString(36);
  var user = {
    id: 'u_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 7),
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
  var tbl = loadUsers();
  var user = null;
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].username === username) {
      user = tbl.users[i];
      break;
    }
  }
  if (!user || hashPassword(user.salt, password) !== user.passwordHash) {
    return { ok: false, error: 'INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  }
  if (user.banned) {
    return { ok: false, error: 'USER_BANNED', message: '관리자에 의해 이용이 정지된 계정입니다.' };
  }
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

function recordMatchStats(room, winnerSlot, reason) {
  var players = room.players || {};
  var slots = Object.keys(players);
  var userIds = [];
  for (var i = 0; i < slots.length; i++) {
    if (players[slots[i]] && players[slots[i]].userId) {
      userIds.push(players[slots[i]].userId);
    }
  }
  if (userIds.length === 0) return;

  var tbl = loadUsers();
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
    var isWin = Boolean(winnerSlot && s === winnerSlot);
    var isDraw = !winnerSlot;
    participants.push({
      slot: s,
      userId: p.userId || null,
      nickname: p.nickname,
      win: isWin
    });

    if (p.userId && userMap[p.userId]) {
      var u = userMap[p.userId];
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
  saveTable('users', tbl);

  var mTbl = loadMatches();
  mTbl.matches.unshift({
    id: 'm_' + Date.now().toString(36),
    ts: Date.now(),
    code: room.code,
    maxPlayers: room.maxPlayers,
    gameId: room.settings ? room.settings.gameId : 'omok',
    winnerSlot: winnerSlot || null,
    winnerName: (winnerSlot && players[winnerSlot]) ? players[winnerSlot].nickname : null,
    reason: reason || '',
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

  var mTbl = loadMatches();
  var recentMatches = mTbl.matches.filter(function (m) {
    return (filter === 'all') || String(m.maxPlayers) === filter;
  }).slice(0, 20);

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
  var tbl = loadUsers();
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
  var tbl = loadUsers();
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
  var sys = loadSystem();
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
  var tbl = loadUsers();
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
  var password = String(body.password || '1234');
  var nickname = sanitizeNickname(body.nickname || username, '회원');
  var rating = Math.max(100, Number(body.rating || 1000));
  if (!/^[a-z0-9_]{3,16}$/.test(username)) {
    return { ok: false, error: 'INVALID_USERNAME', message: '아이디는 영문 소문자·숫자·밑줄 3~16자여야 합니다.' };
  }
  if (password.length < 4) {
    return { ok: false, error: 'INVALID_PASSWORD', message: '비밀번호는 4자 이상이어야 합니다.' };
  }
  var tbl = loadUsers();
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].username === username) {
      return { ok: false, error: 'USERNAME_TAKEN', message: '이미 사용 중인 아이디입니다.' };
    }
  }
  var now = Date.now();
  var salt = Math.random().toString(36).slice(2) + now.toString(36);
  var user = {
    id: 'u_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 7),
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
  if (nextPw.length < 4) {
    return { ok: false, error: 'INVALID_PASSWORD', message: '새 비밀번호는 4자 이상이어야 합니다.' };
  }
  try {
    PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD', nextPw);
  } catch (e) {}
  return { ok: true, serverTime: Date.now() };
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

function handleRecordAiMatch(body) {
  var user = resolveSessionUser(body.token);
  var now = Date.now();
  var maxPlayers = Number(body.maxPlayers || 2);
  var pKey = String(maxPlayers);
  var gameId = String(body.gameId || 'omok');
  var won = Boolean(body.won);
  var draw = Boolean(body.draw);
  var reason = String(body.reason || 'AI 학습 대전');

  var mTbl = loadMatches();
  mTbl.matches.unshift({
    id: 'm_' + now.toString(36),
    ts: now,
    code: 'AI-MODE',
    maxPlayers: maxPlayers,
    gameId: gameId,
    winnerSlot: won ? 'host' : (draw ? null : 'guest'),
    winnerName: won ? (user ? user.nickname : '플레이어') : (draw ? null : 'AI 코치'),
    reason: reason,
    participants: []
  });
  if (mTbl.matches.length > 500) mTbl.matches = mTbl.matches.slice(0, 500);
  saveTable('matches', mTbl);

  if (!user) {
    return { ok: true, user: null, serverTime: now };
  }

  var tbl = loadUsers();
  var target = null;
  for (var i = 0; i < tbl.users.length; i++) {
    if (tbl.users[i].id === user.id) { target = tbl.users[i]; break; }
  }
  if (target) {
    target.gamesPlayed = (target.gamesPlayed || 0) + 1;
    target.byPlayers = target.byPlayers || { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } };
    target.byPlayers[pKey] = target.byPlayers[pKey] || { wins: 0, games: 0 };
    target.byPlayers[pKey].games += 1;
    if (draw) {
      target.draws = (target.draws || 0) + 1;
    } else if (won) {
      target.wins = (target.wins || 0) + 1;
      target.byPlayers[pKey].wins += 1;
      target.rating = (target.rating || 1000) + 10;
      target.streak = (target.streak || 0) + 1;
      if (target.streak > (target.bestStreak || 0)) target.bestStreak = target.streak;
    } else {
      target.losses = (target.losses || 0) + 1;
      target.rating = Math.max(100, (target.rating || 1000) - 5);
      target.streak = 0;
    }
    saveTable('users', tbl);
  }
  return { ok: true, user: sanitizeUserForClient(target), serverTime: now };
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
  saveJson(ROOM_PREFIX + room.code, room);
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
    players: room.players,
    seriesScores: room.seriesScores || {},
    streak: room.streak || { slot: null, count: 0 },
    rematchVotes: room.rematchVotes || {}
  };
}

function pruneGhosts(room, now) {
  if (room.phase === 'playing' || room.phase === 'countdown') {
    return false;
  }
  var changed = false;
  var slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
  for (var i = 0; i < slots.length; i++) {
    var slot = slots[i];
    var p = room.players[slot];
    if (p && (now - p.lastSeen > GHOST_TIMEOUT_MS)) {
      delete room.players[slot];
      if (room.rematchVotes) delete room.rematchVotes[slot];
      changed = true;
    }
  }
  if (!room.players.host) {
    promoteHostIfNeeded(room);
    changed = true;
  }
  return changed;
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
      appendRoomEvent(room, 'host', 'host_promoted', { newHostClientId: promoted.clientId, previousSlot: slot });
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
  var clientId = String(body.clientId || ('c_' + Math.random().toString(36).slice(2)));
  var now = Date.now();
  var room = createRoomRecord(maxPlayers, clientId, body.nickname, now, body.userId || null);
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
  var now = Date.now();
  var pruned = pruneGhosts(room, now);
  if (Object.keys(room.players).length === 0) {
    deleteJson(ROOM_PREFIX + code);
    trackActiveRoom(code, false);
    return { ok: false, error: 'ROOM_NOT_FOUND', message: '방이 종료되었습니다.' };
  }

  var clientId = String(body.clientId || ('c_' + Math.random().toString(36).slice(2)));
  var slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];

  for (var i = 0; i < slots.length; i++) {
    var s = slots[i];
    if (room.players[s] && room.players[s].clientId === clientId) {
      room.players[s].lastSeen = now;
      if (body.userId) room.players[s].userId = body.userId;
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
    userId: body.userId || null,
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
    serverTime: Date.now()
  };
}

function handleUpdateSettings(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  if (body.slot !== 'host') {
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
  var slot = String(body.slot || '');
  if (!room.players[slot]) {
    return { ok: false, error: 'PLAYER_NOT_FOUND', message: '참여자 정보를 찾을 수 없습니다.' };
  }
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
  var slot = String(body.slot || '');
  if (room.players[slot]) {
    delete room.players[slot];
    if (room.rematchVotes) delete room.rematchVotes[slot];
    appendRoomEvent(room, slot, 'player_left', { slot: slot });
  }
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
  var slot = String(body.slot || '');
  if (room.players[slot]) {
    room.players[slot].lastSeen = now;
  }
  pruneGhosts(room, now);
  if (Object.keys(room.players).length === 0) {
    deleteJson(ROOM_PREFIX + room.code);
    trackActiveRoom(room.code, false);
    return { ok: false, error: 'ROOM_CLOSED', message: '방이 종료되었습니다.' };
  }
  saveRoom(room);
  return { ok: true, room: sanitizeRoomForClient(room), serverTime: now };
}

function handlePushEvent(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var now = Date.now();
  var fromSlot = String(body.slot || 'host');
  var type = String(body.type || '');
  var payload = body.payload || {};

  if (room.players[fromSlot]) {
    room.players[fromSlot].lastSeen = now;
  }

  if (type === 'phase_change' && payload.phase) {
    room.phase = String(payload.phase);
    if (room.phase === 'lobby' || room.phase === 'countdown' || room.phase === 'playing') {
      room.rematchVotes = {};
    }
  }

  if (type === 'start_match') {
    room.phase = 'countdown';
    room.rematchVotes = {};
  }

  if (type === 'round_result' && payload) {
    if (payload.winnerSlot) {
      room.seriesScores[payload.winnerSlot] = (room.seriesScores[payload.winnerSlot] || 0) + 1;
      if (room.streak && room.streak.slot === payload.winnerSlot) {
        room.streak.count += 1;
      } else {
        room.streak = { slot: payload.winnerSlot, count: 1 };
      }
    }
    room.phase = payload.phase ? String(payload.phase) : 'result';
    try {
      recordMatchStats(room, payload.winnerSlot || null, payload.reason || '');
    } catch (e) {}
  }

  var evt = appendRoomEvent(room, fromSlot, type, payload);

  if (type === 'rematch_vote') {
    room.rematchVotes = room.rematchVotes || {};
    room.rematchVotes[fromSlot] = true;
    var activeSlots = Object.keys(room.players);
    var allVoted = activeSlots.length > 0 && activeSlots.every(function (s) {
      return Boolean(room.rematchVotes[s]);
    });
    if (allVoted) {
      room.rematchVotes = {};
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
    serverTime: now
  };
}

function handlePollEvents(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  var lastSeq = Number(body.lastSeq || 0);
  var lastSignalId = Number(body.lastSignalId || 0);
  var mySlot = String(body.slot || '');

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
    rtcSignals: signals,
    room: sanitizeRoomForClient(room),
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
  var userId = body.userId || null;

  var existingMatch = loadJson(QM_MATCH_PREFIX + clientId);
  if (existingMatch) {
    deleteJson(QM_MATCH_PREFIX + clientId);
    var existingRoom = getRoom(existingMatch.code);
    if (existingRoom) {
      return {
        ok: true,
        matched: true,
        slot: existingMatch.slot,
        room: sanitizeRoomForClient(existingRoom),
        serverTime: now
      };
    }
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

    saveJson(QM_MATCH_PREFIX + partner.clientId, {
      code: room.code,
      slot: 'host',
      ts: now
    });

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

function handleRtcSignal(body) {
  var room = getRoom(body.code);
  if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
  room.signalSeq = (room.signalSeq || 0) + 1;
  var sig = {
    id: room.signalSeq,
    ts: Date.now(),
    fromSlot: String(body.slot || ''),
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
