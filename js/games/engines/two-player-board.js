/**
 * 2인 전략·보드게임 10종 (오목, 커넥트4, 오델로, 육목, 울티메이트 틱택토, 미니 쿼리도, 헥스, 체커, 땅따먹기, 체인 리액션)
 */

import { BaseGame } from '../base-game.js';
import {
  BOARD_SIZE as OMOK_N,
  EMPTY,
  BLACK,
  WHITE,
  createEmptyBoard,
  checkWin as checkOmokWin,
  isForbiddenMove,
  getForbiddenMoves
} from '../omok-rules.js';
import { showToast } from '../../utils/dom.js';
import { sound } from '../../utils/sound.js';

// ============================================================================
// 1. 오목 (15x15 카야 원목 · 흑만 뚫린 3-3 금수 · 백 3-3 허용)
// ============================================================================
export class OmokGame extends BaseGame {
  init() {
    this.board = createEmptyBoard();
    this.turnColor = BLACK; // host=BLACK, guest=WHITE
    this.myColor = this.isHost ? BLACK : WHITE;
    this.lastMove = null;
    this.winLine = null;
    this.hoverCell = null;
    this.turnTimeLeft = 30;
    this.timeoutMode = this.room?.settings?.omokTimeoutMode || 'random';
    this.forbiddenList = [];
    this.kayaImg = null;
    this.kayaReady = false;

    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        this.kayaImg = img;
        this.kayaReady = true;
        this.render();
      };
      img.src = './assets/images/kaya-board.png';
    }

    this.createCanvas(560, 560);
    this.margin = 28;
    this.cell = (560 - this.margin * 2) / (OMOK_N - 1);

    this.on(this.canvas, 'pointermove', (e) => {
      if (this.finished || this.turnColor !== this.myColor) return;
      const pt = this.getCanvasPoint(e);
      const c = Math.round((pt.x - this.margin) / this.cell);
      const r = Math.round((pt.y - this.margin) / this.cell);
      if (r >= 0 && r < OMOK_N && c >= 0 && c < OMOK_N) {
        this.hoverCell = [r, c];
      } else {
        this.hoverCell = null;
      }
      this.render();
    });

    this.on(this.canvas, 'pointerleave', () => {
      this.hoverCell = null;
      this.render();
    });

    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || !this.started) return;
      if (this.turnColor !== this.myColor) {
        showToast('상대방 차례입니다.');
        return;
      }
      const pt = this.getCanvasPoint(e);
      const c = Math.round((pt.x - this.margin) / this.cell);
      const r = Math.round((pt.y - this.margin) / this.cell);
      if (r < 0 || r >= OMOK_N || c < 0 || c >= OMOK_N) return;
      if (this.board[r][c] !== EMPTY) return;

      if (this.myColor === BLACK && isForbiddenMove(this.board, r, c, BLACK)) {
        sound.play('hit');
        showToast('흑돌 뚫린 3-3(쌍삼) 금수 자리입니다!', 'error');
        return;
      }

      this._applyMove(r, c, this.myColor);
      this.sendGameEvent('move', { r, c, color: this.myColor });
    });
  }

  start() {
    this.started = true;
    this._refreshForbidden();
    this._updateBanner();
    this.setInterval(() => {
      if (this.finished || !this.started) return;
      this.turnTimeLeft = Math.max(0, this.turnTimeLeft - 1);
      this._updateBanner();
      if (this.turnTimeLeft === 0 && this.turnColor === this.myColor) {
        this._handleTimeout();
      }
    }, 1000);
    this.render();
  }

  _handleTimeout() {
    if (this.timeoutMode === 'forfeit') {
      const winnerSlot = this.turnColor === BLACK ? 'guest' : 'host';
      this.sendGameEvent('timeout_forfeit', { winnerSlot });
      this.finishGame({ winnerSlot, reason: '제한시간 초과 패배' });
      return;
    }
    const candidates = [];
    for (let r = 0; r < OMOK_N; r++) {
      for (let c = 0; c < OMOK_N; c++) {
        if (this.board[r][c] === EMPTY && !(this.turnColor === BLACK && isForbiddenMove(this.board, r, c, BLACK))) {
          candidates.push([r, c]);
        }
      }
    }
    if (candidates.length === 0) {
      this.finishGame({ winnerSlot: null, reason: '무승부' });
      return;
    }
    const [r, c] = candidates[Math.floor(Math.random() * candidates.length)];
    const color = this.turnColor; // 두고 나면 차례가 바뀌므로 먼저 기억해 둔다
    this._applyMove(r, c, color);
    this.sendGameEvent('move', { r, c, color });
    showToast('시간 초과로 자동 착수되었습니다.');
  }

  _refreshForbidden() {
    this.forbiddenList = this.turnColor === BLACK ? getForbiddenMoves(this.board, BLACK) : [];
  }

  _updateBanner() {
    const turnName = this.turnColor === BLACK ? `${this.getPlayerName('host')} (흑)` : `${this.getPlayerName('guest')} (백)`;
    const ruleNote = this.turnColor === WHITE ? '백 3-3 허용' : '흑 뚫린 3-3 금수';
    this.setBanner(`${turnName} 차례 · ${this.turnTimeLeft}초 · ${ruleNote}`);
  }

  _applyMove(r, c, color) {
    if (this.finished || color !== this.turnColor || this.board[r]?.[c] !== EMPTY) return;
    this.board[r][c] = color;
    this.lastMove = [r, c];
    sound.play('place');
    const win = checkOmokWin(this.board, r, c, color);
    if (win) {
      this.winLine = win;
      this.forbiddenList = [];
      this.scores[color === BLACK ? 'host' : 'guest'] = 1;
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: color === BLACK ? 'host' : 'guest', reason: '5목 완성' });
      return;
    }
    if (this.board.every((row) => row.every((v) => v !== EMPTY))) {
      this.render();
      this.finishGame({ reason: '둘 곳이 없어 무승부' });
      return;
    }
    this.turnColor = color === BLACK ? WHITE : BLACK;
    this.turnTimeLeft = 30;
    this._refreshForbidden();
    this._updateBanner();
    this.render();
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'move') {
      this._applyMove(evt.r, evt.c, evt.color);
    } else if (evt.actionType === 'timeout_forfeit') {
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '제한시간 초과 패배' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    const w = this.width;
    const m = this.margin;
    const cell = this.cell;

    // Kaya wood board background
    if (this.kayaReady && this.kayaImg) {
      g.drawImage(this.kayaImg, 0, 0, w, w);
      g.fillStyle = 'rgba(220, 170, 95, 0.14)';
      g.fillRect(0, 0, w, w);
    } else {
      const grad = g.createLinearGradient(0, 0, w, w);
      grad.addColorStop(0, '#DFB46C');
      grad.addColorStop(1, '#C8984C');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, w);
    }

    // Grid lines
    g.strokeStyle = 'rgba(38, 24, 10, 0.72)';
    g.lineWidth = 1;
    for (let i = 0; i < OMOK_N; i++) {
      const p = m + i * cell;
      g.beginPath();
      g.moveTo(m, p);
      g.lineTo(w - m, p);
      g.stroke();

      g.beginPath();
      g.moveTo(p, m);
      g.lineTo(p, w - m);
      g.stroke();
    }

    // Star points (화점)
    const stars = [3, 7, 11];
    g.fillStyle = 'rgba(38, 24, 10, 0.85)';
    for (const sr of stars) {
      for (const sc of stars) {
        g.beginPath();
        g.arc(m + sc * cell, m + sr * cell, 3.6, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Forbidden X markers ONLY on Black's turn (never on White's turn)
    if (this.turnColor === BLACK && this.myColor === BLACK && !this.finished) {
      g.strokeStyle = '#FF3B30';
      g.lineWidth = 2.2;
      for (const [fr, fc] of this.forbiddenList) {
        const cx = m + fc * cell;
        const cy = m + fr * cell;
        const s = 6;
        g.beginPath();
        g.moveTo(cx - s, cy - s);
        g.lineTo(cx + s, cy + s);
        g.moveTo(cx + s, cy - s);
        g.lineTo(cx - s, cy + s);
        g.stroke();
      }
    }

    // Hover ghost stone
    if (this.hoverCell && this.turnColor === this.myColor && !this.finished) {
      const [hr, hc] = this.hoverCell;
      if (this.board[hr][hc] === EMPTY) {
        const forbidden = this.myColor === BLACK && isForbiddenMove(this.board, hr, hc, BLACK);
        if (!forbidden) {
          g.save();
          g.globalAlpha = 0.42;
          this._drawStone(m + hc * cell, m + hr * cell, this.myColor);
          g.restore();
        }
      }
    }

    // Stones
    for (let r = 0; r < OMOK_N; r++) {
      for (let c = 0; c < OMOK_N; c++) {
        const v = this.board[r][c];
        if (v !== EMPTY) {
          this._drawStone(m + c * cell, m + r * cell, v);
        }
      }
    }

    // Last move marker
    if (this.lastMove) {
      const [lr, lc] = this.lastMove;
      g.strokeStyle = this.board[lr][lc] === BLACK ? '#FFFFFF' : '#1D1D1F';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(m + lc * cell, m + lr * cell, 4.5, 0, Math.PI * 2);
      g.stroke();
    }

    // Win highlight
    if (this.winLine && this.winLine.length >= 5) {
      const first = this.winLine[0];
      const last = this.winLine[this.winLine.length - 1];
      g.strokeStyle = '#FF3B30';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(m + first[1] * cell, m + first[0] * cell);
      g.lineTo(m + last[1] * cell, m + last[0] * cell);
      g.stroke();
    }
  }

  _drawStone(x, y, color) {
    const g = this.g;
    const rad = this.cell * 0.43;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 4;
    g.shadowOffsetX = 1.5;
    g.shadowOffsetY = 2;
    const grad = g.createRadialGradient(x - rad * 0.3, y - rad * 0.3, rad * 0.1, x, y, rad);
    if (color === BLACK) {
      grad.addColorStop(0, '#555A66');
      grad.addColorStop(0.35, '#1D1E22');
      grad.addColorStop(1, '#070709');
    } else {
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.65, '#ECEEF2');
      grad.addColorStop(1, '#C5CAD3');
    }
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

// ============================================================================
// 2. 커넥트4 (7x6 사목)
// ============================================================================
export class Connect4Game extends BaseGame {
  init() {
    this.rows = 6;
    this.cols = 7;
    this.board = Array.from({ length: this.rows }, () => new Array(this.cols).fill(0));
    this.turn = 'host';
    this.createCanvas(490, 420);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const col = Math.floor(pt.x / (this.width / this.cols));
      if (col < 0 || col >= this.cols) return;
      if (this._drop(col, this.mySlot)) {
        this.sendGameEvent('drop', { col, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 열을 선택하세요`);
    this.render();
  }

  _drop(col, slot) {
    if (slot !== this.turn || this.finished) return false;
    const val = slot === 'host' ? 1 : 2;
    let targetRow = -1;
    for (let r = this.rows - 1; r >= 0; r--) {
      if (this.board[r][col] === 0) {
        targetRow = r;
        break;
      }
    }
    if (targetRow === -1) return false;
    this.board[targetRow][col] = val;
    sound.play('place');
    if (this._checkWin(targetRow, col, val)) {
      this.scores[slot] = 1;
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '4목 완성' });
      return true;
    }
    if (this.board[0].every((v) => v !== 0)) {
      this.render();
      this.finishGame({ winnerSlot: null, reason: '무승부' });
      return true;
    }
    this.turn = this.turn === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
    return true;
  }

  _checkWin(r, c, val) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      let cnt = 1;
      for (const s of [1, -1]) {
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k * s;
          const nc = c + dc * k * s;
          if (nr < 0 || nr >= this.rows || nc < 0 || nc >= this.cols || this.board[nr][nc] !== val) break;
          cnt++;
        }
      }
      if (cnt >= 4) return true;
    }
    return false;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'drop') this._drop(evt.col, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cw = this.width / this.cols;
    const ch = this.height / this.rows;
    g.fillStyle = '#1E3A8A';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const v = this.board[r][c];
        g.fillStyle = v === 0 ? '#0F172A' : v === 1 ? '#FF3B30' : '#FACC15';
        g.beginPath();
        g.arc(c * cw + cw / 2, r * ch + ch / 2, Math.min(cw, ch) * 0.38, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
}

// ============================================================================
// 3. 오델로 (리버시 8x8)
// ============================================================================
export class OthelloGame extends BaseGame {
  init() {
    this.n = 8;
    this.board = Array.from({ length: 8 }, () => new Array(8).fill(0));
    this.board[3][3] = 2; this.board[3][4] = 1;
    this.board[4][3] = 1; this.board[4][4] = 2;
    this.turn = 'host';
    this.createCanvas(480, 480);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 8;
      const c = Math.floor(pt.x / cell);
      const r = Math.floor(pt.y / cell);
      if (this._applyMove(r, c, this.mySlot)) {
        this.sendGameEvent('move', { r, c, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this._syncCounts();
    this.render();
  }

  _flipsFor(r, c, val) {
    if (r < 0 || r >= 8 || c < 0 || c >= 8 || this.board[r][c] !== 0) return [];
    const opp = val === 1 ? 2 : 1;
    const dirs = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
    const total = [];
    for (const [dr, dc] of dirs) {
      const line = [];
      let nr = r + dr, nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.board[nr][nc] === opp) {
        line.push([nr, nc]);
        nr += dr; nc += dc;
      }
      if (line.length > 0 && nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.board[nr][nc] === val) {
        total.push(...line);
      }
    }
    return total;
  }

  _hasLegal(val) {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (this._flipsFor(r, c, val).length > 0) return true;
      }
    }
    return false;
  }

  _applyMove(r, c, slot) {
    if (slot !== this.turn || this.finished) return false;
    const val = slot === 'host' ? 1 : 2;
    const flips = this._flipsFor(r, c, val);
    if (flips.length === 0) return false;
    this.board[r][c] = val;
    for (const [fr, fc] of flips) this.board[fr][fc] = val;
    sound.play('place');
    const nextSlot = slot === 'host' ? 'guest' : 'host';
    const nextVal = nextSlot === 'host' ? 1 : 2;
    if (this._hasLegal(nextVal)) {
      this.turn = nextSlot;
    } else if (!this._hasLegal(val)) {
      this._syncCounts();
      this.render();
      const winnerSlot = this.scores.host === this.scores.guest ? null : (this.scores.host > this.scores.guest ? 'host' : 'guest');
      this.finishGame({ winnerSlot, reason: `최종 ${this.scores.host} : ${this.scores.guest}` });
      return true;
    } else {
      showToast('상대방이 둘 곳이 없어 차례가 유지됩니다.');
    }
    this._syncCounts();
    this.render();
    return true;
  }

  _syncCounts() {
    let h = 0, gu = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (this.board[r][c] === 1) h++;
        else if (this.board[r][c] === 2) gu++;
      }
    }
    this.scores.host = h;
    this.scores.guest = gu;
    this.updateHudScores();
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 흑 ${h} : 백 ${gu}`);
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'move') this._applyMove(evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / 8;
    g.fillStyle = '#0F766E';
    g.fillRect(0, 0, this.width, this.height);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, this.height); g.stroke();
      g.beginPath(); g.moveTo(0, i * cell); g.lineTo(this.width, i * cell); g.stroke();
    }
    const myVal = this.mySlot === 'host' ? 1 : 2;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const v = this.board[r][c];
        if (v !== 0) {
          g.fillStyle = v === 1 ? '#111827' : '#F8FAFC';
          g.beginPath();
          g.arc(c * cell + cell / 2, r * cell + cell / 2, cell * 0.39, 0, Math.PI * 2);
          g.fill();
        } else if (this.turn === this.mySlot && this._flipsFor(r, c, myVal).length > 0) {
          g.fillStyle = 'rgba(255,255,255,0.28)';
          g.beginPath();
          g.arc(c * cell + cell / 2, r * cell + cell / 2, cell * 0.14, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  }
}

// ============================================================================
// 4. 육목 (Connect6 15x15 · 흑 첫 수 1개 후 매 턴 2수)
// ============================================================================
export class Connect6Game extends BaseGame {
  init() {
    this.n = 15;
    this.board = createEmptyBoard();
    this.turn = 'host';
    this.stonesLeftInTurn = 1; // 흑 첫 턴만 1수
    this.createCanvas(540, 540);
    this.margin = 24;
    this.cell = (540 - 48) / 14;
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const c = Math.round((pt.x - this.margin) / this.cell);
      const r = Math.round((pt.y - this.margin) / this.cell);
      if (this._place(r, c, this.mySlot)) {
        this.sendGameEvent('place', { r, c, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this._updateBanner();
    this.render();
  }

  _updateBanner() {
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 남은 착수 ${this.stonesLeftInTurn}개`);
  }

  _place(r, c, slot) {
    if (slot !== this.turn || this.finished) return false;
    if (r < 0 || r >= 15 || c < 0 || c >= 15 || this.board[r][c] !== 0) return false;
    const val = slot === 'host' ? 1 : 2;
    this.board[r][c] = val;
    sound.play('place');
    if (this._checkSix(r, c, val)) {
      this.scores[slot] = 1;
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '6목 완성' });
      return true;
    }
    if (this.board.every((row) => row.every((v) => v !== 0))) {
      this.render();
      this.finishGame({ reason: '둘 곳이 없어 무승부' });
      return true;
    }
    this.stonesLeftInTurn--;
    if (this.stonesLeftInTurn <= 0) {
      this.turn = slot === 'host' ? 'guest' : 'host';
      this.stonesLeftInTurn = 2;
    }
    this._updateBanner();
    this.render();
    return true;
  }

  _checkSix(r, c, val) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      let cnt = 1;
      for (const s of [1, -1]) {
        for (let k = 1; k < 7; k++) {
          const nr = r + dr * k * s;
          const nc = c + dc * k * s;
          if (nr < 0 || nr >= 15 || nc < 0 || nc >= 15 || this.board[nr][nc] !== val) break;
          cnt++;
        }
      }
      if (cnt >= 6) return true;
    }
    return false;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'place') this._place(evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#E3C07D';
    g.fillRect(0, 0, this.width, this.height);
    g.strokeStyle = 'rgba(40,25,10,0.65)';
    for (let i = 0; i < 15; i++) {
      const p = this.margin + i * this.cell;
      g.beginPath(); g.moveTo(this.margin, p); g.lineTo(this.width - this.margin, p); g.stroke();
      g.beginPath(); g.moveTo(p, this.margin); g.lineTo(p, this.height - this.margin); g.stroke();
    }
    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) {
        const v = this.board[r][c];
        if (!v) continue;
        g.fillStyle = v === 1 ? '#111827' : '#FFFFFF';
        g.beginPath();
        g.arc(this.margin + c * this.cell, this.margin + r * this.cell, this.cell * 0.42, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
}

// ============================================================================
// 5. 울티메이트 틱택토 (9개 미니 보드)
// ============================================================================
export class UltimateTTTGame extends BaseGame {
  init() {
    this.mini = Array.from({ length: 9 }, () => new Array(9).fill(0));
    this.macro = new Array(9).fill(0); // 0=open, 1=host, 2=guest, 3=draw
    this.activeSub = -1; // -1 means any open sub-board
    this.turn = 'host';
    this.createCanvas(450, 450);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 9;
      const gc = Math.floor(pt.x / cell);
      const gr = Math.floor(pt.y / cell);
      const sub = Math.floor(gr / 3) * 3 + Math.floor(gc / 3);
      const idx = (gr % 3) * 3 + (gc % 3);
      if (this._move(sub, idx, this.mySlot)) {
        this.sendGameEvent('move', { sub, idx, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 원하는 미니 보드를 선택하세요`);
    this.render();
  }

  _check3(arr, val) {
    const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    return lines.some(([a, b, c]) => arr[a] === val && arr[b] === val && arr[c] === val);
  }

  _move(sub, idx, slot) {
    if (slot !== this.turn || this.finished) return false;
    if (sub < 0 || sub >= 9 || idx < 0 || idx >= 9) return false;
    if (this.activeSub !== -1 && this.activeSub !== sub) return false;
    if (this.macro[sub] !== 0 || this.mini[sub][idx] !== 0) return false;
    const val = slot === 'host' ? 1 : 2;
    this.mini[sub][idx] = val;
    sound.play('place');
    if (this._check3(this.mini[sub], val)) {
      this.macro[sub] = val;
      this.scores[slot] = this.macro.filter((m) => m === val).length;
      this.updateHudScores();
    } else if (this.mini[sub].every((v) => v !== 0)) {
      this.macro[sub] = 3;
    }
    if (this._check3(this.macro, val)) {
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '매크로 3줄 완성' });
      return true;
    }
    if (this.macro.every((m) => m !== 0)) {
      const h = this.macro.filter((m) => m === 1).length;
      const gu = this.macro.filter((m) => m === 2).length;
      this.render();
      this.finishGame({ winnerSlot: h === gu ? null : h > gu ? 'host' : 'guest', reason: '보드 점령 승부' });
      return true;
    }
    this.activeSub = this.macro[idx] === 0 ? idx : -1;
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례${this.activeSub === -1 ? ' · 자유 선택' : ' · 강조된 보드에 착수'}`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'move') this._move(evt.sub, evt.idx, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const subSize = this.width / 3;
    const cell = this.width / 9;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.width, this.height);

    for (let s = 0; s < 9; s++) {
      const sx = (s % 3) * subSize;
      const sy = Math.floor(s / 3) * subSize;
      if (!this.finished && this.macro[s] === 0 && (this.activeSub === -1 || this.activeSub === s)) {
        g.fillStyle = 'rgba(0, 113, 227, 0.16)';
        g.fillRect(sx + 2, sy + 2, subSize - 4, subSize - 4);
      }
      for (let i = 0; i < 9; i++) {
        const cx = sx + (i % 3) * cell;
        const cy = sy + Math.floor(i / 3) * cell;
        g.strokeStyle = 'rgba(255,255,255,0.14)';
        g.lineWidth = 1;
        g.strokeRect(cx, cy, cell, cell);
        const v = this.mini[s][i];
        if (v === 1) {
          g.strokeStyle = '#38BDF8';
          g.lineWidth = 2.5;
          g.beginPath(); g.moveTo(cx + 10, cy + 10); g.lineTo(cx + cell - 10, cy + cell - 10);
          g.moveTo(cx + cell - 10, cy + 10); g.lineTo(cx + 10, cy + cell - 10); g.stroke();
        } else if (v === 2) {
          g.strokeStyle = '#F43F5E';
          g.lineWidth = 2.5;
          g.beginPath(); g.arc(cx + cell / 2, cy + cell / 2, cell * 0.28, 0, Math.PI * 2); g.stroke();
        }
      }
      if (this.macro[s] === 1 || this.macro[s] === 2) {
        g.fillStyle = this.macro[s] === 1 ? 'rgba(56, 189, 248, 0.35)' : 'rgba(244, 63, 94, 0.35)';
        g.fillRect(sx + 4, sy + 4, subSize - 8, subSize - 8);
      }
    }

    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 3;
    for (let i = 1; i < 3; i++) {
      g.beginPath(); g.moveTo(i * subSize, 0); g.lineTo(i * subSize, this.height); g.stroke();
      g.beginPath(); g.moveTo(0, i * subSize); g.lineTo(this.width, i * subSize); g.stroke();
    }
  }
}

// ============================================================================
// 6. 미니 쿼리도 (5x5 이동 & BFS 경로 검증 벽 설치)
// ============================================================================
export class MiniQuoridorGame extends BaseGame {
  init() {
    this.n = 5;
    this.pawns = { host: { r: 4, c: 2 }, guest: { r: 0, c: 2 } };
    this.wallsLeft = { host: 4, guest: 4 };
    this.hWalls = new Set(); // "r,c" blocks between (r,c)-(r+1,c) and (r,c+1)-(r+1,c+1)
    this.vWalls = new Set(); // "r,c" blocks between (r,c)-(r,c+1) and (r+1,c)-(r+1,c+1)
    this.mode = 'move'; // 'move' | 'hwall' | 'vwall'
    this.turn = 'host';

    const wrap = document.createElement('div');
    wrap.className = 'dom-board-panel';
    const controls = document.createElement('div');
    controls.className = 'choice-grid';
    ['move:말 이동', 'hwall:가로 벽', 'vwall:세로 벽'].forEach((item) => {
      const [m, label] = item.split(':');
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.textContent = label;
      btn.dataset.mode = m;
      this.on(btn, 'click', () => {
        this.mode = m;
        this._syncModeBtns(controls);
      });
      controls.appendChild(btn);
    });
    this.controlsEl = controls;
    this.createCanvas(400, 400);
    const canvas = this.canvas;
    this.stage.innerHTML = '';
    this.stage.appendChild(controls);
    this.stage.appendChild(canvas);
    this._syncModeBtns(controls);

    this.on(canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 5;
      const c = Math.floor(pt.x / cell);
      const r = Math.floor(pt.y / cell);
      if (this.mode === 'move') {
        if (this._movePawn(this.mySlot, r, c)) {
          this.sendGameEvent('move', { slot: this.mySlot, r, c });
        }
      } else {
        const wr = Math.min(3, Math.max(0, Math.round(pt.y / cell) - 1));
        const wc = Math.min(3, Math.max(0, Math.round(pt.x / cell) - 1));
        if (this._placeWall(this.mySlot, this.mode, wr, wc)) {
          this.sendGameEvent('wall', { slot: this.mySlot, kind: this.mode, r: wr, c: wc });
        }
      }
    });
  }

  _syncModeBtns(controls) {
    controls.querySelectorAll('button').forEach((b) => {
      b.style.borderColor = b.dataset.mode === this.mode ? 'var(--accent)' : 'var(--border-hairline)';
    });
  }

  start() {
    this.started = true;
    this._updateBanner();
    this.render();
  }

  _updateBanner() {
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 남은 벽 ${this.wallsLeft[this.turn]}개`);
  }

  _isBlocked(r1, c1, r2, c2) {
    if (r2 < 0 || r2 >= 5 || c2 < 0 || c2 >= 5) return true;
    if (r1 === r2) {
      const minC = Math.min(c1, c2);
      return this.vWalls.has(`${r1},${minC}`) || this.vWalls.has(`${r1 - 1},${minC}`);
    }
    if (c1 === c2) {
      const minR = Math.min(r1, r2);
      return this.hWalls.has(`${minR},${c1}`) || this.hWalls.has(`${minR},${c1 - 1}`);
    }
    return true;
  }

  _hasPath(slot) {
    const start = this.pawns[slot];
    const targetRow = slot === 'host' ? 0 : 4;
    const vis = new Set([`${start.r},${start.c}`]);
    const q = [[start.r, start.c]];
    while (q.length) {
      const [r, c] = q.shift();
      if (r === targetRow) return true;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr, nc = c + dc;
        const k = `${nr},${nc}`;
        if (!vis.has(k) && !this._isBlocked(r, c, nr, nc)) {
          vis.add(k);
          q.push([nr, nc]);
        }
      }
    }
    return false;
  }

  /** 갈 수 있는 칸들. 바로 앞의 상대는 뛰어넘고, 그 뒤가 막혀 있으면 상대의 옆 칸으로 간다. */
  _pawnTargets(slot) {
    const cur = this.pawns[slot];
    const opp = this.pawns[slot === 'host' ? 'guest' : 'host'];
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const out = [];
    for (const [dr, dc] of dirs) {
      const r = cur.r + dr, c = cur.c + dc;
      if (this._isBlocked(cur.r, cur.c, r, c)) continue;
      if (opp.r !== r || opp.c !== c) {
        out.push({ r, c });
      } else if (!this._isBlocked(r, c, r + dr, c + dc)) {
        out.push({ r: r + dr, c: c + dc });
      } else {
        for (const [sr, sc] of dirs) {
          if (sr * dr + sc * dc !== 0) continue;
          if (!this._isBlocked(r, c, r + sr, c + sc)) out.push({ r: r + sr, c: c + sc });
        }
      }
    }
    return out;
  }

  _movePawn(slot, r, c) {
    if (slot !== this.turn || this.finished) return false;
    const cur = this.pawns[slot];
    const opp = this.pawns[slot === 'host' ? 'guest' : 'host'];
    const targets = this._pawnTargets(slot);
    let to = targets.find((t) => t.r === r && t.c === c);
    if (!to && opp.r === r && opp.c === c) {
      // 상대 말을 누르면 그 너머로 뛰어넘는다.
      to = targets.find((t) => t.r === r + (r - cur.r) && t.c === c + (c - cur.c));
    }
    if (!to) return false;
    this.pawns[slot] = to;
    sound.play('place');
    const goal = slot === 'host' ? 0 : 4;
    if (this.pawns[slot].r === goal) {
      this.scores[slot] = 1;
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '목표 끝줄 도달' });
      return true;
    }
    this.turn = slot === 'host' ? 'guest' : 'host';
    this._updateBanner();
    this.render();
    return true;
  }

  _placeWall(slot, kind, r, c) {
    if (slot !== this.turn || this.finished || this.wallsLeft[slot] <= 0) return false;
    const key = `${r},${c}`;
    if (this.hWalls.has(key) || this.vWalls.has(key)) return false;
    if (kind === 'hwall') {
      if (this.hWalls.has(`${r},${c - 1}`) || this.hWalls.has(`${r},${c + 1}`)) return false;
      this.hWalls.add(key);
    } else {
      if (this.vWalls.has(`${r - 1},${c}`) || this.vWalls.has(`${r + 1},${c}`)) return false;
      this.vWalls.add(key);
    }
    if (!this._hasPath('host') || !this._hasPath('guest')) {
      if (kind === 'hwall') this.hWalls.delete(key);
      else this.vWalls.delete(key);
      showToast('모든 경로를 완전히 막을 수 없습니다!', 'error');
      return false;
    }
    this.wallsLeft[slot]--;
    sound.play('place');
    this.turn = slot === 'host' ? 'guest' : 'host';
    this._updateBanner();
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'move') this._movePawn(evt.slot, evt.r, evt.c);
    else if (evt.actionType === 'wall') this._placeWall(evt.slot, evt.kind, evt.r, evt.c);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / 5;
    g.fillStyle = '#1E293B';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        g.fillStyle = r === 0 ? 'rgba(0,113,227,0.18)' : r === 4 ? 'rgba(255,59,48,0.18)' : '#334155';
        g.fillRect(c * cell + 4, r * cell + 4, cell - 8, cell - 8);
      }
    }
    g.fillStyle = '#F59E0B';
    for (const k of this.hWalls) {
      const [r, c] = k.split(',').map(Number);
      g.fillRect(c * cell + 4, (r + 1) * cell - 4, cell * 2 - 8, 8);
    }
    for (const k of this.vWalls) {
      const [r, c] = k.split(',').map(Number);
      g.fillRect((c + 1) * cell - 4, r * cell + 4, 8, cell * 2 - 8);
    }
    const drawPawn = (p, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(p.c * cell + cell / 2, p.r * cell + cell / 2, cell * 0.28, 0, Math.PI * 2);
      g.fill();
    };
    drawPawn(this.pawns.host, '#0071E3');
    drawPawn(this.pawns.guest, '#FF3B30');
  }
}

