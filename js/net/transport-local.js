/**
 * 동일 브라우저 멀티탭 즉시 테스트 트랜스포트 (BroadcastChannel + localStorage)
 * GAS_WEBAPP_URL이 비어 있을 때 자동으로 동작하며 gas/Code.gs와 100% 동일한 API 스키마(방·인증·랭킹·관리자)를 제공합니다.
 */

const PREFIX = 'DUEL_LOCAL_ROOM_';
const ACTIVE_ROOMS_KEY = 'DUEL_LOCAL_ACTIVE_ROOMS';
const QM_KEY = 'DUEL_LOCAL_QM_QUEUE';
const QM_MATCH_PREFIX = 'DUEL_LOCAL_QM_MATCH_';
const SESS_PREFIX = 'DUEL_LOCAL_SESS_';
const ADM_SESS_PREFIX = 'DUEL_LOCAL_ADM_';
const ADMIN_USERNAME = 'admin';
// 로컬 모드(서버 없음)의 관리자 화면은 이 브라우저에 저장된 자료만 다룬다.
const LOCAL_ADMIN_PASS = '113050';
const ADMIN_PASS_MIN_LEN = 6;
const DB_USERS_KEY = 'DUEL_LOCAL_DB_USERS';
const DB_MATCHES_KEY = 'DUEL_LOCAL_DB_MATCHES';
const DB_SYSTEM_KEY = 'DUEL_LOCAL_DB_SYSTEM';
const ADM_PASS_KEY = 'DUEL_LOCAL_ADM_PASS';
const GHOST_TIMEOUT_MS = 25000;
const GAME_GHOST_TIMEOUT_MS = 30000; // 경기 중 이 시간 동안 소식이 없으면 나간 것으로 처리
const QM_STALE_MS = 8000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const SLOTS_BY_MAX = {
  2: ['host', 'guest'],
  3: ['host', 'guest', 'guest2'],
  4: ['host', 'guest', 'guest2', 'guest3']
};

function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

function sanitizeNickname(name, fallback) {
  const s = String(name || '').trim().slice(0, 16);
  return s || fallback;
}

function defaultGameForPlayers(maxPlayers) {
  if (maxPlayers === 2) return 'omok';
  if (maxPlayers === 3) return 'sumo-3p';
  return 'sumo-4p';
}

