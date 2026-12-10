/**
 * 모든 121종 미니게임의 공통 베이스 클래스
 * - TrackedLifecycle을 통해 타이머·RAF·리스너 100% 자동 정리
 * - 입력창 포커스 중 keydown 가로채기 원천 차단
 * - 탭 전환/포커스 잃음 시 눌린 키 상태 초기화
 * - 캔버스 모바일 이미지 인식/드래그 방지 적용
 */

import { TrackedLifecycle } from '../utils/lifecycle.js';
import { isEditableTarget } from '../utils/dom.js';
import { createRng } from '../utils/rng.js';

export const SLOT_COLORS = {
  host: '#0071E3',
  guest: '#FF3B30',
  guest2: '#34C759',
  guest3: '#FF9500'
};

export const SLOT_NAMES = {
  host: 'P1',
  guest: 'P2',
  guest2: 'P3',
  guest3: 'P4'
};

export class BaseGame {
  constructor(ctx) {
    this.ctx = ctx;
    this.meta = ctx.meta;
    this.config = ctx.meta?.config || {};
    this.stage = ctx.stage;
    this.bannerEl = ctx.bannerEl;
    this.network = ctx.network;
    this.room = ctx.room;
    this.mySlot = ctx.mySlot;
    this.isHost = ctx.mySlot === 'host';
    this.players = ctx.players || []; // ordered slot list ['host', 'guest', ...]
    this.seed = ctx.seed || `${ctx.room?.code || 'LOCAL'}_${ctx.meta.id}`;
    this.rng = createRng(this.seed);
    this.lc = new TrackedLifecycle();
    this.keysDown = new Set();
    this.finished = false;
    this.started = false;
    this.canvas = null;
    this.g = null;
    this.scores = {};
    for (const s of this.players) this.scores[s] = 0;

    // Reset held keys when window loses focus or tab becomes hidden
    this.on(typeof window !== 'undefined' ? window : null, 'blur', () => {
      this.keysDown.clear();
    });
    this.on(typeof document !== 'undefined' ? document : null, 'visibilitychange', () => {
      if (document.hidden) this.keysDown.clear();
    });
  }

  getPlayerName(slot) {
    return this.room?.players?.[slot]?.nickname || SLOT_NAMES[slot] || slot;
  }

  getPlayerColor(slot) {
    return SLOT_COLORS[slot] || '#0071E3';
  }

  setBanner(text) {
    if (this.bannerEl) {
      this.bannerEl.textContent = this.config?.badge ? `[${this.config.badge}] ${text}` : text;
    }
  }

  updateHudScores() {
    if (this.ctx.onScoresUpdate) {
      this.ctx.onScoresUpdate({ ...this.scores });
    }
  }

  setInterval(fn, ms) {
    return this.lc.setInterval(fn, ms);
  }

  setTimeout(fn, ms) {
    return this.lc.setTimeout(fn, ms);
  }

  /**
   * 모든 컴퓨터에서 같은 빠르기로 도는 게임 루프 (1초에 60번 계산).
   * 60Hz·144Hz 모니터 차이나 잠깐의 끊김이 있어도 물리 계산 결과가 같다.
   */
  runLoop(step) {
    const DT = 1 / 60;
    let last = performance.now();
    let acc = 0;
    const tick = () => {
      if (this.finished) return;
      const now = performance.now();
      acc += Math.min(1.2, Math.max(0, (now - last) / 1000));
      last = now;
      while (acc >= DT - 0.0005 && !this.finished) {
        acc -= DT;
        step(DT, now);
      }
      this.render();
      if (!this.finished) this.raf(tick);
    };
    this.raf(tick);
  }

  raf(fn) {
    return this.lc.raf(fn);
  }

  on(target, event, handler, options) {
    const wrapped = event === 'click' || event === 'pointerdown'
      // 카운트다운이 끝나기 전에는 누를 수 없다.
      ? (e) => { if (this.started) handler(e); }
      : handler;
    this.lc.on(target, event, wrapped, options);
  }

  /**
   * 키보드 이벤트 등록 (INPUT/TEXTAREA/SELECT/contentEditable 포커스 중 절대 가로채지 않음)
   */
  onKey(type, handler) {
    if (typeof window === 'undefined') return;
    this.lc.on(window, type, (e) => {
      if (isEditableTarget(e.target)) return;
      if (type === 'keydown') this.keysDown.add(e.key);
      if (type === 'keyup') this.keysDown.delete(e.key);
      if (!this.started && type === 'keydown') return;
      handler(e);
    });
  }