// ============================================================================
// 7. 헥스 영토 연결 (7x7)
// ============================================================================
export class HexGame extends BaseGame {
  init() {
    this.n = 7;
    this.board = Array.from({ length: 7 }, () => new Array(7).fill(0));
    this.turn = 'host'; // host connects Top-Bottom, guest connects Left-Right
    this.createCanvas(520, 420);
    this.hexR = 24;
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      let best = null, bestD = 999;
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const { x, y } = this._center(r, c);
          const d = Math.hypot(pt.x - x, pt.y - y);
          if (d < this.hexR * 0.9 && d < bestD) { bestD = d; best = [r, c]; }
        }
      }
      if (best && this._place(best[0], best[1], this.mySlot)) {
        this.sendGameEvent('place', { r: best[0], c: best[1], slot: this.mySlot });
      }
    });
  }

  _center(r, c) {
    const dx = this.hexR * 1.78;
    const dy = this.hexR * 1.54;
    return { x: 64 + c * dx + r * (dx * 0.5), y: 60 + r * dy };
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · ${this.turn === 'host' ? '상하(파랑) 연결' : '좌우(빨강) 연결'}`);
    this.render();
  }

  _place(r, c, slot) {
    if (slot !== this.turn || this.finished || this.board[r]?.[c] !== 0) return false;
    const val = slot === 'host' ? 1 : 2;
    this.board[r][c] = val;
    sound.play('place');
    if (this._connected(val)) {
      this.scores[slot] = 1;
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '양 끝 영토 연결' });
      return true;
    }
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · ${this.turn === 'host' ? '상하(파랑) 연결' : '좌우(빨강) 연결'}`);
    this.render();
    return true;
  }

  _connected(val) {
    const q = [];
    const vis = new Set();
    for (let i = 0; i < 7; i++) {
      const r = val === 1 ? 0 : i;
      const c = val === 1 ? i : 0;
      if (this.board[r][c] === val) { q.push([r, c]); vis.add(`${r},${c}`); }
    }
    const dirs = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0]];
    while (q.length) {
      const [r, c] = q.shift();
      if ((val === 1 && r === 6) || (val === 2 && c === 6)) return true;
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        const k = `${nr},${nc}`;
        if (nr >= 0 && nr < 7 && nc >= 0 && nc < 7 && !vis.has(k) && this.board[nr][nc] === val) {
          vis.add(k); q.push([nr, nc]);
        }
      }
    }
    return false;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'place') this._place(evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const { x, y } = this._center(r, c);
        const v = this.board[r][c];
        g.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI / 3) * i + Math.PI / 6;
          const px = x + Math.cos(ang) * this.hexR * 0.92;
          const py = y + Math.sin(ang) * this.hexR * 0.92;
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.closePath();
        g.fillStyle = v === 1 ? '#0071E3' : v === 2 ? '#FF3B30' : '#334155';
        g.fill();
        g.strokeStyle = r === 0 || r === 6 ? '#38BDF8' : (c === 0 || c === 6 ? '#FB7185' : 'rgba(255,255,255,0.2)');
        g.lineWidth = 1.5;
        g.stroke();
      }
    }
  }
}