function hashPasswordLocal(salt, password) {
  const input = `${salt}:${password}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export class LocalTransport {
  constructor() {
    this.lastPingMs = 2;
    this.channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('duel-arena-local-v1')
      : null;
  }

  close() {
    if (this.channel) {
      try { this.channel.close(); } catch (_) {}
      this.channel = null;
    }
  }

  _load(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  _save(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  _remove(key) {
    try {
      localStorage.removeItem(key);
    } catch (_) {}
  }

  _notify(code) {
    if (this.channel) {
      try { this.channel.postMessage({ type: 'room_changed', code }); } catch (_) {}
    }
  }

  _loadUsers() {
    const tbl = this._load(DB_USERS_KEY) || { users: [] };
    if (!Array.isArray(tbl.users)) tbl.users = [];
    return tbl;
  }

  _saveUsers(tbl) {
    this._save(DB_USERS_KEY, tbl);
  }

  _loadMatches() {
    const tbl = this._load(DB_MATCHES_KEY) || { matches: [] };
    if (!Array.isArray(tbl.matches)) tbl.matches = [];
    return tbl;
  }

  _saveMatches(tbl) {
    this._save(DB_MATCHES_KEY, tbl);
  }

  _loadSystem() {
    const sys = this._load(DB_SYSTEM_KEY) || {};
    return {
      announcement: typeof sys.announcement === 'string' ? sys.announcement : '',
      allowSignup: typeof sys.allowSignup === 'boolean' ? sys.allowSignup : true,
      allowGuestPlay: typeof sys.allowGuestPlay === 'boolean' ? sys.allowGuestPlay : true,
      maintenanceMode: typeof sys.maintenanceMode === 'boolean' ? sys.maintenanceMode : false,
      disabledGames: Array.isArray(sys.disabledGames) ? sys.disabledGames : [],
      featuredGames: Array.isArray(sys.featuredGames) ? sys.featuredGames : []
    };
  }

  _getAdminPass() {
    const p = this._load(ADM_PASS_KEY);
    return p ? String(p) : LOCAL_ADMIN_PASS;
  }

  _saveSystem(sys) {
    this._save(DB_SYSTEM_KEY, sys);
  }

  _sanitizeUser(u) {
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

  _resolveUser(token) {
    if (!token) return null;
    const sess = this._load(SESS_PREFIX + String(token));
    if (!sess || !sess.userId) return null;
    const tbl = this._loadUsers();
    return tbl.users.find((u) => u.id === sess.userId) || null;
  }

  _requireAdmin(body) {
    const admToken = String(body.adminToken || '');
    if (!admToken) {
      return { ok: false, error: 'ADMIN_AUTH_REQUIRED', message: '관리자 비밀번호 인증이 필요합니다.' };
    }
    const sess = this._load(ADM_SESS_PREFIX + admToken);
    if (!sess) {
      return { ok: false, error: 'ADMIN_AUTH_REQUIRED', message: '관리자 인증이 만료되었습니다. 비밀번호를 다시 입력하세요.' };
    }
    return { ok: true, user: this._resolveUser(body.token) || null };
  }

  _trackActiveRoom(code, add) {
    const list = this._load(ACTIVE_ROOMS_KEY) || [];
    const idx = list.indexOf(code);
    if (add && idx === -1) {
      list.push(code);
      this._save(ACTIVE_ROOMS_KEY, list);
    } else if (!add && idx !== -1) {
      list.splice(idx, 1);
      this._save(ACTIVE_ROOMS_KEY, list);
    }
  }

  _getRoom(code) {
    const clean = normalizeCode(code);
    return clean ? this._load(PREFIX + clean) : null;
  }

  _saveRoom(room) {
    room.updatedAt = Date.now();
    room.version = (room.version || 0) + 1;
    this._save(PREFIX + room.code, room);
    this._notify(room.code);
  }

  _sanitizeRoom(room) {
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

  _generateCode() {
    for (let a = 0; a < 25; a++) {
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += CODE_ALPHABET.charAt(Math.floor(Math.random() * CODE_ALPHABET.length));
      }
      if (!this._getRoom(code)) return code;
    }
    return 'L' + String(Date.now()).slice(-4);
  }

  _appendEvent(room, fromSlot, type, payload) {
    room.seq = (room.seq || 0) + 1;
    const evt = {
      seq: room.seq,
      ts: Date.now(),
      fromSlot: fromSlot || 'system',
      type,
      payload: payload || {}
    };
    room.events.push(evt);
    if (room.events.length > 250) {
      room.events = room.events.slice(room.events.length - 250);
    }
    return evt;
  }

  _promoteHostIfNeeded(room) {
    if (room.players.host) return;
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    for (const slot of slots) {
      if (slot !== 'host' && room.players[slot]) {
        const promoted = room.players[slot];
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
        this._appendEvent(room, 'host', 'host_promoted', { newHostClientId: promoted.clientId, previousSlot: slot });
        return;
      }
    }
  }

  _isInMatch(room) {
    return room.phase === 'playing' || room.phase === 'countdown';
  }

  _pruneGhosts(room, now) {
    let changed = false;
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    for (const s of slots) {
      const p = room.players[s];
      const limit = this._isInMatch(room) ? GAME_GHOST_TIMEOUT_MS : GHOST_TIMEOUT_MS;
      if (p && now - p.lastSeen > limit) {
        this._removePlayer(room, s, now);
        changed = true;
      }
    }
    if (!room.players.host) {
      this._promoteHostIfNeeded(room);
      changed = true;
    }
    return changed;
  }

  /** 참가자를 방에서 뺀다. 경기 중이었다면 경기도 함께 끝낸다. */
  _removePlayer(room, slot, now) {
    if (!room.players[slot]) return;
    const nickname = room.players[slot].nickname;
    if (this._isInMatch(room)) this._abortMatch(room, slot, now, true);
    delete room.players[slot];
    if (room.rematchVotes) delete room.rematchVotes[slot];
    // 나간 사람의 누적 승수와 연승은 다음에 그 자리에 앉는 사람에게 넘어가지 않는다.
    if (room.seriesScores) delete room.seriesScores[slot];
    if (room.streak && room.streak.slot === slot) room.streak = { slot: null, count: 0 };
    this._appendEvent(room, slot, 'player_left', { slot, nickname });
  }

  _addSeriesWins(room, winners) {
    for (const w of winners) room.seriesScores[w] = (room.seriesScores[w] || 0) + 1;
    if (winners.length === 1) {
      if (room.streak && room.streak.slot === winners[0]) room.streak.count += 1;
      else room.streak = { slot: winners[0], count: 1 };
    } else if (winners.length > 1) {
      room.streak = { slot: null, count: 0 };
    }
  }

  /** 경기 중 퇴장·기권: 2인 경기는 남은 사람이 이기고, 3·4인 경기는 승자 없이 끝난다. */
  _abortMatch(room, leaverSlot, now, gone) {
    let winnerSlot = null;
    if (room.maxPlayers === 2) {
      const other = leaverSlot === 'host' ? 'guest' : 'host';
      if (room.players[other]) winnerSlot = other;
    }
    const startedAt = room.matchStartedAt || 0;
    room.matchStartedAt = 0;
    if (winnerSlot && startedAt) {
      this._addSeriesWins(room, [winnerSlot]);
      if (now - startedAt >= 4000) this._recordMatchStats(room, [winnerSlot], '상대 기권');
    }
    room.phase = 'lobby';
    room.rematchVotes = {};
    for (const [s, p] of Object.entries(room.players)) p.ready = s === 'host';
    this._appendEvent(room, leaverSlot, 'match_aborted', {
      leftSlot: leaverSlot,
      nickname: room.players[leaverSlot]?.nickname || '',
      winnerSlot,
      gone: Boolean(gone)
    });
  }

  _recordMatchStats(room, winners, reason) {
    const players = room.players || {};
    const slots = Object.keys(players);
    if (!slots.some((s) => players[s]?.userId)) return;

    const tbl = this._loadUsers();
    const userMap = new Map(tbl.users.map((u) => [u.id, u]));
    const pKey = String(room.maxPlayers || 2);
    const participants = [];

    for (const s of slots) {
      const p = players[s];
      if (!p) continue;
      const isWin = winners.includes(s);
      const isDraw = winners.length === 0;
      participants.push({ slot: s, userId: p.userId || null, nickname: p.nickname, win: isWin });
      const u = p.userId ? userMap.get(p.userId) : null;
      if (u) {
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
    this._saveUsers(tbl);

    const mTbl = this._loadMatches();
    mTbl.matches.unshift({
      id: 'm_' + Date.now().toString(36),
      ts: Date.now(),
      code: room.code,
      maxPlayers: room.maxPlayers,
      gameId: room.settings?.gameId || 'omok',
      winnerSlot: winners[0] || null,
      winnerName: winners.map((w) => players[w]?.nickname || w).join(', ') || null,
      reason: reason || '',
      participants
    });
    if (mTbl.matches.length > 500) mTbl.matches = mTbl.matches.slice(0, 500);
    this._saveMatches(mTbl);
  }

  _createRoomRecord(maxPlayers, clientId, nickname, now, userId = null) {
    const code = this._generateCode();
    const room = {
      code,
      maxPlayers,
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
          clientId,
          userId,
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
    this._saveRoom(room);
    this._trackActiveRoom(code, true);
    return room;
  }

  async request(action, body = {}) {
    const now = Date.now();
    this.lastPingMs = 2;

    switch (action) {
      // ----- Auth -----
      case 'auth_register': {
        const sys = this._loadSystem();
        if (!sys.allowSignup) return { ok: false, error: 'SIGNUP_DISABLED', message: '현재 회원가입이 중단되었습니다.' };
        const rawUser = String(body.username || '').trim();
        const username = rawUser.toLowerCase();
        const password = String(body.password || '');
        const nickname = sanitizeNickname(body.nickname || rawUser, '플레이어');
        if (username === ADMIN_USERNAME) {
          return { ok: false, error: 'USERNAME_TAKEN', message: '사용할 수 없는 아이디입니다.' };
        }
        if (!/^[a-z0-9_]{3,16}$/.test(username)) {
          return { ok: false, error: 'INVALID_USERNAME', message: '아이디는 영문 소문자·숫자·밑줄 3~16자여야 합니다.' };
        }
        if (password.length < 4) {
          return { ok: false, error: 'INVALID_PASSWORD', message: '비밀번호는 4자 이상이어야 합니다.' };
        }
        const tbl = this._loadUsers();
        if (tbl.users.some((u) => u.username === username)) {
          return { ok: false, error: 'USERNAME_TAKEN', message: '이미 사용 중인 아이디입니다.' };
        }
        const salt = Math.random().toString(36).slice(2) + now.toString(36);
        const user = {
          id: 'u_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 7),
          username,
          nickname,
          salt,
          passwordHash: hashPasswordLocal(salt, password),
          role: 'user',
          banned: false,
          rating: 1000,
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
        this._saveUsers(tbl);
        const token = 'tk_' + now.toString(36) + '_' + Math.random().toString(36).slice(2);
        this._save(SESS_PREFIX + token, { userId: user.id, createdAt: now });
        return { ok: true, token, user: this._sanitizeUser(user), system: sys, serverTime: now };
      }

      case 'auth_login': {
        const username = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '');
        const tbl = this._loadUsers();
        const user = tbl.users.find((u) => u.username === username);
        if (!user || hashPasswordLocal(user.salt, password) !== user.passwordHash) {
          return { ok: false, error: 'INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' };
        }
        if (user.banned) {
          return { ok: false, error: 'USER_BANNED', message: '관리자에 의해 이용이 정지된 계정입니다.' };
        }
        user.lastLoginAt = now;
        this._saveUsers(tbl);
        const token = 'tk_' + now.toString(36) + '_' + Math.random().toString(36).slice(2);
        this._save(SESS_PREFIX + token, { userId: user.id, createdAt: now });
        return { ok: true, token, user: this._sanitizeUser(user), system: this._loadSystem(), serverTime: now };
      }

      case 'auth_me': {
        const sys = this._loadSystem();
        const user = this._resolveUser(body.token);
        if (!user) return { ok: false, error: 'UNAUTHORIZED', message: '세션이 만료되었습니다.', system: sys };
        if (user.banned) return { ok: false, error: 'USER_BANNED', message: '이용이 정지된 계정입니다.', system: sys };
        return { ok: true, user: this._sanitizeUser(user), system: sys, serverTime: now };
      }

      case 'auth_logout': {
        if (body.token) this._remove(SESS_PREFIX + String(body.token));
        return { ok: true, serverTime: now };
      }

      case 'admin_auth': {
        const adminName = String(body.username || '').trim().toLowerCase();
        if (adminName !== ADMIN_USERNAME || String(body.password || '') !== this._getAdminPass()) {
          return { ok: false, error: 'INVALID_ADMIN_PASSWORD', message: '관리자 아이디 또는 비밀번호가 올바르지 않습니다.' };
        }
        const adminToken = 'adm_' + now.toString(36) + '_' + Math.random().toString(36).slice(2);
        this._save(ADM_SESS_PREFIX + adminToken, { createdAt: now });
        return { ok: true, adminToken, serverTime: now };
      }

      case 'admin_logout': {
        if (body.adminToken) this._remove(ADM_SESS_PREFIX + String(body.adminToken));
        return { ok: true, serverTime: now };
      }

      // ----- Rankings -----
      case 'get_rankings': {
        const filter = String(body.filter || 'all');
        const sortBy = String(body.sortBy || 'rating');
        const limit = Math.min(100, Math.max(5, Number(body.limit || 50)));
        const me = this._resolveUser(body.token);
        const tbl = this._loadUsers();
        const list = tbl.users.filter((u) => !u.banned).map((u) => this._sanitizeUser(u));
        list.sort((a, b) => {
          if (filter === '2' || filter === '3' || filter === '4') {
            const aw = a.byPlayers?.[filter]?.wins || 0;
            const bw = b.byPlayers?.[filter]?.wins || 0;
            if (bw !== aw) return bw - aw;
          }
          if (sortBy === 'wins' && b.wins !== a.wins) return b.wins - a.wins;
          if (sortBy === 'streak' && b.bestStreak !== a.bestStreak) return b.bestStreak - a.bestStreak;
          if (b.rating !== a.rating) return b.rating - a.rating;
          return b.wins - a.wins;
        });
        let myRank = null;
        let myEntry = null;
        list.forEach((u, idx) => {
          u.rank = idx + 1;
          if (filter === '2' || filter === '3' || filter === '4') {
            const st = u.byPlayers?.[filter] || { wins: 0, games: 0 };
            u.filterWins = st.wins || 0;
            u.filterGames = st.games || 0;
          } else {
            u.filterWins = u.wins || 0;
            u.filterGames = u.gamesPlayed || 0;
          }
          u.filterWinRate = u.filterGames > 0 ? Math.round((u.filterWins / u.filterGames) * 100) : 0;
          if (me && u.id === me.id) { myRank = idx + 1; myEntry = u; }
        });
        const mTbl = this._loadMatches();
        const recentMatches = mTbl.matches
          .filter((m) => filter === 'all' || String(m.maxPlayers) === filter)
          .slice(0, 20);
        return { ok: true, rankings: list.slice(0, limit), totalRanked: list.length, myRank, myEntry, recentMatches, serverTime: now };
      }

      // ----- Admin -----
      case 'admin_overview': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const tbl = this._loadUsers();
        const mTbl = this._loadMatches();
        const sys = this._loadSystem();
        const codes = this._load(ACTIVE_ROOMS_KEY) || [];
        const activeRooms = [];
        const kept = [];
        for (const c of codes) {
          const rm = this._getRoom(c);
          if (rm) {
            kept.push(c);
            activeRooms.push({
              code: rm.code,
              maxPlayers: rm.maxPlayers,
              playerCount: Object.keys(rm.players || {}).length,
              phase: rm.phase,
              gameId: rm.settings?.gameId || '',
              createdAt: rm.createdAt
            });
          }
        }
        if (kept.length !== codes.length) this._save(ACTIVE_ROOMS_KEY, kept);
        return {
          ok: true,
          stats: {
            totalUsers: tbl.users.length,
            bannedUsers: tbl.users.filter((u) => u.banned).length,
            activeRoomsCount: activeRooms.length,
            totalMatches: mTbl.matches.length
          },
          dbFolderName: '로컬 브라우저 저장소 (GAS 연동 시 Google Drive DUEL_ARENA_DB)',
          system: sys,
          activeRooms,
          serverTime: now
        };
      }

      case 'admin_list_users': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const q = String(body.query || '').trim().toLowerCase();
        const tbl = this._loadUsers();
        const users = tbl.users
          .filter((u) => !q || u.username.includes(q) || u.nickname.toLowerCase().includes(q))
          .map((u) => this._sanitizeUser(u));
        return { ok: true, users, serverTime: now };
      }

      case 'admin_update_user': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const tbl = this._loadUsers();
        const target = tbl.users.find((u) => u.id === String(body.userId || ''));
        if (!target) return { ok: false, error: 'USER_NOT_FOUND', message: '회원을 찾을 수 없습니다.' };
        const patch = body.patch || {};
        if (patch.role === 'admin' || patch.role === 'user') target.role = patch.role;
        if (typeof patch.banned === 'boolean') target.banned = patch.banned;
        if (typeof patch.rating === 'number') target.rating = Math.max(0, Math.round(patch.rating));
        if (typeof patch.wins === 'number') target.wins = Math.max(0, Math.round(patch.wins));
        if (typeof patch.losses === 'number') target.losses = Math.max(0, Math.round(patch.losses));
        if (patch.nickname) target.nickname = sanitizeNickname(patch.nickname, target.nickname);
        if (patch.resetStats) {
          target.rating = 1000;
          target.wins = 0; target.losses = 0; target.draws = 0;
          target.gamesPlayed = 0; target.streak = 0; target.bestStreak = 0;
          target.byPlayers = { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } };
        }
        this._saveUsers(tbl);
        return { ok: true, user: this._sanitizeUser(target), serverTime: now };
      }

      case 'admin_delete_user': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const uid = String(body.userId || '');
        if (auth.user && uid === auth.user.id) return { ok: false, error: 'CANNOT_DELETE_SELF', message: '현재 로그인된 계정은 삭제할 수 없습니다.' };
        const tbl = this._loadUsers();
        const next = tbl.users.filter((u) => u.id !== uid);
        if (next.length === tbl.users.length) return { ok: false, error: 'USER_NOT_FOUND', message: '회원을 찾을 수 없습니다.' };
        tbl.users = next;
        this._saveUsers(tbl);
        return { ok: true, serverTime: now };
      }

      case 'admin_close_room': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const code = normalizeCode(body.code);
        this._remove(PREFIX + code);
        this._trackActiveRoom(code, false);
        this._notify(code);
        return { ok: true, code, serverTime: now };
      }

      case 'admin_update_system': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const sys = this._loadSystem();
        const patch = body.patch || {};
        if (typeof patch.announcement === 'string') sys.announcement = patch.announcement.slice(0, 200);
        if (typeof patch.allowSignup === 'boolean') sys.allowSignup = patch.allowSignup;
        if (typeof patch.allowGuestPlay === 'boolean') sys.allowGuestPlay = patch.allowGuestPlay;
        if (typeof patch.maintenanceMode === 'boolean') sys.maintenanceMode = patch.maintenanceMode;
        if (Array.isArray(patch.disabledGames)) sys.disabledGames = patch.disabledGames;
        if (Array.isArray(patch.featuredGames)) sys.featuredGames = patch.featuredGames;
        if (patch.toggleDisabledGame) {
          const gid = String(patch.toggleDisabledGame);
          const di = sys.disabledGames.indexOf(gid);
          if (di >= 0) sys.disabledGames.splice(di, 1); else sys.disabledGames.push(gid);
        }
        if (patch.toggleFeaturedGame) {
          const fid = String(patch.toggleFeaturedGame);
          const fi = sys.featuredGames.indexOf(fid);
          if (fi >= 0) sys.featuredGames.splice(fi, 1); else sys.featuredGames.push(fid);
        }
        this._saveSystem(sys);
        return { ok: true, system: sys, serverTime: now };
      }

      case 'admin_reset_rankings': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const tbl = this._loadUsers();
        for (const u of tbl.users) {
          u.rating = 1000;
          u.wins = 0; u.losses = 0; u.draws = 0;
          u.gamesPlayed = 0; u.streak = 0; u.bestStreak = 0;
          u.byPlayers = { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } };
        }
        this._saveUsers(tbl);
        this._saveMatches({ matches: [] });
        return { ok: true, serverTime: now };
      }

      case 'admin_create_user': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const username = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '');
        const nickname = sanitizeNickname(body.nickname || username, '회원');
        const rating = Math.max(100, Number(body.rating || 1000));
        if (username === ADMIN_USERNAME) {
          return { ok: false, error: 'USERNAME_TAKEN', message: '사용할 수 없는 아이디입니다.' };
        }
        if (!/^[a-z0-9_]{3,16}$/.test(username)) {
          return { ok: false, error: 'INVALID_USERNAME', message: '아이디는 영문 소문자·숫자·밑줄 3~16자여야 합니다.' };
        }
        if (password.length < 4) {
          return { ok: false, error: 'INVALID_PASSWORD', message: '비밀번호는 4자 이상이어야 합니다.' };
        }
        const tbl = this._loadUsers();
        if (tbl.users.some((u) => u.username === username)) {
          return { ok: false, error: 'USERNAME_TAKEN', message: '이미 사용 중인 아이디입니다.' };
        }
        const salt = Math.random().toString(36).slice(2) + now.toString(36);
        const user = {
          id: 'u_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 7),
          username, nickname, salt,
          passwordHash: hashPasswordLocal(salt, password),
          role: 'user', banned: false, rating,
          wins: 0, losses: 0, draws: 0, gamesPlayed: 0, streak: 0, bestStreak: 0,
          byPlayers: { '2': { wins: 0, games: 0 }, '3': { wins: 0, games: 0 }, '4': { wins: 0, games: 0 } },
          createdAt: now, lastLoginAt: now
        };
        tbl.users.push(user);
        this._saveUsers(tbl);
        return { ok: true, user: this._sanitizeUser(user), serverTime: now };
      }

      case 'admin_close_all_rooms': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const codes = this._load(ACTIVE_ROOMS_KEY) || [];
        for (const c of codes) {
          this._remove(PREFIX + c);
          this._notify(c);
        }
        this._save(ACTIVE_ROOMS_KEY, []);
        return { ok: true, closedCount: codes.length, serverTime: now };
      }

      case 'admin_change_password': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        const nextPw = String(body.newPassword || '').trim();
        if (nextPw.length < ADMIN_PASS_MIN_LEN) {
          return { ok: false, error: 'INVALID_PASSWORD', message: '새 비밀번호는 6자 이상이어야 합니다.' };
        }
        this._save(ADM_PASS_KEY, nextPw);
        return { ok: true, serverTime: now };
      }

      case 'admin_export_db': {
        const auth = this._requireAdmin(body);
        if (!auth.ok) return auth;
        return {
          ok: true,
          exportedAt: now,
          users: this._loadUsers().users.map((u) => this._sanitizeUser(u)),
          matches: this._loadMatches().matches,
          system: this._loadSystem(),
          serverTime: now
        };
      }

      case 'record_ai_match': {
        const user = this._resolveUser(body.token);
        const maxPlayers = Number(body.maxPlayers || 2);
        const pKey = String(maxPlayers);
        const gameId = String(body.gameId || 'omok');
        const won = Boolean(body.won);
        const draw = Boolean(body.draw);
        const reason = String(body.reason || 'AI 학습 대전');
        const mTbl = this._loadMatches();
        mTbl.matches.unshift({
          id: 'm_' + now.toString(36),
          ts: now,
          code: 'AI-MODE',
          maxPlayers,
          gameId,
          winnerSlot: won ? 'host' : (draw ? null : 'guest'),
          winnerName: won ? (user ? user.nickname : '플레이어') : (draw ? null : 'AI 코치'),
          reason,
          participants: []
        });
        if (mTbl.matches.length > 500) mTbl.matches = mTbl.matches.slice(0, 500);
        this._saveMatches(mTbl);
        if (!user) return { ok: true, user: null, serverTime: now };
        const tbl = this._loadUsers();
        const target = tbl.users.find((u) => u.id === user.id);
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
          this._saveUsers(tbl);
        }
        return { ok: true, user: this._sanitizeUser(target), serverTime: now };
      }

      // ----- Rooms -----
      case 'create_room': {
        const maxPlayers = Number(body.maxPlayers);
        if (maxPlayers !== 2 && maxPlayers !== 3 && maxPlayers !== 4) {
          return { ok: false, error: 'INVALID_MAX_PLAYERS', message: '인원수는 2, 3, 4명 중 하나여야 합니다.' };
        }
        const clientId = String(body.clientId || ('c_' + Math.random().toString(36).slice(2)));
        const room = this._createRoomRecord(maxPlayers, clientId, body.nickname, now, body.userId || null);
        return { ok: true, slot: 'host', clientId, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'join_room': {
        const code = normalizeCode(body.code);
        const room = this._getRoom(code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '존재하지 않거나 만료된 방 코드입니다.' };
        const pruned = this._pruneGhosts(room, now);
        if (Object.keys(room.players).length === 0) {
          this._remove(PREFIX + code);
          this._trackActiveRoom(code, false);
          return { ok: false, error: 'ROOM_NOT_FOUND', message: '방이 종료되었습니다.' };
        }
        const clientId = String(body.clientId || ('c_' + Math.random().toString(36).slice(2)));
        const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
        for (const s of slots) {
          if (room.players[s] && room.players[s].clientId === clientId) {
            room.players[s].lastSeen = now;
            if (body.userId) room.players[s].userId = body.userId;
            if (body.nickname) room.players[s].nickname = sanitizeNickname(body.nickname, room.players[s].nickname);
            this._saveRoom(room);
            return { ok: true, slot: s, clientId, reconnected: true, room: this._sanitizeRoom(room), serverTime: now };
          }
        }
        if (room.phase === 'playing' || room.phase === 'countdown') {
          if (pruned) this._saveRoom(room);
          return { ok: false, error: 'GAME_IN_PROGRESS', message: '이미 게임이 진행 중인 방입니다.' };
        }
        const assigned = slots.find((s) => !room.players[s]);
        if (!assigned) {
          if (pruned) this._saveRoom(room);
          return { ok: false, error: 'ROOM_FULL', message: `${room.maxPlayers}인 방 정원이 가득 찼습니다.` };
        }
        room.players[assigned] = {
          slot: assigned,
          clientId,
          userId: body.userId || null,
          nickname: sanitizeNickname(body.nickname, `플레이어 ${slots.indexOf(assigned) + 1}`),
          ready: false,
          joinedAt: now,
          lastSeen: now
        };
        if (room.seriesScores[assigned] == null) room.seriesScores[assigned] = 0;
        this._appendEvent(room, assigned, 'player_joined', { slot: assigned, nickname: room.players[assigned].nickname });
        this._saveRoom(room);
        return { ok: true, slot: assigned, clientId, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'probe_room':
      case 'sync_state': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        return { ok: true, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'update_settings': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        if (body.slot !== 'host') return { ok: false, error: 'FORBIDDEN', message: '방장만 설정을 변경할 수 있습니다.' };
        const patch = body.settings || {};
        if (patch.gameId) room.settings.gameId = String(patch.gameId);
        if (patch.matchFormat) room.settings.matchFormat = String(patch.matchFormat);
        if (Array.isArray(patch.medleyGames)) room.settings.medleyGames = patch.medleyGames.slice(0, 7);
        if (typeof patch.medleyIndex === 'number') room.settings.medleyIndex = patch.medleyIndex;
        if (patch.omokTimeoutMode) room.settings.omokTimeoutMode = String(patch.omokTimeoutMode);
        this._appendEvent(room, 'host', 'settings_updated', { settings: room.settings });
        this._saveRoom(room);
        return { ok: true, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'set_ready': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        const slot = String(body.slot || '');
        if (!room.players[slot]) return { ok: false, error: 'PLAYER_NOT_FOUND', message: '참여자 정보를 찾을 수 없습니다.' };
        room.players[slot].ready = Boolean(body.ready);
        room.players[slot].lastSeen = now;
        this._appendEvent(room, slot, 'ready_changed', { slot, ready: room.players[slot].ready });
        this._saveRoom(room);
        return { ok: true, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'leave_room': {
        const code = normalizeCode(body.code);
        const room = this._getRoom(code);
        if (!room) return { ok: true, serverTime: now };
        const slot = String(body.slot || '');
        if (body.clientId) this._remove(QM_MATCH_PREFIX + body.clientId);
        this._removePlayer(room, slot, now);
        if (Object.keys(room.players).length === 0) {
          this._remove(PREFIX + code);
          this._trackActiveRoom(code, false);
          this._notify(code);
          return { ok: true, closed: true, serverTime: now };
        }
        this._promoteHostIfNeeded(room);
        this._saveRoom(room);
        return { ok: true, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'heartbeat': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        if (room.players[body.slot]) room.players[body.slot].lastSeen = now;
        this._pruneGhosts(room, now);
        if (Object.keys(room.players).length === 0) {
          this._remove(PREFIX + room.code);
          this._trackActiveRoom(room.code, false);
          return { ok: false, error: 'ROOM_CLOSED', message: '방이 종료되었습니다.' };
        }
        this._saveRoom(room);
        return { ok: true, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'push_event': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        const fromSlot = String(body.slot || 'host');
        const type = String(body.type || '');
        const payload = body.payload || {};
        if (room.players[fromSlot]) room.players[fromSlot].lastSeen = now;

        const inMatch = this._isInMatch(room);
        const plain = () => ({ ok: true, seq: room.seq, room: this._sanitizeRoom(room), serverTime: now });
        // 경기 도중 기권하거나, 방장이 경기 중에 대기실로 돌아가면 기권으로 처리한다.
        if (type === 'match_leave' || (type === 'phase_change' && payload.phase === 'lobby' && inMatch)) {
          if (inMatch) {
            this._abortMatch(room, fromSlot, now, false);
            this._saveRoom(room);
          }
          return plain();
        }
        // 이미 끝난 경기에서 뒤늦게 도착한 '경기 중' 알림·결과는 무시한다.
        if (type === 'phase_change' && payload.phase === 'playing' && !inMatch) return plain();
        if (type === 'round_result' && !room.matchStartedAt) return plain();

        if (type === 'phase_change' && payload.phase) {
          room.phase = String(payload.phase);
          if (room.phase !== 'result') room.rematchVotes = {};
        }
        if (type === 'start_match') {
          room.matchStartedAt = now;
          room.phase = 'countdown';
          room.rematchVotes = {};
        }
        if (type === 'round_result' && payload) {
          const winners = Array.isArray(payload.winnerSlots) ? payload.winnerSlots
            : payload.winnerSlot ? [payload.winnerSlot] : [];
          room.matchStartedAt = 0;
          this._addSeriesWins(room, winners);
          room.phase = payload.phase ? String(payload.phase) : 'result';
          this._recordMatchStats(room, winners, payload.reason || '');
        }

        let evt = { seq: room.seq };
        const items = type === 'game_evt' && Array.isArray(payload.batch) ? payload.batch : [payload];
        for (const item of items) evt = this._appendEvent(room, fromSlot, type, item);

        if (type === 'rematch_vote') {
          room.rematchVotes = room.rematchVotes || {};
          room.rematchVotes[fromSlot] = true;
          const active = Object.keys(room.players);
          if (active.length === room.maxPlayers && active.every((s) => Boolean(room.rematchVotes[s]))) {
            room.rematchVotes = {};
            room.matchStartedAt = now;
            room.phase = 'countdown';
            this._appendEvent(room, 'system', 'rematch_approved', {
              roundToken: `${now}_${room.seq}`,
              seriesScores: room.seriesScores,
              streak: room.streak
            });
          }
        }

        this._saveRoom(room);
        return { ok: true, seq: evt.seq, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'poll_events': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        const lastSeq = Number(body.lastSeq || 0);
        const lastSignalId = Number(body.lastSignalId || 0);
        const mySlot = String(body.slot || '');
        const events = room.events.filter((e) => e.seq > lastSeq);
        const rtcSignals = (room.rtcSignals || []).filter((s) => s.id > lastSignalId && (!s.toSlot || s.toSlot === mySlot));
        return { ok: true, events, rtcSignals, room: this._sanitizeRoom(room), serverTime: now };
      }

      case 'quick_match': {
        const clientId = String(body.clientId || '');
        if (!clientId) return { ok: false, error: 'INVALID_CLIENT', message: '클라이언트 ID가 필요합니다.' };
        const nickname = sanitizeNickname(body.nickname, '플레이어');
        const userId = body.userId || null;
        const existing = this._load(QM_MATCH_PREFIX + clientId);
        if (existing) {
          const r = this._getRoom(existing.code);
          const seat = r ? Object.keys(r.players).find((s) => r.players[s].clientId === clientId) : null;
          if (seat) return { ok: true, matched: true, slot: seat, room: this._sanitizeRoom(r), serverTime: now };
          this._remove(QM_MATCH_PREFIX + clientId);
        }
        const queue = (this._load(QM_KEY) || []).filter((q) => now - q.ts <= QM_STALE_MS && q.clientId !== clientId);
        if (queue.length > 0) {
          const partner = queue.shift();
          this._save(QM_KEY, queue);
          const room = this._createRoomRecord(2, partner.clientId, partner.nickname, now, partner.userId || null);
          room.players.guest = {
            slot: 'guest',
            clientId,
            userId,
            nickname,
            ready: false,
            joinedAt: now,
            lastSeen: now
          };
          room.seriesScores.guest = 0;
          this._appendEvent(room, 'guest', 'player_joined', { slot: 'guest', nickname });
          this._saveRoom(room);
          this._save(QM_MATCH_PREFIX + partner.clientId, { code: room.code, ts: now });
          this._save(QM_MATCH_PREFIX + clientId, { code: room.code, ts: now });
          if (this.channel) {
            try { this.channel.postMessage({ type: 'qm_changed' }); } catch (_) {}
          }
          return { ok: true, matched: true, slot: 'guest', room: this._sanitizeRoom(room), serverTime: now };
        }
        queue.push({ clientId, userId, nickname, ts: now });
        this._save(QM_KEY, queue);
        return { ok: true, matched: false, waiting: true, serverTime: now };
      }

      case 'quick_cancel': {
        const clientId = String(body.clientId || '');
        this._save(QM_KEY, (this._load(QM_KEY) || []).filter((q) => q.clientId !== clientId));
        const match = this._load(QM_MATCH_PREFIX + clientId);
        if (match) {
          this._remove(QM_MATCH_PREFIX + clientId);
          const r = this._getRoom(match.code);
          const seat = r ? Object.keys(r.players).find((s) => r.players[s].clientId === clientId) : null;
          if (seat) await this.request('leave_room', { code: match.code, clientId, slot: seat });
        }
        return { ok: true, serverTime: now };
      }

      case 'rtc_signal': {
        const room = this._getRoom(body.code);
        if (!room) return { ok: false, error: 'ROOM_NOT_FOUND', message: '방을 찾을 수 없습니다.' };
        room.signalSeq = (room.signalSeq || 0) + 1;
        const sig = {
          id: room.signalSeq,
          ts: now,
          fromSlot: String(body.slot || ''),
          toSlot: String(body.toSlot || ''),
          signal: body.signal || {}
        };
        room.rtcSignals = room.rtcSignals || [];
        room.rtcSignals.push(sig);
        if (room.rtcSignals.length > 120) room.rtcSignals = room.rtcSignals.slice(-120);
        this._saveRoom(room);
        return { ok: true, id: sig.id, serverTime: now };
      }

      default:
        return { ok: false, error: 'UNKNOWN_ACTION', message: `알 수 없는 액션: ${action}` };
    }
  }
}