  createCanvas(width = 560, height = 560) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.draggable = false;
    canvas.style.touchAction = 'none';
    this.on(canvas, 'contextmenu', (e) => e.preventDefault());
    this.on(canvas, 'dragstart', (e) => e.preventDefault());
    this.stage.innerHTML = '';
    this.stage.appendChild(canvas);
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.width = width;
    this.height = height;
    return canvas;
  }

  getCanvasPoint(e) {
    if (!this.canvas) return { x: 0, y: 0 };
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / (rect.width || 1);
    const scaleY = this.canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  sendGameEvent(actionType, data = {}) {
    if (this.ctx.sendGameEvent) {
      this.ctx.sendGameEvent({ gameId: this.meta.id, actionType, ...data });
    }
  }

  sendRealtime(data = {}) {
    if (this.ctx.sendRealtime) {
      this.ctx.sendRealtime({ gameId: this.meta.id, fromSlot: this.mySlot, ...data });
    }
  }

  init() {
    // Override in subclass
  }

  start() {
    this.started = true;
    this.render();
  }

  render() {
    // Override in subclass
  }

  onRemoteEvent(_evt) {
    // Override in subclass
  }

  onRealtimeData(_fromSlot, _msg) {
    // Override in subclass
  }

  /**
   * 게임을 끝낸다. winnerSlots에 여러 명을 넣으면 공동 우승, 모두이거나 아무도 없으면 무승부.
   */
  finishGame({ winnerSlot = null, winnerSlots = null, rankings = null, reason = '' } = {}) {
    if (this.finished) return;
    this.finished = true;
    this.keysDown.clear();
    let winners = winnerSlots || (winnerSlot ? [winnerSlot] : []);
    if (winners.length >= this.players.length) winners = [];
    const result = {
      winnerSlot: winners.length === 1 ? winners[0] : null,
      winnerSlots: winners,
      rankings: rankings || this.computeRankings(winners[0] || null),
      scores: { ...this.scores },
      reason
    };
    // 마지막 수를 상대에게 먼저 보낸 다음에 결과를 알린다.
    Promise.resolve().then(() => {
      if (!this.lc.disposed && this.ctx.onFinish) this.ctx.onFinish(result);
    });
  }

  // ---- 먼저 맞힌 사람이 점수를 얻는 게임용 -------------------------------------
  // 누가 먼저였는지는 방장이 정해서 모두에게 알린다. 문제 번호(q)가 지난 것은 버린다.

  /** 내가 q번 문제를 맞혔다 */
  claimPoint(q, data = {}) {
    if (this.finished || this._claimedQ === q) return;
    this._claimedQ = q;
    if (this.isHost) this._grantPoint(this.mySlot, q, data);
    else this.sendGameEvent('claim', { slot: this.mySlot, q, ...data });
  }

  _grantPoint(slot, q, data) {
    this.sendGameEvent('award', { slot, q, ...data });
    this.applyAward(slot, q, data);
  }

  /** claim/award 사건이면 처리하고 true를 돌려준다. (하위 클래스: currentQ, applyAward) */
  handleClaimEvent(evt) {
    if (evt.actionType === 'claim') {
      if (this.isHost && evt.q === this.currentQ() && this.canClaim(evt)) this._grantPoint(evt.slot, evt.q, {});
      return true;
    }
    if (evt.actionType === 'award') {
      if (evt.q === this.currentQ()) this.applyAward(evt.slot, evt.q, evt);
      return true;
    }
    return false;
  }

  currentQ() { return 0; }
  canClaim(_evt) { return true; }
  applyAward(_slot, _q, _data) {}

  /** 점수가 가장 높은 사람의 승리로 끝낸다. 동점이면 공동 우승(모두 동점이면 무승부). */
  finishByScore(reason = '') {
    const best = Math.max(...this.players.map((s) => this.scores[s] || 0));
    const winnerSlots = this.players.filter((s) => (this.scores[s] || 0) === best);
    this.finishGame({ winnerSlots, rankings: this.computeRankings(null), reason });
  }

  /** 끝까지 살아남은 사람의 승리로 끝낸다. lastOut: 마지막에 동시에 탈락한 사람들 */
  finishBySurvival(alive, lastOut = [], reason = '') {
    const winnerSlots = alive.length ? alive : lastOut;
    for (const s of winnerSlots) this.scores[s] = Math.max(1, this.scores[s] || 0);
    this.updateHudScores();
    this.finishGame({ winnerSlots, reason });
  }

  computeRankings(winnerSlot) {
    return [...this.players].sort((a, b) => {
      if (a === winnerSlot) return -1;
      if (b === winnerSlot) return 1;
      return (this.scores[b] || 0) - (this.scores[a] || 0);
    });
  }

  destroy() {
    this.keysDown.clear();
    this.lc.dispose();
    if (this.stage) {
      this.stage.innerHTML = '';
    }
  }
}