// ============================================================================
// 8. 체커 (8x8 킹 승급)
// ============================================================================
export class CheckersGame extends BaseGame {
  init() {
    // 1=host, 2=guest, 3=host king, 4=guest king
    this.board = Array.from({ length: 8 }, () => new Array(8).fill(0));
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 8; c++) if ((r + c) % 2 === 1) this.board[r][c] = 2;
    }
    for (let r = 5; r < 8; r++) {
      for (let c = 0; c < 8; c++) if ((r + c) % 2 === 1) this.board[r][c] = 1;
    }
    this.selected = null;
    this.turn = 'host';
    this.createCanvas(480, 480);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 8;
      const c = Math.floor(pt.x / cell);
      const r = Math.floor(pt.y / cell);
      const v = this.board[r]?.[c] || 0;
      const mine = this.mySlot === 'host' ? (v === 1 || v === 3) : (v === 2 || v === 4);
      if (mine) {
        this.selected = [r, c];
        this.render();
        return;
      }
      if (this.selected) {
        const [sr, sc] = this.selected;
        if (this._tryMove(sr, sc, r, c, this.mySlot)) {
          this.sendGameEvent('move', { sr, sc, r, c, slot: this.mySlot });
        }
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
  }

  _tryMove(sr, sc, r, c, slot) {
    if (slot !== this.turn || this.finished) return false;
    if (r < 0 || r >= 8 || c < 0 || c >= 8 || this.board[r][c] !== 0) return false;
    const piece = this.board[sr][sc];
    const isHostPiece = piece === 1 || piece === 3;
    if ((slot === 'host') !== isHostPiece) return false;
    const isKing = piece === 3 || piece === 4;
    const dr = r - sr, dc = c - sc;
    if (Math.abs(dr) !== Math.abs(dc)) return false;
    if (!isKing) {
      if (slot === 'host' && dr > 0) return false;
      if (slot === 'guest' && dr < 0) return false;
    }
    let captured = false;
    if (Math.abs(dr) === 2) {
      const mr = sr + dr / 2, mc = sc + dc / 2;
      const mid = this.board[mr][mc];
      if (mid === 0 || ((mid === 1 || mid === 3) === isHostPiece)) return false;
      this.board[mr][mc] = 0;
      captured = true;
    } else if (Math.abs(dr) !== 1) {
      return false;
    }

    this.board[sr][sc] = 0;
    let nextPiece = piece;
    if (slot === 'host' && r === 0) nextPiece = 3;
    if (slot === 'guest' && r === 7) nextPiece = 4;
    this.board[r][c] = nextPiece;
    this.selected = null;
    sound.play(captured ? 'score' : 'place');

    let hCount = 0, gCount = 0;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const p = this.board[i][j];
      if (p === 1 || p === 3) hCount++;
      else if (p === 2 || p === 4) gCount++;
    }
    this.scores.host = 12 - gCount;
    this.scores.guest = 12 - hCount;
    this.updateHudScores();
    if (hCount === 0 || gCount === 0) {
      this.render();
      this.finishGame({ winnerSlot: gCount === 0 ? 'host' : 'guest', reason: '상대 말 전멸' });
      return true;
    }
    const next = slot === 'host' ? 'guest' : 'host';
    if (!this._hasMove(next)) {
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '상대가 움직일 수 있는 말이 없음' });
      return true;
    }
    // 잡거나 앞으로 나아가지 않고 왕만 왔다 갔다 하면 남은 말 수로 승부를 낸다.
    this.idleMoves = captured || !isKing ? 0 : (this.idleMoves || 0) + 1;
    if (this.idleMoves >= 40) {
      this.render();
      this.finishByScore(`승부가 나지 않아 남은 말로 결정 (${hCount} : ${gCount})`);
      return true;
    }
    this.turn = next;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
    return true;
  }

  _hasMove(slot) {
    const mine = slot === 'host' ? [1, 3] : [2, 4];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = this.board[r][c];
      if (!mine.includes(p)) continue;
      const rows = p >= 3 ? [-1, 1] : slot === 'host' ? [-1] : [1];
      for (const dr of rows) for (const dc of [-1, 1]) {
        const near = this.board[r + dr]?.[c + dc];
        if (near === 0) return true;
        if (near && !mine.includes(near) && this.board[r + dr * 2]?.[c + dc * 2] === 0) return true;
      }
    }
    return false;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'move') this._tryMove(evt.sr, evt.sc, evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / 8;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        g.fillStyle = (r + c) % 2 === 0 ? '#E2E8F0' : '#475569';
        g.fillRect(c * cell, r * cell, cell, cell);
        if (this.selected && this.selected[0] === r && this.selected[1] === c) {
          g.strokeStyle = '#FACC15'; g.lineWidth = 3;
          g.strokeRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
        }
        const p = this.board[r][c];
        if (p) {
          g.fillStyle = (p === 1 || p === 3) ? '#0071E3' : '#FF3B30';
          g.beginPath(); g.arc(c * cell + cell / 2, r * cell + cell / 2, cell * 0.36, 0, Math.PI * 2); g.fill();
          if (p === 3 || p === 4) {
            g.fillStyle = '#FACC15';
            g.font = 'bold 18px sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('★', c * cell + cell / 2, r * cell + cell / 2 + 1);
          }
        }
      }
    }
  }
}

