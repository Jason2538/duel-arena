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

  raf(fn) {
    return this.lc.raf(fn);
  }

  on(target, event, handler, options) {
    this.lc.on(target, event, handler, options);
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

  finishGame({ winnerSlot = null, rankings = null, reason = '' } = {}) {
    if (this.finished) return;
    this.finished = true;
    this.keysDown.clear();
    if (this.ctx.onFinish) {
      this.ctx.onFinish({
        winnerSlot,
        rankings: rankings || this.computeRankings(winnerSlot),
        scores: { ...this.scores },
        reason
      });
    }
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
