/**
 * 통합 하이브리드 네트워크 매니저
 * - GAS HTTP + 로컬 멀티탭 자동 전환
 * - 회원 인증/세션(Drive DB), 랭킹, 관리자 API 통합 제공
 * - 적응형 폴링 (활성 300ms / 대기 800ms) + BroadcastChannel 즉시 깨우기
 */

import { GAS_WEBAPP_URL, NET_CONFIG } from '../config.js';
import { GasTransport } from './transport-gas.js';
import { LocalTransport } from './transport-local.js';
import { RtcMesh } from './rtc-mesh.js';

const CLIENT_ID_KEY = 'duel_arena_client_key'; // 서버가 본인 확인에 쓰는 열쇠 (추측할 수 없어야 함)
const NICK_KEY = 'duel_arena_nickname';
const AUTH_TOKEN_KEY = 'duel_arena_auth_token';
const ADMIN_TOKEN_KEY = 'duel_arena_admin_token';
const GAS_URL_OVERRIDE_KEY = 'duel_arena_gas_url';

const GUEST_SERVER_MESSAGE = '초대 링크로 연결된 서버에서는 안전을 위해 비회원으로만 이용할 수 있습니다.';

function createClientId() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return 'c_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getOrCreateClientId() {
  try {
    let id = sessionStorage.getItem(CLIENT_ID_KEY);
    if (!id) {
      id = createClientId();
      sessionStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch (_) {
    return createClientId();
  }
}

export class NetworkManager extends EventTarget {
  constructor() {
    super();
    this.guestServerUrl = ''; // 초대 링크(?gas=)로 연결된 서버. 저장하지 않으며 비회원으로만 이용
    const effectiveUrl = this.getEffectiveGasUrl();
    this.isLocalMode = !effectiveUrl;
    this.transport = this.isLocalMode ? new LocalTransport() : new GasTransport(effectiveUrl);
    this.clientId = getOrCreateClientId();
    this.nickname = this._loadNickname();
    this.authToken = this._loadAuthToken();
    this.adminToken = this._loadAdminToken();
    this.currentUser = null;
    this.systemConfig = {
      announcement: '',
      allowSignup: true,
      allowGuestPlay: true,
      maintenanceMode: false,
      disabledGames: [],
      featuredGames: []
    };

    this.room = null;
    this.slot = null;
    this.lastSeq = 0;
    this.lastSignalId = 0;
    this.lastVersion = 0;
    this.seenSeqs = new Set();
    this.serverOffsetMs = 0;
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.activeMode = false;
    this.rtc = null;
    this.rtcMode = 'idle';
    this.qmTimer = null;
    this._pollingInFlight = false;
    this._pollPending = false;
    this._lastRtFallbackAt = 0;

    this._onBcMessage = (e) => {
      if (e.data?.type === 'room_changed' && this.room && e.data.code === this.room.code) {
        this.pollNow();
      } else if (e.data?.type === 'qm_changed' && this.qmPollFn) {
        this.qmPollFn();
      } else if (e.data?.type === 'rt_delta' && this.room && e.data.code === this.room.code) {
        if (e.data.fromSlot !== this.slot) {
          this._emit('event', { type: 'rt_delta', fromSlot: e.data.fromSlot, payload: e.data.payload });
        }
      }
    };
    this._bindLocalChannel();

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (this.room && e.key === `duel_arena_room_${this.room.code}`) {
          this.pollNow();
        }
      });
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.room) {
          this.resync();
        }
      });
    }
  }

  _bindLocalChannel() {
    if (this.isLocalMode && this.transport?.channel) {
      this.transport.channel.addEventListener('message', this._onBcMessage);
    }
  }

  getCustomGasUrl() {
    try {
      return (localStorage.getItem(GAS_URL_OVERRIDE_KEY) || '').trim();
    } catch (_) {
      return '';
    }
  }

  getEffectiveGasUrl() {
    return this.guestServerUrl || this.getCustomGasUrl() || (GAS_WEBAPP_URL || '').trim();
  }

  /** 초대 링크에 넣을 서버 주소. 사이트 기본 서버면 넣을 필요가 없다. */
  getInviteGasUrl() {
    const url = this.getEffectiveGasUrl();
    return url === (GAS_WEBAPP_URL || '').trim() ? '' : url;
  }

  setGasUrl(url) {
    const before = this.getEffectiveGasUrl();
    this.guestServerUrl = '';
    const clean = String(url || '').trim();
    try {
      if (clean) localStorage.setItem(GAS_URL_OVERRIDE_KEY, clean);
      else localStorage.removeItem(GAS_URL_OVERRIDE_KEY);
    } catch (_) {}

    if (this.getEffectiveGasUrl() !== before) {
      // 이전 서버의 로그인 정보를 새 서버로 보내지 않는다.
      this._saveAuthToken('');
      this._saveAdminToken('');
      this.currentUser = null;
      this._emit('auth', { user: null });
    }
    return this._switchTransport();
  }

  /**
   * 초대 링크에 적힌 서버로 이번 탭에서만 연결한다.
   * 링크는 누구나 만들 수 있으므로 주소를 저장하지 않고, 로그인 정보도 절대 보내지 않는다.
   * 이미 쓰고 있는 서버와 같은 주소면 아무것도 바꾸지 않고 false.
   */
  connectGuestServer(url) {
    const clean = String(url || '').trim();
    if (!clean || clean === this.getEffectiveGasUrl()) return false;
    this.guestServerUrl = clean;
    this.authToken = '';
    this.adminToken = '';
    this.currentUser = null;
    this._switchTransport();
    return true;
  }

  _switchTransport() {
    if (this.transport && typeof this.transport.close === 'function') {
      this.transport.close();
    }
    const effective = this.getEffectiveGasUrl();
    this.isLocalMode = !effective;
    this.transport = this.isLocalMode ? new LocalTransport() : new GasTransport(effective);
    this._bindLocalChannel();
    const pingText = this.getPingText();
    this._emit('ping', { text: pingText });
    return pingText;
  }

  _loadNickname() {
    try {
      return localStorage.getItem(NICK_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  _loadAuthToken() {
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  _saveAuthToken(token) {
    if (this.guestServerUrl) return; // 원래 서버의 로그인 정보를 건드리지 않음
    this.authToken = token || '';
    try {
      if (this.authToken) localStorage.setItem(AUTH_TOKEN_KEY, this.authToken);
      else localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch (_) {}
  }

  _loadAdminToken() {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  _saveAdminToken(token) {
    if (this.guestServerUrl) return;
    this.adminToken = token || '';
    try {
      if (this.adminToken) sessionStorage.setItem(ADMIN_TOKEN_KEY, this.adminToken);
      else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch (_) {}
  }

  _applyAuthResponse(res) {
    if (res.system) {
      this.systemConfig = res.system;
      this._emit('system', { system: this.systemConfig });
    }
    if (res.ok && res.user) {
      this.currentUser = res.user;
      if (res.token) this._saveAuthToken(res.token);
      if (res.user.nickname) this.setNickname(res.user.nickname);
      this._emit('auth', { user: this.currentUser });
    }
    return res;
  }

  setNickname(name) {
    this.nickname = String(name || '').trim().slice(0, 16);
    try {
      localStorage.setItem(NICK_KEY, this.nickname);
    } catch (_) {}
  }

  getServerNow() {
    return Date.now() + this.serverOffsetMs;
  }

  getPingText() {
    const ms = this.transport.lastPingMs || 1;
    if (this.isLocalMode) return `로컬 멀티탭 · ${ms}ms`;
    if (this.rtcMode === 'webrtc') return `WebRTC · ${ms}ms`;
    return `GAS · ${ms}ms`;
  }

  _emit(name, detail = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  _updateServerClock(serverTime) {
    if (typeof serverTime === 'number' && serverTime > 0) {
      this.serverOffsetMs = serverTime - Date.now();
    }
  }

  // ----- Auth API -----
  async register({ username, password, nickname }) {
    if (this.guestServerUrl) return { ok: false, error: 'GUEST_SERVER', message: GUEST_SERVER_MESSAGE };
    const res = await this.transport.request('auth_register', { username, password, nickname });
    return this._applyAuthResponse(res);
  }

  async login({ username, password }) {
    if (this.guestServerUrl) return { ok: false, error: 'GUEST_SERVER', message: GUEST_SERVER_MESSAGE };
    const res = await this.transport.request('auth_login', { username, password });
    return this._applyAuthResponse(res);
  }

  async fetchMe() {
    let res;
    try {
      res = await this.transport.request('auth_me', { token: this.authToken });
    } catch (_) {
      res = { ok: false, error: 'NETWORK_ERROR', message: '서버에 연결하지 못했습니다.' };
    }
    if (res.system) {
      this.systemConfig = res.system;
      this._emit('system', { system: this.systemConfig });
    }
    if (res.ok && res.user) {
      this.currentUser = res.user;
      if (res.user.nickname) this.setNickname(res.user.nickname);
      this._emit('auth', { user: this.currentUser });
    } else {
      this.currentUser = null;
      // 잠깐의 서버 오류로는 로그인 정보를 지우지 않는다.
      if (res.error === 'UNAUTHORIZED' || res.error === 'USER_BANNED') this._saveAuthToken('');
      this._emit('auth', { user: null });
    }
    return res;
  }

  async logout() {
    if (this.room) await this.leaveRoom();
    try {
      await this.transport.request('auth_logout', { token: this.authToken });
    } catch (_) {}
    this.currentUser = null;
    this._saveAuthToken('');
    this._emit('auth', { user: null });
  }

  // ----- Rankings API -----
  async getRankings({ filter = 'all', sortBy = 'rating', limit = 50 } = {}) {
    return this.transport.request('get_rankings', {
      filter,
      sortBy,
      limit,
      token: this.authToken
    });
  }

  // ----- Admin API -----
  async adminLogin(username, password) {
    if (this.guestServerUrl) return { ok: false, error: 'GUEST_SERVER', message: GUEST_SERVER_MESSAGE };
    const res = await this.transport.request('admin_auth', { username, password });
    if (res.ok && res.adminToken) {
      this._saveAdminToken(res.adminToken);
    }
    return res;
  }

  async adminLogout() {
    const tok = this.adminToken;
    this._saveAdminToken('');
    if (!tok) return { ok: true };
    try {
      return await this.transport.request('admin_logout', { adminToken: tok });
    } catch (_) {
      return { ok: true };
    }
  }

  async adminOverview() {
    const res = await this.transport.request('admin_overview', { token: this.authToken, adminToken: this.adminToken });
    if (res.ok && res.system) {
      this.systemConfig = res.system;
      this._emit('system', { system: this.systemConfig });
    }
    return res;
  }

  async adminListUsers(query = '') {
    return this.transport.request('admin_list_users', { token: this.authToken, adminToken: this.adminToken, query });
  }

  async adminUpdateUser(userId, patch) {
    return this.transport.request('admin_update_user', { token: this.authToken, adminToken: this.adminToken, userId, patch });
  }

  async adminDeleteUser(userId) {
    return this.transport.request('admin_delete_user', { token: this.authToken, adminToken: this.adminToken, userId });
  }

  async adminCloseRoom(code) {
    return this.transport.request('admin_close_room', { token: this.authToken, adminToken: this.adminToken, code });
  }

  async adminUpdateSystem(patch) {
    const res = await this.transport.request('admin_update_system', { token: this.authToken, adminToken: this.adminToken, patch });
    if (res.ok && res.system) {
      this.systemConfig = res.system;
      this._emit('system', { system: this.systemConfig });
    }
    return res;
  }

  async adminResetRankings() {
    return this.transport.request('admin_reset_rankings', { token: this.authToken, adminToken: this.adminToken });
  }

  async adminCreateUser({ username, password, nickname, rating = 1000 }) {
    return this.transport.request('admin_create_user', {
      token: this.authToken,
      adminToken: this.adminToken,
      username,
      password,
      nickname,
      rating
    });
  }

  async adminCloseAllRooms() {
    return this.transport.request('admin_close_all_rooms', { token: this.authToken, adminToken: this.adminToken });
  }

  async adminChangePassword(newPassword) {
    const res = await this.transport.request('admin_change_password', {
      token: this.authToken,
      adminToken: this.adminToken,
      newPassword
    });
    if (res.ok && res.adminToken) this._saveAdminToken(res.adminToken);
    return res;
  }

  async adminExportDb() {
    return this.transport.request('admin_export_db', { token: this.authToken, adminToken: this.adminToken });
  }

  async recordAiMatch({ gameId, maxPlayers, won, draw, reason }) {
    const res = await this.transport.request('record_ai_match', {
      token: this.authToken,
      gameId,
      maxPlayers,
      won,
      draw,
      reason
    });
    if (res.ok && res.user) {
      this.currentUser = res.user;
      this._emit('auth', { user: this.currentUser });
    }
    if (res.ok) this._emit('match_recorded', res);
    return res;
  }

  // ----- Room State & Polling -----
  /** mySlot: 온라인 서버가 알려 준 내 자리 (다른 사람의 열쇠는 서버가 보내지 않음) */
  _applyRoomSnapshot(room, mySlot = null) {
    if (!room) return;
    if (this.room && this.room.code === room.code && typeof room.version === 'number') {
      if (room.version < this.lastVersion) {
        return;
      }
      this.lastVersion = room.version;
    } else {
      this.lastVersion = room.version || 1;
    }

    if (mySlot) {
      this.slot = mySlot;
    } else if (room.players) {
      for (const [s, p] of Object.entries(room.players)) {
        if (p && p.clientId === this.clientId) {
          this.slot = s;
          break;
        }
      }
    }

    this.room = room;
    this._emit('room', { room: this.room, slot: this.slot });
  }

  async createRoom(maxPlayers, nickname) {
    this.setNickname(nickname);
    const res = await this.transport.request('create_room', {
      maxPlayers: Number(maxPlayers),
      clientId: this.clientId,
      token: this.authToken,
      adminToken: this.adminToken,
      userId: this.currentUser?.id || null,
      nickname: this.nickname || this.currentUser?.nickname || '호스트'
    });
    if (res.ok) {
      this._enterRoomState(res);
    }
    return res;
  }

  async probeRoom(code) {
    return this.transport.request('probe_room', { code });
  }

  async joinRoom(code, nickname) {
    this.setNickname(nickname);
    const res = await this.transport.request('join_room', {
      code,
      clientId: this.clientId,
      token: this.authToken,
      adminToken: this.adminToken,
      userId: this.currentUser?.id || null,
      nickname: this.nickname || this.currentUser?.nickname || '플레이어'
    });
    if (res.ok) {
      this._enterRoomState(res);
    }
    return res;
  }

  startQuickMatch(nickname, onMatched, onError) {
    this.stopQuickMatch();
    this.setNickname(nickname);
    const pollQm = async () => {
      try {
        const res = await this.transport.request('quick_match', {
          clientId: this.clientId,
          token: this.authToken,
          adminToken: this.adminToken,
          userId: this.currentUser?.id || null,
          nickname: this.nickname || this.currentUser?.nickname || '도전자'
        });
        if (!res.ok) {
          this.stopQuickMatch();
          if (onError) onError(res.message || '빠른 매칭 오류');
          return;
        }
        if (res.matched && res.room) {
          this.stopQuickMatch();
          this._enterRoomState(res);
          if (onMatched) onMatched(res);
        }
      } catch (err) {
        this.stopQuickMatch();
        if (onError) onError(String(err));
      }
    };
    this.qmPollFn = pollQm;
    pollQm();
    this.qmTimer = setInterval(pollQm, 500);
  }

  stopQuickMatch() {
    this.qmPollFn = null;
    if (this.qmTimer) {
      clearInterval(this.qmTimer);
      this.qmTimer = null;
    }
  }

  _enterRoomState(res) {
    this.slot = res.slot;
    this.lastSeq = res.room.seq || 0;
    this.lastSignalId = 0;
    this.lastVersion = res.room.version || 1;
    this.seenSeqs.clear();
    this._updateServerClock(res.serverTime);
    this._applyRoomSnapshot(res.room);
    this.startPolling();
  }

  setActiveMode(isActive) {
    this.activeMode = Boolean(isActive);
    if (this.room) {
      this._scheduleNextPoll();
    }
  }

  startPolling() {
    this.stopPolling();
    this._scheduleNextPoll();
    this.heartbeatTimer = setInterval(() => {
      if (this.room && this.slot) {
        this.transport.request('heartbeat', {
          code: this.room.code,
          clientId: this.clientId,
          slot: this.slot
        }).then((res) => {
          if (res.ok && res.room) {
            this._updateServerClock(res.serverTime);
            this._applyRoomSnapshot(res.room, res.mySlot);
          }
        }).catch(() => {});
      }
    }, NET_CONFIG.HEARTBEAT_MS);
  }

  stopPolling() {
    this._pollPending = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _scheduleNextPoll() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (!this.room) return;
    const delay = (this.activeMode || this.room.phase === 'playing' || this.room.phase === 'countdown')
      ? NET_CONFIG.POLL_ACTIVE_MS
      : NET_CONFIG.POLL_IDLE_MS;
    this.pollTimer = setTimeout(() => this.pollNow(), delay);
  }

  async pollNow() {
    if (!this.room || !this.slot) return;
    if (this._pollingInFlight) {
      this._pollPending = true;
      return;
    }
    this._pollingInFlight = true;
    try {
      const res = await this.transport.request('poll_events', {
        code: this.room.code,
        clientId: this.clientId,
        slot: this.slot,
        lastSeq: this.lastSeq,
        lastSignalId: this.lastSignalId
      });
      if (!this.room || !this.slot) return;
      if (res.ok) {
        this._updateServerClock(res.serverTime);
        if (res.room) this._applyRoomSnapshot(res.room, res.mySlot);
        if (Array.isArray(res.events)) {
          for (const evt of res.events) {
            if (evt.seq <= this.lastSeq || this.seenSeqs.has(evt.seq)) continue;
            this.seenSeqs.add(evt.seq);
            if (this.seenSeqs.size > 400) {
              const first = this.seenSeqs.values().next().value;
              this.seenSeqs.delete(first);
            }
            this.lastSeq = evt.seq;
            this._emit('event', evt);
          }
        }
        if (Array.isArray(res.rtcSignals)) {
          for (const sig of res.rtcSignals) {
            if (sig.id > this.lastSignalId) {
              this.lastSignalId = sig.id;
              if (this.rtc) {
                this.rtc.handleSignal(sig.fromSlot, sig.signal);
              }
            }
          }
        }
        this._emit('ping', { text: this.getPingText() });
      } else if (res.error === 'NOT_IN_ROOM') {
        await this._rejoinRoom();
      }
    } catch (_) {
    } finally {
      this._pollingInFlight = false;
      if (this._pollPending && this.room) {
        this._pollPending = false;
        if (this.pollTimer) clearTimeout(this.pollTimer);
        this.pollTimer = setTimeout(() => this.pollNow(), 0);
      } else {
        this._scheduleNextPoll();
      }
    }
  }

  /** 오래 자리를 비워 방에서 빠졌을 때: 다시 들어가 보고, 안 되면 방을 나간 것으로 처리 */
  async _rejoinRoom() {
    const code = this.room?.code;
    if (!code) return;
    const res = await this.joinRoom(code, this.nickname);
    if (res.ok) return;
    this.closeRtc();
    this.stopPolling();
    this.room = null;
    this.slot = null;
    this._emit('kicked', { message: res.message || '방에서 나왔습니다.' });
  }

  async resync() {
    if (!this.room) return;
    const res = await this.transport.request('sync_state', { code: this.room.code, clientId: this.clientId });
    if (res.ok && res.room) {
      this._updateServerClock(res.serverTime);
      this._applyRoomSnapshot(res.room, res.mySlot);
    }
    this.pollNow();
  }

  async updateSettings(settings) {
    if (!this.room || this.slot !== 'host') return { ok: false };
    const res = await this.transport.request('update_settings', {
      code: this.room.code,
      clientId: this.clientId,
      slot: this.slot,
      settings
    });
    if (res.ok && res.room) this._applyRoomSnapshot(res.room);
    return res;
  }

  async setReady(ready) {
    if (!this.room || !this.slot) return { ok: false };
    const res = await this.transport.request('set_ready', {
      code: this.room.code,
      clientId: this.clientId,
      slot: this.slot,
      ready: Boolean(ready)
    });
    if (res.ok && res.room) this._applyRoomSnapshot(res.room);
    return res;
  }

  async sendEvent(type, payload = {}) {
    if (!this.room || !this.slot) return { ok: false };
    const res = await this.transport.request('push_event', {
      code: this.room.code,
      clientId: this.clientId,
      slot: this.slot,
      type,
      payload
    });
    if (res.ok && res.room) {
      this._updateServerClock(res.serverTime);
      this._applyRoomSnapshot(res.room, res.mySlot);
      this.pollNow();
    }
    return res;
  }

  async leaveRoom() {
    this.closeRtc();
    const code = this.room?.code;
    const slot = this.slot;
    this.stopPolling();
    this.room = null;
    this.slot = null;
    if (code && slot) {
      try {
        await this.transport.request('leave_room', { code, clientId: this.clientId, slot });
      } catch (_) {}
    }
    this._emit('left', {});
  }

  async sendChat(text) {
    const clean = String(text || '').trim().slice(0, 120);
    if (!clean) return;
    return this.sendEvent('chat', { text: clean, nickname: this.room?.players?.[this.slot]?.nickname || this.slot });
  }

  async sendEmote(emoji) {
    return this.sendEvent('emote', { emoji });
  }

  async voteRematch() {
    return this.sendEvent('rematch_vote', {});
  }

  startRtcSession(onRealtimeData) {
    this.closeRtc();
    if (!this.room || !this.slot) return;
    const isHost = this.slot === 'host';
    const allSlots = Object.keys(this.room.players || {});
    const peerSlots = isHost ? allSlots.filter((s) => s !== 'host') : ['host'];

    if (this.isLocalMode) {
      this.rtcMode = 'gas-fallback';
      return;
    }

    this.rtcMode = 'connecting';
    this.rtc = new RtcMesh({
      mySlot: this.slot,
      isHost,
      peerSlots,
      sendSignal: (toSlot, signal) => {
        if (!this.room) return;
        this.transport.request('rtc_signal', {
          code: this.room.code,
          clientId: this.clientId,
          slot: this.slot,
          toSlot,
          signal
        }).catch(() => {});
      },
      onData: (fromSlot, msg) => {
        onRealtimeData(fromSlot, msg);
      },
      onStatusChange: (mode) => {
        this.rtcMode = mode;
        this._emit('ping', { text: this.getPingText() });
      }
    });
    this.rtc.start();
  }

  sendRealtime(payload, targetSlot = null) {
    if (this.rtc && this.rtcMode === 'webrtc') {
      if (this.rtc.send(payload, targetSlot)) return true;
    }
    if (this.isLocalMode && this.transport?.channel && this.room) {
      try {
        this.transport.channel.postMessage({
          type: 'rt_delta',
          code: this.room.code,
          fromSlot: this.slot,
          payload
        });
        return true;
      } catch (_) {}
    }
    const now = Date.now();
    if (now - this._lastRtFallbackAt < 180) return false;
    this._lastRtFallbackAt = now;
    this.sendEvent('rt_delta', payload).catch(() => {});
    return false;
  }

  closeRtc() {
    if (this.rtc) {
      this.rtc.close();
      this.rtc = null;
    }
    this.rtcMode = 'idle';
  }
}