// ============================================================================
// 9. 땅따먹기 (Dots & Boxes 4x4 점 / 3x3 상자)
// ============================================================================
export class DotsBoxesGame extends BaseGame {
  init() {
    this.n = 4; // 4x4 dots => 3x3 boxes
    this.h = Array.from({ length: 4 }, () => new Array(3).fill(0));
    this.v = Array.from({ length: 3 }, () => new Array(4).fill(0));
    this.boxes = Array.from({ length: 3 }, () => new Array(3).fill(0));
    this.turn = 'host';
    this.createCanvas(420, 420);
    this.pad = 60;
    this.gap = 100;

    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      let best = null, bestD = 26;
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 3; c++) {
          const mx = this.pad + c * this.gap + this.gap / 2;
          const my = this.pad + r * this.gap;
          const d = Math.hypot(pt.x - mx, pt.y - my);
          if (d < bestD && this.h[r][c] === 0) { bestD = d; best = { kind: 'h', r, c }; }
        }
      }
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
          const mx = this.pad + c * this.gap;
          const my = this.pad + r * this.gap + this.gap / 2;
          const d = Math.hypot(pt.x - mx, pt.y - my);
          if (d < bestD && this.v[r][c] === 0) { bestD = d; best = { kind: 'v', r, c }; }
        }
      }
      if (best && this._drawLine(best.kind, best.r, best.c, this.mySlot)) {
        this.sendGameEvent('line', { ...best, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 점 사이 선을 클릭하세요`);
    this.render();
  }

  _drawLine(kind, r, c, slot) {
    if (slot !== this.turn || this.finished) return false;
    const val = slot === 'host' ? 1 : 2;
    if (kind === 'h') {
      if (this.h[r][c] !== 0) return false;
      this.h[r][c] = val;
    } else {
      if (this.v[r][c] !== 0) return false;
      this.v[r][c] = val;
    }
    let scored = 0;
    for (let br = 0; br < 3; br++) {
      for (let bc = 0; bc < 3; bc++) {
        if (this.boxes[br][bc] === 0 && this.h[br][bc] && this.h[br + 1][bc] && this.v[br][bc] && this.v[br][bc + 1]) {
          this.boxes[br][bc] = val;
          scored++;
        }
      }
    }
    sound.play(scored > 0 ? 'score' : 'place');
    this.scores.host = this.boxes.flat().filter((x) => x === 1).length;
    this.scores.guest = this.boxes.flat().filter((x) => x === 2).length;
    this.updateHudScores();
    if (this.scores.host + this.scores.guest === 9) {
      this.render();
      this.finishGame({ winnerSlot: this.scores.host > this.scores.guest ? 'host' : 'guest', reason: '모든 영토 점령' });
      return true;
    }
    if (scored === 0) this.turn = slot === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례${scored > 0 ? ' (추가 턴!)' : ''}`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'line') this._drawLine(evt.kind, evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.width, this.height);
    for (let br = 0; br < 3; br++) {
      for (let bc = 0; bc < 3; bc++) {
        const b = this.boxes[br][bc];
        if (b) {
          g.fillStyle = b === 1 ? 'rgba(0,113,227,0.4)' : 'rgba(255,59,48,0.4)';
          g.fillRect(this.pad + bc * this.gap + 6, this.pad + br * this.gap + 6, this.gap - 12, this.gap - 12);
        }
      }
    }
    g.lineWidth = 6;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        const v = this.h[r][c];
        g.strokeStyle = v === 1 ? '#38BDF8' : v === 2 ? '#FB7185' : 'rgba(255,255,255,0.12)';
        g.beginPath(); g.moveTo(this.pad + c * this.gap, this.pad + r * this.gap);
        g.lineTo(this.pad + (c + 1) * this.gap, this.pad + r * this.gap); g.stroke();
      }
    }
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const v = this.v[r][c];
        g.strokeStyle = v === 1 ? '#38BDF8' : v === 2 ? '#FB7185' : 'rgba(255,255,255,0.12)';
        g.beginPath(); g.moveTo(this.pad + c * this.gap, this.pad + r * this.gap);
        g.lineTo(this.pad + c * this.gap, this.pad + (r + 1) * this.gap); g.stroke();
      }
    }
    g.fillStyle = '#FFFFFF';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      g.beginPath(); g.arc(this.pad + c * this.gap, this.pad + r * this.gap, 6, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 10. 체인 리액션 (6x6 임계 연쇄 폭발)
// ============================================================================
export class ChainReactionGame extends BaseGame {
  init() {
    this.n = 6;
    this.owner = Array.from({ length: 6 }, () => new Array(6).fill(0));
    this.count = Array.from({ length: 6 }, () => new Array(6).fill(0));
    this.turn = 'host';
    this.moves = 0;
    this.createCanvas(420, 420);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 6;
      const c = Math.floor(pt.x / cell);
      const r = Math.floor(pt.y / cell);
      if (this._place(r, c, this.mySlot)) {
        this.sendGameEvent('orb', { r, c, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 빈 칸 또는 내 구슬 클릭`);
    this.render();
  }

  _crit(r, c) {
    let n = 4;
    if (r === 0 || r === 5) n--;
    if (c === 0 || c === 5) n--;
    return n;
  }

  _place(r, c, slot) {
    if (slot !== this.turn || this.finished || !this.owner[r]) return false;
    const val = slot === 'host' ? 1 : 2;
    if (this.owner[r][c] !== 0 && this.owner[r][c] !== val) return false;
    this.owner[r][c] = val;
    this.count[r][c]++;
    this.moves++;
    sound.play('place');

    // Cascade queue (capped at 400 steps to avoid infinite loop edge)
    const q = [];
    if (this.count[r][c] >= this._crit(r, c)) q.push([r, c]);
    let safety = 0;
    while (q.length && safety++ < 400) {
      const [cr, cc] = q.shift();
      const cap = this._crit(cr, cc);
      if (this.count[cr][cc] < cap) continue;
      this.count[cr][cc] -= cap;
      if (this.count[cr][cc] === 0) this.owner[cr][cc] = 0;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = cr + dr, nc = cc + dc;
        if (nr >= 0 && nr < 6 && nc >= 0 && nc < 6) {
          this.owner[nr][nc] = val;
          this.count[nr][nc]++;
          if (this.count[nr][nc] >= this._crit(nr, nc)) q.push([nr, nc]);
        }
      }
    }

    let h = 0, gu = 0;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      if (this.owner[i][j] === 1) h += this.count[i][j];
      else if (this.owner[i][j] === 2) gu += this.count[i][j];
    }
    this.scores.host = h;
    this.scores.guest = gu;
    this.updateHudScores();
    if (this.moves >= 2 && (h === 0 || gu === 0)) {
      this.render();
      this.finishGame({ winnerSlot: gu === 0 ? 'host' : 'guest', reason: '연쇄 폭발 제압' });
      return true;
    }
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'orb') this._place(evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / 6;
    g.fillStyle = '#0B1120';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        g.strokeStyle = 'rgba(255,255,255,0.16)';
        g.strokeRect(c * cell, r * cell, cell, cell);
        const o = this.owner[r][c];
        const cnt = this.count[r][c];
        if (o && cnt) {
          g.fillStyle = o === 1 ? '#38BDF8' : '#FB7185';
          for (let k = 0; k < Math.min(cnt, 4); k++) {
            const ox = (k % 2 === 0 ? -7 : 7) * (cnt > 1 ? 1 : 0);
            const oy = (k < 2 ? -7 : 7) * (cnt > 2 ? 1 : 0);
            g.beginPath();
            g.arc(c * cell + cell / 2 + ox, r * cell + cell / 2 + oy, 9, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    }
  }
}
