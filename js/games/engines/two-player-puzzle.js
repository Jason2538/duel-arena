/**
 * 2인 퍼즐·추리·카드·레이스 게임 16종
 */

import { BaseGame } from '../base-game.js';
import { shuffle, randInt, createRng } from '../../utils/rng.js';
import { showToast } from '../../utils/dom.js';
import { sound } from '../../utils/sound.js';

// ============================================================================
// 11. 숫자야구 (서로 다른 3자리 숫자 추리)
// ============================================================================
export class NumberBaseballGame extends BaseGame {
  init() {
    this.mySecret = null;
    this.oppSecret = null;
    this.turn = 'host';
    this.logs = [];
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('비밀 3자리 숫자(중복 없음)를 설정하세요');
    this.render();
  }

  _valid3(s) {
    return /^\d{3}$/.test(s) && new Set(s.split('')).size === 3;
  }

  _judge(secret, guess) {
    let strike = 0, ball = 0;
    for (let i = 0; i < 3; i++) {
      if (secret[i] === guess[i]) strike++;
      else if (secret.includes(guess[i])) ball++;
    }
    return { strike, ball };
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'set_secret') {
      this.oppSecret = true; // 상대가 정했다는 사실만 받는다 (숫자는 서로 보내지 않음)
      if (this.mySecret && this.oppSecret) {
        this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 추리 숫자를 입력하세요`);
        this.render(); // (내 숫자를 입력하는 중이면 다시 그리지 않아 입력하던 글자를 지킨다)
      }
    } else if (evt.actionType === 'guess') {
      if (!this.mySecret || evt.slot !== this.turn || !this._valid3(evt.guess)) return;
      const res = this._judge(this.mySecret, evt.guess);
      this.sendGameEvent('result', { guess: evt.guess, ...res, targetSlot: evt.slot });
      this.logs.unshift(`${this.getPlayerName(evt.slot)}: ${evt.guess} → ${res.strike}S ${res.ball}B`);
      if (res.strike === 3) {
        this.scores[evt.slot] = 1;
        this.updateHudScores();
        this.render();
        this.finishGame({ winnerSlot: evt.slot, reason: `정답 ${evt.guess} 적중!` });
        return;
      }
      this.turn = evt.slot === 'host' ? 'guest' : 'host';
      this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
      this.render();
    } else if (evt.actionType === 'result') {
      if (evt.targetSlot !== this.turn || !this._valid3(evt.guess)) return;
      this.waiting = false;
      this.logs.unshift(`${this.getPlayerName(evt.targetSlot)}: ${evt.guess} → ${Number(evt.strike)}S ${Number(evt.ball)}B`);
      if (evt.strike === 3) {
        this.scores[evt.targetSlot] = 1;
        this.updateHudScores();
        this.render();
        this.finishGame({ winnerSlot: evt.targetSlot, reason: `정답 ${evt.guess} 적중!` });
        return;
      }
      this.turn = evt.targetSlot === 'host' ? 'guest' : 'host';
      this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
      this.render();
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const readyBoth = Boolean(this.mySecret && this.oppSecret);
    if (!this.mySecret) {
      const inp = document.createElement('input');
      inp.className = 'input';
      inp.maxLength = 3;
      inp.placeholder = '예: 482 (서로 다른 3자리)';
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.textContent = '내 비밀 숫자 확정';
      this.on(btn, 'click', () => {
        const val = inp.value.trim();
        if (!this._valid3(val)) {
          showToast('서로 다른 숫자 3자리를 입력하세요.', 'error');
          return;
        }
        this.mySecret = val;
        sound.play('place');
        this.sendGameEvent('set_secret');
        if (this.oppSecret) this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
        else this.setBanner('상대방이 비밀 숫자를 정할 때까지 대기 중...');
        this.render();
      });
      this.panel.appendChild(inp);
      this.panel.appendChild(btn);
      return;
    }

    const info = document.createElement('div');
    info.className = 'hud-sub';
    info.textContent = `내 비밀 숫자: ${this.mySecret} · ${readyBoth ? '공격 진행 중' : '상대 설정 대기 중'}`;
    this.panel.appendChild(info);

    if (readyBoth && this.turn === this.mySlot && !this.finished) {
      const row = document.createElement('div');
      row.className = 'chat-form';
      const inp = document.createElement('input');
      inp.className = 'input';
      inp.maxLength = 3;
      inp.placeholder = '상대 숫자 추리 (3자리)';
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.textContent = '투구';
      this.on(btn, 'click', () => {
        const g = inp.value.trim();
        if (!this._valid3(g)) {
          showToast('중복 없는 3자리 숫자를 입력하세요.', 'error');
          return;
        }
        if (this.waiting) return; // 이미 던지고 결과를 기다리는 중
        this.waiting = true;
        btn.disabled = true;
        this.sendGameEvent('guess', { guess: g, slot: this.mySlot });
      });
      row.appendChild(inp);
      row.appendChild(btn);
      this.panel.appendChild(row);
    }

    const logBox = document.createElement('div');
    logBox.className = 'chat-log';
    // 상대가 보낸 글자가 들어가므로 innerHTML을 쓰지 않는다.
    for (const line of this.logs) {
      const row = document.createElement('div');
      row.className = 'chat-msg';
      row.textContent = line;
      logBox.appendChild(row);
    }
    this.panel.appendChild(logBox);
  }
}

// ============================================================================
// 12. 해전 게임 (배틀십 6x6)
// ============================================================================
export class BattleshipGame extends BaseGame {
  init() {
    this.n = 6;
    this.myShips = this._makeShips(this.mySlot === 'host' ? 1 : 2);
    this.oppHits = Array.from({ length: 6 }, () => new Array(6).fill(0)); // 0=unknown, 1=miss, 2=hit
    this.myDamaged = Array.from({ length: 6 }, () => new Array(6).fill(0));
    this.myScore = 0;
    this.oppScore = 0;
    this.totalShipCells = 7; // 3 + 2 + 2
    this.turn = 'host';
    this.createCanvas(420, 420);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 6;
      const c = Math.floor(pt.x / cell);
      const r = Math.floor(pt.y / cell);
      if (r < 0 || r >= 6 || c < 0 || c >= 6 || this.oppHits[r][c] !== 0 || this.waiting) return;
      this.waiting = true; // 결과가 올 때까지 또 쏘지 않는다
      this.sendGameEvent('fire', { r, c, slot: this.mySlot });
    });
  }

  _makeShips(offset) {
    const grid = Array.from({ length: 6 }, () => new Array(6).fill(0));
    const coords = offset === 1
      ? [[0, 1], [0, 2], [0, 3], [2, 4], [3, 4], [5, 0], [5, 1]]
      : [[1, 0], [1, 1], [1, 2], [3, 3], [4, 3], [5, 4], [5, 5]];
    // Shuffle deterministically per game seed + slot
    const shift = Math.floor(this.rng() * 6);
    for (const [r, c] of coords) {
      grid[(r + shift) % 6][(c + offset) % 6] = 1;
    }
    return grid;
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 상대 해역 좌표를 포격하세요`);
    this.render();
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'fire') {
      if (evt.slot !== this.turn || evt.slot === this.mySlot || this.myDamaged[evt.r]?.[evt.c] !== 0) return;
      const hit = this.myShips[evt.r][evt.c] === 1;
      this.myDamaged[evt.r][evt.c] = hit ? 2 : 1;
      this.sendGameEvent('fire_res', { r: evt.r, c: evt.c, hit, attacker: evt.slot });
      this._applyShot(evt.r, evt.c, hit, evt.slot);
    } else if (evt.actionType === 'fire_res') {
      if (evt.attacker !== this.mySlot || this.turn !== this.mySlot || !this.waiting) return;
      this.waiting = false;
      this._applyShot(evt.r, evt.c, evt.hit, evt.attacker);
    }
  }

  /** 포격 결과를 반영하고 차례를 넘긴다. (쏜 쪽과 맞은 쪽 모두) */
  _applyShot(r, c, hit, attacker) {
    const oppSlot = this.mySlot === 'host' ? 'guest' : 'host';
    if (attacker === this.mySlot) {
      this.oppHits[r][c] = hit ? 2 : 1;
      if (hit) this.myScore++;
    } else if (hit) {
      this.oppScore++;
    }
    this.scores[this.mySlot] = this.myScore;
    this.scores[oppSlot] = this.oppScore;
    this.updateHudScores();
    sound.play(hit ? 'score' : 'place');
    if (this.myScore >= this.totalShipCells || this.oppScore >= this.totalShipCells) {
      const winnerSlot = this.myScore >= this.totalShipCells ? this.mySlot : oppSlot;
      this.render();
      this.finishGame({ winnerSlot, reason: '적 함대 전멸' });
      return;
    }
    this.turn = attacker === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · ${hit ? '명중!' : '빗나감'}`);
    this.render();
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / 6;
    g.fillStyle = '#0C4A6E';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        g.strokeStyle = 'rgba(255,255,255,0.22)';
        g.strokeRect(c * cell, r * cell, cell, cell);
        const h = this.oppHits[r][c];
        if (h === 1) {
          g.fillStyle = '#94A3B8';
          g.beginPath(); g.arc(c * cell + cell / 2, r * cell + cell / 2, 7, 0, Math.PI * 2); g.fill();
        } else if (h === 2) {
          g.fillStyle = '#EF4444';
          g.beginPath(); g.arc(c * cell + cell / 2, r * cell + cell / 2, 16, 0, Math.PI * 2); g.fill();
        }
      }
    }
  }
}

// ============================================================================
// 13. 카드 짝 맞추기 (2인/3인/4인 공용)
// ============================================================================
export class MemoryMatchGame extends BaseGame {
  init() {
    const nPairs = this.players.length >= 4 ? 10 : this.players.length === 3 ? 9 : 8;
    const icons = ['🍎', '🍋', '🍇', '🍒', '💎', '⚡', '🔥', '🌙', '⭐', '🍀'].slice(0, nPairs);
    this.cards = shuffle([...icons, ...icons], this.rng).map((icon, i) => ({
      i, icon, open: false, matchedBy: null
    }));
    this.cols = this.players.length >= 4 ? 5 : this.players.length === 3 ? 6 : 4;
    this.picked = [];
    this.turnIdx = 0;
    this.lock = false;
    this.waitingFlips = []; // 틀린 카드를 보여 주는 동안 도착한 상대의 뒤집기
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례`);
    this.render();
  }

  _pickCard(idx, slot) {
    if (this.finished) return;
    if (this.lock) {
      this.waitingFlips.push([idx, slot]);
      return;
    }
    if (slot !== this.players[this.turnIdx]) return;
    const c = this.cards[idx];
    if (!c || c.open || c.matchedBy) return;
    c.open = true;
    this.picked.push(idx);
    sound.play('click');
    this.render();
    if (this.picked.length === 2) {
      this.lock = true;
      const [a, b] = this.picked;
      if (this.cards[a].icon === this.cards[b].icon) {
        this.cards[a].matchedBy = slot;
        this.cards[b].matchedBy = slot;
        this.scores[slot] = (this.scores[slot] || 0) + 1;
        this.updateHudScores();
        sound.play('score');
        this.picked = [];
        this.lock = false;
        if (this.cards.every((x) => x.matchedBy)) {
          this.render();
          this.finishByScore('모든 카드 짝 완성');
          return;
        }
        this.setBanner(`${this.getPlayerName(slot)} 정답! 추가 턴`);
        this.render();
      } else {
        this.setTimeout(() => {
          this.cards[a].open = false;
          this.cards[b].open = false;
          this.picked = [];
          this.lock = false;
          this.turnIdx = (this.turnIdx + 1) % this.players.length;
          this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례`);
          this.render();
          for (const [i, s] of this.waitingFlips.splice(0)) this._pickCard(i, s);
        }, 650);
      }
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'flip') this._pickCard(evt.idx, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = `repeat(${this.cols}, minmax(0, 1fr))`;
    grid.style.gap = '8px';
    for (const card of this.cards) {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.style.fontSize = '1.4rem';
      btn.textContent = (card.open || card.matchedBy) ? card.icon : '?';
      if (card.matchedBy) btn.style.opacity = '0.55';
      this.on(btn, 'click', () => {
        if (this.finished || this.lock || this.players[this.turnIdx] !== this.mySlot) return;
        if (card.open || card.matchedBy) return;
        this._pickCard(card.i, this.mySlot);
        this.sendGameEvent('flip', { idx: card.i, slot: this.mySlot });
      });
      grid.appendChild(btn);
    }
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 14. 지뢰찾기 깃발 대결 (8x8)
// ============================================================================
export class MinesweeperFlagGame extends BaseGame {
  init() {
    this.n = 8;
    const coords = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) coords.push([r, c]);
    const mines = shuffle(coords, this.rng).slice(0, 15);
    this.isMine = Array.from({ length: 8 }, () => new Array(8).fill(false));
    for (const [r, c] of mines) this.isMine[r][c] = true;
    this.flagged = Array.from({ length: 8 }, () => new Array(8).fill(0));
    this.revealed = Array.from({ length: 8 }, () => new Array(8).fill(false));
    this.turn = 'host';
    this.totalMines = 15;
    this.foundMines = 0;
    this.createCanvas(440, 440);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.turn !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const cell = this.width / 8;
      const c = Math.floor(pt.x / cell);
      const r = Math.floor(pt.y / cell);
      if (this._probe(r, c, this.mySlot)) {
        this.sendGameEvent('probe', { r, c, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 지뢰 15개를 찾으세요`);
    this.render();
  }

  _adjCount(r, c) {
    let cnt = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.isMine[nr][nc]) cnt++;
    }
    return cnt;
  }

  _probe(r, c, slot) {
    if (slot !== this.turn || this.finished) return false;
    if (r < 0 || r >= 8 || c < 0 || c >= 8 || this.revealed[r][c] || this.flagged[r][c]) return false;
    if (this.isMine[r][c]) {
      this.flagged[r][c] = slot === 'host' ? 1 : 2;
      this.foundMines++;
      this.scores[slot] = (this.scores[slot] || 0) + 1;
      this.updateHudScores();
      sound.play('score');
      if (this.foundMines >= this.totalMines || this.scores[slot] >= 8) {
        this.render();
        this.finishGame({ winnerSlot: this.scores.host > this.scores.guest ? 'host' : 'guest', reason: '지뢰 과반 확보' });
        return true;
      }
      this.setBanner(`${this.getPlayerName(slot)} 지뢰 발견! 연속 턴`);
    } else {
      this.revealed[r][c] = true;
      sound.play('place');
      this.turn = slot === 'host' ? 'guest' : 'host';
      this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    }
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'probe') this._probe(evt.r, evt.c, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / 8;
    g.fillStyle = '#1E293B';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const x = c * cell, y = r * cell;
        if (this.flagged[r][c]) {
          g.fillStyle = this.flagged[r][c] === 1 ? '#0071E3' : '#FF3B30';
          g.fillRect(x + 2, y + 2, cell - 4, cell - 4);
          g.fillStyle = '#FFFFFF';
          g.font = 'bold 20px sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText('🚩', x + cell / 2, y + cell / 2);
        } else if (this.revealed[r][c]) {
          g.fillStyle = '#334155';
          g.fillRect(x + 2, y + 2, cell - 4, cell - 4);
          const n = this._adjCount(r, c);
          if (n > 0) {
            g.fillStyle = '#F8FAFC';
            g.font = 'bold 18px sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(String(n), x + cell / 2, y + cell / 2);
          }
        } else {
          g.fillStyle = '#64748B';
          g.fillRect(x + 2, y + 2, cell - 4, cell - 4);
        }
      }
    }
  }
}

// ============================================================================
// 15. 컬러 플러드 영토전 (8x8)
// ============================================================================
export class ColorFloodGame extends BaseGame {
  init() {
    this.palette = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#A855F7'];
    this.board = Array.from({ length: 8 }, () =>
      Array.from({ length: 8 }, () => randInt(0, 4, this.rng))
    );
    if (this.board[0][0] === this.board[7][7]) {
      this.board[7][7] = (this.board[0][0] + 1) % 5;
    }
    this.owner = Array.from({ length: 8 }, () => new Array(8).fill(0));
    this.owner[0][0] = 1;
    this.owner[7][7] = 2;
    this.turn = 'host';
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.createCanvas(360, 360);
    const canvas = this.canvas;
    this.stage.innerHTML = '';
    this.stage.appendChild(canvas);
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this._recalc();
    this.render();
  }

  _chooseColor(colorIdx, slot) {
    if (slot !== this.turn || this.finished) return false;
    const val = slot === 'host' ? 1 : 2;
    const oppColor = this.board[slot === 'host' ? 7 : 0][slot === 'host' ? 7 : 0];
    const myColor = this.board[slot === 'host' ? 0 : 7][slot === 'host' ? 0 : 7];
    if (colorIdx === oppColor || colorIdx === myColor) return false;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (this.owner[r][c] === val) this.board[r][c] = colorIdx;
    }
    // Flood-fill absorb adjacent neutral cells of colorIdx
    let changed = true;
    while (changed) {
      changed = false;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        if (this.owner[r][c] === val) {
          for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.owner[nr][nc] === 0 && this.board[nr][nc] === colorIdx) {
              this.owner[nr][nc] = val;
              changed = true;
            }
          }
        }
      }
    }
    sound.play('place');
    this._recalc();
    if (this.scores.host >= 33 || this.scores.guest >= 33 || this.scores.host + this.scores.guest === 64) {
      this.render();
      const winnerSlot = this.scores.host === this.scores.guest ? null : this.scores.host > this.scores.guest ? 'host' : 'guest';
      this.finishGame({ winnerSlot, reason: `영토 ${this.scores.host} : ${this.scores.guest}` });
      return true;
    }
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
    return true;
  }

  _recalc() {
    let h = 0, gu = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (this.owner[r][c] === 1) h++;
      else if (this.owner[r][c] === 2) gu++;
    }
    this.scores.host = h;
    this.scores.guest = gu;
    this.updateHudScores();
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · ${h} vs ${gu}`);
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'color') this._chooseColor(evt.colorIdx, evt.slot);
  }

  render() {
    const g = this.g;
    if (g) {
      const cell = this.width / 8;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        g.fillStyle = this.palette[this.board[r][c]];
        g.fillRect(c * cell, r * cell, cell - 1, cell - 1);
      }
    }
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const row = document.createElement('div');
    row.className = 'choice-grid';
    const cH = this.board[0][0], cG = this.board[7][7];
    this.palette.forEach((hex, idx) => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.style.background = hex;
      btn.style.color = '#FFF';
      btn.textContent = idx === cH ? 'P1' : idx === cG ? 'P2' : '선택';
      btn.disabled = this.turn !== this.mySlot || idx === cH || idx === cG || this.finished;
      this.on(btn, 'click', () => {
        if (this._chooseColor(idx, this.mySlot)) {
          this.sendGameEvent('color', { colorIdx: idx, slot: this.mySlot });
        }
      });
      row.appendChild(btn);
    });
    this.panel.appendChild(row);
  }
}

// ============================================================================
// 16. 만칼라
// ============================================================================
export class MancalaGame extends BaseGame {
  init() {
    // 0..5: host pits, 6: host store, 7..12: guest pits, 13: guest store
    this.pits = [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0];
    this.turn = 'host';
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
  }

  _sow(idx, slot) {
    if (slot !== this.turn || this.finished) return false;
    const isH = slot === 'host';
    if (isH && (idx < 0 || idx > 5)) return false;
    if (!isH && (idx < 7 || idx > 12)) return false;
    let stones = this.pits[idx];
    if (stones <= 0) return false;
    this.pits[idx] = 0;
    let pos = idx;
    const oppStore = isH ? 13 : 6;
    while (stones > 0) {
      pos = (pos + 1) % 14;
      if (pos === oppStore) continue;
      this.pits[pos]++;
      stones--;
    }
    const myStore = isH ? 6 : 13;
    // Capture
    if (this.pits[pos] === 1 && ((isH && pos >= 0 && pos <= 5) || (!isH && pos >= 7 && pos <= 12))) {
      const opp = 12 - pos;
      if (this.pits[opp] > 0) {
        this.pits[myStore] += this.pits[opp] + 1;
        this.pits[opp] = 0;
        this.pits[pos] = 0;
      }
    }
    sound.play('place');
    this.scores.host = this.pits[6];
    this.scores.guest = this.pits[13];
    this.updateHudScores();

    const hEmpty = this.pits.slice(0, 6).every((x) => x === 0);
    const gEmpty = this.pits.slice(7, 13).every((x) => x === 0);
    if (hEmpty || gEmpty) {
      for (let i = 0; i < 6; i++) { this.pits[6] += this.pits[i]; this.pits[i] = 0; }
      for (let i = 7; i < 13; i++) { this.pits[13] += this.pits[i]; this.pits[i] = 0; }
      this.scores.host = this.pits[6];
      this.scores.guest = this.pits[13];
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: this.pits[6] === this.pits[13] ? null : this.pits[6] > this.pits[13] ? 'host' : 'guest', reason: `${this.pits[6]} : ${this.pits[13]}` });
      return true;
    }

    if (pos !== myStore) {
      this.turn = isH ? 'guest' : 'host';
    }
    this.setBanner(`${this.getPlayerName(this.turn)} 차례${pos === myStore ? ' (보너스 턴!)' : ''}`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'sow') this._sow(evt.idx, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const info = document.createElement('div');
    info.className = 'hud-sub';
    info.textContent = `호스트 저장소: ${this.pits[6]} · 게스트 저장소: ${this.pits[13]}`;
    this.panel.appendChild(info);

    const makeRow = (indices, label, clickable) => {
      const wrap = document.createElement('div');
      wrap.className = 'choice-grid';
      indices.forEach((idx) => {
        const b = document.createElement('button');
        b.className = 'choice-btn';
        b.textContent = `${label} (${this.pits[idx]})`;
        b.disabled = !clickable || this.pits[idx] === 0 || this.finished;
        this.on(b, 'click', () => {
          if (this._sow(idx, this.mySlot)) this.sendGameEvent('sow', { idx, slot: this.mySlot });
        });
        wrap.appendChild(b);
      });
      return wrap;
    };
    this.panel.appendChild(makeRow([12, 11, 10, 9, 8, 7], 'P2', this.turn === 'guest' && this.mySlot === 'guest'));
    this.panel.appendChild(makeRow([0, 1, 2, 3, 4, 5], 'P1', this.turn === 'host' && this.mySlot === 'host'));
  }
}

// ============================================================================
// 17. 님(Nim) 돌 게임
// ============================================================================
export class NimGame extends BaseGame {
  init() {
    this.heaps = [1, 3, 5, 7];
    this.turn = 'host';
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 마지막 돌을 집으면 승리`);
    this.render();
  }

  _take(heapIdx, count, slot) {
    if (slot !== this.turn || this.finished) return false;
    if (!(this.heaps[heapIdx] >= count) || count < 1) return false;
    this.heaps[heapIdx] -= count;
    sound.play('place');
    if (this.heaps.every((h) => h === 0)) {
      this.scores[slot] = 1;
      this.updateHudScores();
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '마지막 돌 획득!' });
      return true;
    }
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.setBanner(`${this.getPlayerName(this.turn)} 차례`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'take') this._take(evt.heapIdx, evt.count, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    this.heaps.forEach((cnt, idx) => {
      const row = document.createElement('div');
      row.className = 'result-row';
      const label = document.createElement('span');
      label.textContent = `${idx + 1}번 더미: ${'🪨'.repeat(cnt) || '비어 있음'} (${cnt})`;
      row.appendChild(label);
      const btns = document.createElement('div');
      btns.style.display = 'flex';
      btns.style.gap = '6px';
      [1, 2, 3].forEach((n) => {
        const b = document.createElement('button');
        b.className = 'btn btn-secondary';
        b.textContent = `-${n}`;
        b.disabled = this.turn !== this.mySlot || cnt < n || this.finished;
        this.on(b, 'click', () => {
          if (this._take(idx, n, this.mySlot)) this.sendGameEvent('take', { heapIdx: idx, count: n, slot: this.mySlot });
        });
        btns.appendChild(b);
      });
      row.appendChild(btns);
      this.panel.appendChild(row);
    });
  }
}

// ============================================================================
// 18. 야추 다이스 (2인 / 3인 / 4인 겸용 가능)
// ============================================================================
export class YahtzeeDiceGame extends BaseGame {
  init() {
    this.cats = [
      { id: 'ones', name: '1 합계', calc: (d) => d.filter((x) => x === 1).length * 1 },
      { id: 'sixes', name: '6 합계', calc: (d) => d.filter((x) => x === 6).length * 6 },
      { id: 'choice', name: '초이스', calc: (d) => d.reduce((a, b) => a + b, 0) },
      { id: 'four', name: '포카드 (+15)', calc: (d) => this._hasN(d, 4) ? d.reduce((a, b) => a + b, 0) + 15 : 0 },
      { id: 'full', name: '풀하우스 (25)', calc: (d) => this._isFull(d) ? 25 : 0 },
      { id: 'yacht', name: '야추 (50)', calc: (d) => this._hasN(d, 5) ? 50 : 0 }
    ];
    this.sheets = {};
    for (const s of this.players) this.sheets[s] = {};
    this.turnIdx = 0;
    this.dice = [1, 2, 3, 4, 5];
    this.held = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  _hasN(d, n) {
    const counts = {};
    for (const v of d) counts[v] = (counts[v] || 0) + 1;
    return Object.values(counts).some((c) => c >= n);
  }

  _isFull(d) {
    const vals = Object.values(d.reduce((a, v) => ((a[v] = (a[v] || 0) + 1), a), {}));
    return vals.includes(3) && vals.includes(2);
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례 · 주사위를 굴리세요`);
    this.render();
  }

  _roll(dice) {
    this.dice = dice;
    this.rollsLeft = Math.max(0, this.rollsLeft - 1);
    sound.play('click');
    this.render();
  }

  _pickCategory(catId, slot) {
    if (slot !== this.players[this.turnIdx] || this.finished) return false;
    if (this.rollsLeft === 3 || this.sheets[slot][catId] != null) return false;
    const cat = this.cats.find((c) => c.id === catId);
    const pts = cat ? cat.calc(this.dice) : 0;
    this.sheets[slot][catId] = pts;
    this.scores[slot] = Object.values(this.sheets[slot]).reduce((a, b) => a + b, 0);
    this.updateHudScores();
    sound.play('score');

    const maxTurns = this.players.length >= 3 ? 4 : 6;
    const allDone = this.players.every((s) => Object.keys(this.sheets[s]).length >= maxTurns);
    if (allDone) {
      this.render();
      this.finishByScore('야추 족보 완주');
      return true;
    }
    this.turnIdx = (this.turnIdx + 1) % this.players.length;
    this.rollsLeft = 3;
    this.held = [false, false, false, false, false];
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (!evt || (evt.fromSlot && evt.fromSlot !== this.players[this.turnIdx])) return;
    if (evt.actionType === 'roll') this._roll(evt.dice);
    else if (evt.actionType === 'hold') { this.held = evt.held; this.render(); }
    else if (evt.actionType === 'pick') this._pickCategory(evt.catId, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const isMine = this.players[this.turnIdx] === this.mySlot && !this.finished;
    const diceRow = document.createElement('div');
    diceRow.className = 'choice-grid';
    this.dice.forEach((v, i) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = `${v}${this.held[i] ? ' 🔒' : ''}`;
      b.disabled = !isMine || this.rollsLeft === 3;
      this.on(b, 'click', () => {
        this.held[i] = !this.held[i];
        this.sendGameEvent('hold', { held: this.held });
        this.render();
      });
      diceRow.appendChild(b);
    });
    this.panel.appendChild(diceRow);

    const rollBtn = document.createElement('button');
    rollBtn.className = 'btn btn-primary';
    rollBtn.textContent = `주사위 굴리기 (남은 횟수 ${this.rollsLeft})`;
    rollBtn.disabled = !isMine || this.rollsLeft <= 0;
    this.on(rollBtn, 'click', () => {
      const next = this.dice.map((d, i) => (this.held[i] ? d : randInt(1, 6)));
      this._roll(next);
      this.sendGameEvent('roll', { dice: next });
    });
    this.panel.appendChild(rollBtn);

    const catGrid = document.createElement('div');
    catGrid.className = 'choice-grid';
    this.cats.forEach((c) => {
      const used = this.sheets[this.mySlot]?.[c.id] != null;
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = used ? `${c.name}: ${this.sheets[this.mySlot][c.id]}점` : `${c.name} (+${c.calc(this.dice)})`;
      b.disabled = !isMine || used || this.rollsLeft === 3;
      this.on(b, 'click', () => {
        if (this._pickCategory(c.id, this.mySlot)) {
          this.sendGameEvent('pick', { catId: c.id, slot: this.mySlot });
        }
      });
      catGrid.appendChild(b);
    });
    this.panel.appendChild(catGrid);
  }
}

// ============================================================================
// 19. 3x3 슬라이딩 퍼즐 (동일 시드 8-퍼즐 레이스)
// ============================================================================
export class SlidingPuzzleGame extends BaseGame {
  init() {
    this.tiles = [1, 2, 3, 4, 5, 6, 7, 8, 0];
    let empty = 8;
    for (let i = 0; i < 45; i++) {
      const r = Math.floor(empty / 3), c = empty % 3;
      const nbrs = [];
      if (r > 0) nbrs.push(empty - 3);
      if (r < 2) nbrs.push(empty + 3);
      if (c > 0) nbrs.push(empty - 1);
      if (c < 2) nbrs.push(empty + 1);
      const pick = nbrs[Math.floor(this.rng() * nbrs.length)];
      [this.tiles[empty], this.tiles[pick]] = [this.tiles[pick], this.tiles[empty]];
      empty = pick;
    }
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('1~8 순서대로 퍼즐을 먼저 완성하세요!');
    this.render();
  }

  _progress() {
    let ok = 0;
    for (let i = 0; i < 8; i++) if (this.tiles[i] === i + 1) ok++;
    return ok;
  }

  _clickTile(idx) {
    if (this.finished) return;
    const empty = this.tiles.indexOf(0);
    const r1 = Math.floor(idx / 3), c1 = idx % 3;
    const r2 = Math.floor(empty / 3), c2 = empty % 3;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
    [this.tiles[idx], this.tiles[empty]] = [this.tiles[empty], this.tiles[idx]];
    sound.play('click');
    const prog = this._progress();
    this.scores[this.mySlot] = prog;
    this.updateHudScores();
    this.sendGameEvent('prog', { slot: this.mySlot, prog });
    this.render();
    if (prog === 8 && this.tiles[8] === 0) {
      this.sendGameEvent('solved', { slot: this.mySlot });
      this.finishGame({ winnerSlot: this.mySlot, reason: '8-퍼즐 가장 먼저 완성!' });
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'prog') {
      this.scores[evt.slot] = evt.prog;
      this.updateHudScores();
    } else if (evt.actionType === 'solved') {
      this.finishGame({ winnerSlot: evt.slot, reason: '상대가 먼저 퍼즐을 완성했습니다' });
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(3, 88px)';
    grid.style.gap = '8px';
    grid.style.justifyContent = 'center';
    this.tiles.forEach((val, idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.style.height = '88px';
      b.style.fontSize = '1.5rem';
      b.textContent = val === 0 ? '' : String(val);
      if (val === 0) b.style.opacity = '0.2';
      this.on(b, 'click', () => this._clickTile(idx));
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 20. 도블 스피드 짝찾기 (공통 심볼 7점 선승)
// ============================================================================
export class DobbleMatchGame extends BaseGame {
  init() {
    this.symbols = ['🍎', '⚡', '🔥', '💎', '🌙', '⭐', '🍀', '🎯', '🚀', '🎵', '🐱', '🦊', '🌈'];
    this.round = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this._genRound();
  }

  _genRound() {
    const pool = shuffle(this.symbols, this.rng);
    this.target = pool[0];
    this.cardA = shuffle([this.target, ...pool.slice(1, 5)], this.rng);
    this.cardB = shuffle([this.target, ...pool.slice(5, 9)], this.rng);
  }

  start() {
    this.started = true;
    this.setBanner('두 카드에 공통으로 있는 심볼 1개를 먼저 누르세요! (7점 선승)');
    this.render();
  }

  currentQ() { return this.round; }

  applyAward(slot) {
    if (this.finished) return;
    this.scores[slot] = (this.scores[slot] || 0) + 1;
    this.updateHudScores();
    sound.play('score');
    if (this.scores[slot] >= 7) {
      this.render();
      this.finishGame({ winnerSlot: slot, reason: '도블 7점 선취' });
      return;
    }
    this.round++;
    this._genRound();
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt) this.handleClaimEvent(evt);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const cardsWrap = document.createElement('div');
    cardsWrap.style.display = 'grid';
    cardsWrap.style.gridTemplateColumns = '1fr 1fr';
    cardsWrap.style.gap = '12px';

    [this.cardA, this.cardB].forEach((card) => {
      const box = document.createElement('div');
      box.className = 'choice-grid';
      box.style.padding = '14px';
      box.style.borderRadius = '16px';
      box.style.border = '1px solid var(--border-strong)';
      card.forEach((sym) => {
        const b = document.createElement('button');
        b.className = 'choice-btn';
        b.style.fontSize = '1.6rem';
        b.textContent = sym;
        this.on(b, 'click', () => {
          if (this.finished) return;
          if (sym === this.target) {
            this.claimPoint(this.round);
          } else {
            sound.play('hit');
            showToast('공통 심볼이 아닙니다!', 'error');
          }
        });
        box.appendChild(b);
      });
      cardsWrap.appendChild(box);
    });
    this.panel.appendChild(cardsWrap);
  }
}

// ============================================================================
// 21. 네온 미로 탈출 (동일 랜덤 미로 선탈출)
// ============================================================================
export class NeonMazeGame extends BaseGame {
  init() {
    this.cols = 11;
    this.rows = 11;
    this.maze = this._genMaze(11, 11);
    this.pos = { host: { r: 1, c: 1 }, guest: { r: 1, c: 1 } };
    this.goal = { r: 9, c: 9 };
    this.createCanvas(440, 440);
    this._bindControls();
  }

  _genMaze(rows, cols) {
    const grid = Array.from({ length: rows }, () => new Array(cols).fill(1));
    const carve = (r, c) => {
      grid[r][c] = 0;
      const dirs = shuffle([[-2, 0], [2, 0], [0, -2], [0, 2]], this.rng);
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr > 0 && nr < rows - 1 && nc > 0 && nc < cols - 1 && grid[nr][nc] === 1) {
          grid[r + dr / 2][c + dc / 2] = 0;
          carve(nr, nc);
        }
      }
    };
    carve(1, 1);
    grid[9][9] = 0;
    return grid;
  }

  _bindControls() {
    const move = (dr, dc) => {
      if (this.finished || !this.started) return;
      const p = this.pos[this.mySlot];
      const nr = p.r + dr, nc = p.c + dc;
      if (this.maze[nr]?.[nc] === 0) {
        p.r = nr; p.c = nc;
        sound.play('click');
        this.sendGameEvent('pos', { slot: this.mySlot, r: nr, c: nc });
        this.render();
        if (nr === this.goal.r && nc === this.goal.c) {
          this.scores[this.mySlot] = 1;
          this.updateHudScores();
          this.finishGame({ winnerSlot: this.mySlot, reason: '미로 최단 탈출!' });
        }
      }
    };
    this.onKey('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); move(-1, 0); }
      else if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); move(1, 0); }
      else if (e.key === 'ArrowLeft' || e.key === 'a') { e.preventDefault(); move(0, -1); }
      else if (e.key === 'ArrowRight' || e.key === 'd') { e.preventDefault(); move(0, 1); }
    });
    const pad = document.createElement('div');
    pad.className = 'touch-pad';
    [['↑', -1, 0], ['↓', 1, 0], ['←', 0, -1], ['→', 0, 1]].forEach(([lbl, dr, dc]) => {
      const b = document.createElement('button');
      b.className = 'pad-btn';
      b.textContent = lbl;
      this.on(b, 'click', () => move(dr, dc));
      pad.appendChild(b);
    });
    this.stage.appendChild(pad);
  }

  start() {
    this.started = true;
    this.setBanner('방향키 또는 WASD로 우측 하단 출구까지 먼저 탈출하세요');
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'pos' && this.pos[evt.slot]) {
      this.pos[evt.slot] = { r: evt.r, c: evt.c };
      this.render();
      if (evt.r === this.goal.r && evt.c === this.goal.c) {
        this.scores[evt.slot] = 1;
        this.updateHudScores();
        this.finishGame({ winnerSlot: evt.slot, reason: '상대가 먼저 탈출했습니다' });
      }
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cell = this.width / this.cols;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      if (this.maze[r][c] === 1) {
        g.fillStyle = '#334155';
        g.fillRect(c * cell, r * cell, cell, cell);
      }
    }
    g.fillStyle = '#10B981';
    g.fillRect(this.goal.c * cell + 6, this.goal.r * cell + 6, cell - 12, cell - 12);
    for (const s of this.players) {
      const p = this.pos[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath();
      g.arc(p.c * cell + cell / 2, p.r * cell + cell / 2, cell * 0.32, 0, Math.PI * 2);
      g.fill();
    }
  }
}

// ============================================================================
// 22. 끝말잇기 서바이벌
// ============================================================================
export class WordChainGame extends BaseGame {
  init() {
    const starts = ['사과', '바나나', '고양이', '우주', '컴퓨터', '자전거'];
    this.currentWord = starts[Math.floor(this.rng() * starts.length)];
    this.used = new Set([this.currentWord]);
    this.turn = 'host';
    this.timeLeft = 10;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setInterval(() => {
      if (this.finished || !this.started) return;
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 남은 시간 ${this.timeLeft}초`);
      if (this.timeLeft === 0 && this.turn === this.mySlot) {
        const opp = this.mySlot === 'host' ? 'guest' : 'host';
        this.sendGameEvent('timeout', { winnerSlot: opp });
        this.finishGame({ winnerSlot: opp, reason: '끝말잇기 시간 초과' });
      }
    }, 1000);
    this.render();
  }

  _submitWord(word, slot) {
    if (slot !== this.turn || this.finished) return false;
    const lastChar = this.currentWord.slice(-1);
    if (word.length < 2 || word[0] !== lastChar || this.used.has(word)) return false;
    this.used.add(word);
    this.currentWord = word;
    this.scores[slot] = (this.scores[slot] || 0) + 1;
    this.updateHudScores();
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.timeLeft = 10;
    sound.play('score');
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'word') this._submitWord(evt.word, evt.slot);
    else if (evt.actionType === 'timeout') {
      this.finishGame({ winnerSlot: evt.fromSlot === 'host' ? 'guest' : 'host', reason: '끝말잇기 시간 초과' });
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const prompt = document.createElement('div');
    prompt.style.fontSize = '1.8rem';
    prompt.style.fontWeight = '700';
    prompt.style.textAlign = 'center';
    prompt.textContent = `${this.currentWord} → '${this.currentWord.slice(-1)}'`;
    this.panel.appendChild(prompt);

    if (this.turn === this.mySlot && !this.finished) {
      const form = document.createElement('div');
      form.className = 'chat-form';
      const inp = document.createElement('input');
      inp.className = 'input';
      inp.placeholder = `'${this.currentWord.slice(-1)}'로 시작하는 2글자 이상 단어`;
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.textContent = '전송';
      const send = () => {
        const w = inp.value.trim();
        if (!this._submitWord(w, this.mySlot)) {
          showToast('조건에 맞는 새 단어를 입력하세요.', 'error');
          return;
        }
        this.sendGameEvent('word', { word: w, slot: this.mySlot });
      };
      this.on(btn, 'click', send);
      this.on(inp, 'keydown', (e) => { if (e.key === 'Enter') send(); });
      form.appendChild(inp);
      form.appendChild(btn);
      this.panel.appendChild(form);
    }
  }
}

// ============================================================================
// 23. 21 블랙잭 심리전 (2/3/4인 공용)
// ============================================================================
export class Blackjack21Game extends BaseGame {
  init() {
    this.hands = {};
    this.stood = {};
    this.round = 1;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this._deal();
  }

  _deal() {
    const vals = [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10, 11];
    // 카드는 사람마다 따로 섞어 둔다. (누가 먼저 눌렀는지에 따라 패가 달라지지 않게)
    this.decks = {};
    this.hands = {};
    this.stood = {};
    for (const s of this.players) {
      this.decks[s] = shuffle([...vals, ...vals, ...vals, ...vals], createRng(`${this.seed}_${this.round}_${s}`));
      this.hands[s] = [this.decks[s].pop(), this.decks[s].pop()];
      this.stood[s] = this._sum(this.hands[s]) >= 21;
    }
  }

  _sum(cards) {
    let total = cards.reduce((a, b) => a + b, 0);
    let aces = cards.filter((x) => x === 11).length;
    while (total > 21 && aces-- > 0) total -= 10;
    return total;
  }

  start() {
    this.started = true;
    this.setBanner(`라운드 ${this.round}/3 · 21에 가깝게 맞추세요`);
    this._checkRoundEnd();
    this.render();
  }

  _hit(slot) {
    if (this.stood[slot] || this.finished) return;
    this.hands[slot].push(this.decks[slot].pop());
    sound.play('click');
    if (this._sum(this.hands[slot]) >= 21) {
      this.stood[slot] = true;
    }
    this._checkRoundEnd();
    this.render();
  }

  _stand(slot) {
    if (this.stood[slot] || this.finished) return;
    this.stood[slot] = true;
    sound.play('place');
    this._checkRoundEnd();
    this.render();
  }

  _checkRoundEnd() {
    if (!this.players.every((s) => this.stood[s])) return;
    let bestVal = -1;
    let winners = [];
    for (const s of this.players) {
      const val = this._sum(this.hands[s]);
      if (val <= 21) {
        if (val > bestVal) { bestVal = val; winners = [s]; }
        else if (val === bestVal) winners.push(s);
      }
    }
    for (const w of winners) this.scores[w] = (this.scores[w] || 0) + 1;
    this.updateHudScores();
    if (this.round >= 3) {
      this.finishByScore('블랙잭 3라운드 종료');
    } else {
      this.round++;
      this._deal();
      this.setBanner(`라운드 ${this.round}/3 시작!`);
      this._checkRoundEnd(); // 모두 처음부터 21이면 바로 다음으로
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'hit') this._hit(evt.slot);
    else if (evt.actionType === 'stand') this._stand(evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const mine = this.hands[this.mySlot] || [];
    const total = this._sum(mine);
    const cardBox = document.createElement('div');
    cardBox.className = 'result-row';
    cardBox.innerHTML = `<strong>내 패: [${mine.join(', ')}]</strong><span>합계: ${total}${total > 21 ? ' (버스트!)' : ''}</span>`;
    this.panel.appendChild(cardBox);

    const actions = document.createElement('div');
    actions.className = 'choice-grid';
    const hitBtn = document.createElement('button');
    hitBtn.className = 'choice-btn';
    hitBtn.textContent = '카드 받기 (Hit)';
    hitBtn.disabled = this.stood[this.mySlot] || this.finished;
    this.on(hitBtn, 'click', () => {
      this._hit(this.mySlot);
      this.sendGameEvent('hit', { slot: this.mySlot });
    });

    const standBtn = document.createElement('button');
    standBtn.className = 'choice-btn';
    standBtn.textContent = '멈추기 (Stand)';
    standBtn.disabled = this.stood[this.mySlot] || this.finished;
    this.on(standBtn, 'click', () => {
      this._stand(this.mySlot);
      this.sendGameEvent('stand', { slot: this.mySlot });
    });

    actions.appendChild(hitBtn);
    actions.appendChild(standBtn);
    this.panel.appendChild(actions);
  }
}

// ============================================================================
// 24. 블러프 하이로우 카드 (5라운드 더블 배팅)
// ============================================================================
export class BluffHiLoGame extends BaseGame {
  init() {
    this.round = 1;
    this.picks = {};
    this.currCard = randInt(3, 11, this.rng);
    this.nextCard = randInt(1, 13, this.rng);
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`라운드 1/5 · 현재 카드 ${this.currCard}보다 높을지 낮을지 예측하세요`);
    this.render();
  }

  _pick(choice, mult, slot) {
    if (this.picks[slot] || this.finished) return;
    this.picks[slot] = { choice, mult };
    if (this.players.every((s) => this.picks[s])) {
      const actual = this.nextCard > this.currCard ? 'hi' : this.nextCard < this.currCard ? 'lo' : 'tie';
      for (const s of this.players) {
        const p = this.picks[s];
        if (actual === 'tie' || p.choice === actual) {
          this.scores[s] += p.mult;
        } else if (p.mult === 2) {
          this.scores[s] = Math.max(0, this.scores[s] - 1);
        }
      }
      this.updateHudScores();
      sound.play('score');
      if (this.round >= 5) {
        this.render();
        this.finishByScore('5라운드 하이로우 종료');
        return;
      }
      this.round++;
      this.currCard = this.nextCard;
      this.nextCard = randInt(1, 13, this.rng);
      this.picks = {};
      this.setBanner(`라운드 ${this.round}/5 · 기준 카드: ${this.currCard}`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'hilo') this._pick(evt.choice, evt.mult, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const card = document.createElement('div');
    card.style.fontSize = '2.4rem';
    card.style.fontWeight = '700';
    card.style.textAlign = 'center';
    card.textContent = `기준 카드: [ ${this.currCard} ] (1~13)`;
    this.panel.appendChild(card);

    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [
      ['hi', 1, 'HIGH (×1)'],
      ['lo', 1, 'LOW (×1)'],
      ['hi', 2, 'HIGH 더블 (×2)'],
      ['lo', 2, 'LOW 더블 (×2)']
    ].forEach(([ch, mult, lbl]) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = lbl;
      b.disabled = Boolean(this.picks[this.mySlot]) || this.finished;
      this.on(b, 'click', () => {
        this._pick(ch, mult, this.mySlot);
        this.sendGameEvent('hilo', { choice: ch, mult, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 25. 가위바위보 (5판 3선승 동시 공개)
// ============================================================================
export class RpsDuelGame extends BaseGame {
  init() {
    this.round = 1;
    this.choices = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('가위·바위·보를 선택하세요 (먼저 3승 시 승리)');
    this.render();
  }

  _choose(move, slot) {
    if (this.choices[slot] || this.finished) return;
    this.choices[slot] = move;
    if (this.choices.host && this.choices.guest) {
      const a = this.choices.host, b = this.choices.guest;
      if (a !== b) {
        const hostWin = (a === 'rock' && b === 'scissors') || (a === 'paper' && b === 'rock') || (a === 'scissors' && b === 'paper');
        const w = hostWin ? 'host' : 'guest';
        this.scores[w]++;
        this.updateHudScores();
        sound.play('score');
        this.setBanner(`${a} vs ${b} → ${this.getPlayerName(w)} 승리!`);
        if (this.scores[w] >= 3) {
          this.render();
          this.finishGame({ winnerSlot: w, reason: '가위바위보 3선승!' });
          return;
        }
      } else {
        this.setBanner(`비김! (${a} vs ${b}) 다시 선택하세요`);
      }
      this.round++;
      this.choices = {};
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'rps') this._choose(evt.move, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [['scissors', '✌️ 가위'], ['rock', '✊ 바위'], ['paper', '🖐️ 보']].forEach(([m, lbl]) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.style.fontSize = '1.2rem';
      b.textContent = lbl;
      b.disabled = Boolean(this.choices[this.mySlot]) || this.finished;
      this.on(b, 'click', () => {
        this._choose(m, this.mySlot);
        this.sendGameEvent('rps', { move: m, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 26. 폭탄 돌리기 (2/3/4인 공용)
// ============================================================================
export class BombPassGame extends BaseGame {
  init() {
    this.holderIdx = 0;
    this.alive = [...this.players];
    this.fuse = 18;
    this.qn = 0; // 문제 번호
    this.question = this._makeQ();
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  /** 문제는 번호만 같으면 모든 사람에게 똑같이 나온다. */
  _makeQ() {
    const rng = createRng(`${this.seed}_q${this.qn}`);
    const a = randInt(3, 15, rng);
    const b = randInt(2, 12, rng);
    const ans = a + b;
    const opts = shuffle([ans, ans + 2, ans - 1, ans + 5], rng);
    return { text: `${a} + ${b} = ?`, ans, opts };
  }

  start() {
    this.started = true;
    this.setInterval(() => {
      if (this.finished) return;
      this.fuse = Math.max(0, this.fuse - 1);
      this._updateBanner();
      // 터졌는지는 방장이 정한다.
      if (this.fuse === 0 && this.isHost) {
        const loser = this.players[this.holderIdx];
        this.sendGameEvent('boom', { loser, qn: this.qn });
        this._boom(loser, this.qn);
      }
    }, 1000);
    this._updateBanner();
    this.render();
  }

  _updateBanner() {
    this.setBanner(`💣 폭탄 보유: ${this.getPlayerName(this.players[this.holderIdx])} · 폭발까지 ${this.fuse}초`);
  }

  _passFrom(slot) {
    let i = this.players.indexOf(slot);
    do {
      i = (i + 1) % this.players.length;
    } while (!this.alive.includes(this.players[i]));
    this.holderIdx = i;
  }

  _boom(loser, qn) {
    if (this.finished || !this.alive.includes(loser)) return;
    sound.play('hit');
    this.alive = this.alive.filter((s) => s !== loser);
    if (this.alive.length <= 1) {
      this.render();
      this.finishBySurvival(this.alive, [], `${this.getPlayerName(loser)} 폭탄 폭발!`);
      return;
    }
    showToast(`💥 ${this.getPlayerName(loser)} 탈락! 새 폭탄이 나왔습니다.`);
    this._passFrom(loser);
    this.qn = qn + 1000;
    this.question = this._makeQ();
    this.fuse = 15;
    this._updateBanner();
    this.render();
  }

  _defuse(opt, slot, qn) {
    if (this.finished || qn !== this.qn || this.players[this.holderIdx] !== slot) return;
    if (opt === this.question.ans) {
      sound.play('score');
      this._passFrom(slot);
      this.qn++;
      this.question = this._makeQ();
      this._updateBanner();
      this.render();
    } else {
      sound.play('hit');
      this.fuse = Math.max(1, this.fuse - 2);
      if (slot === this.mySlot) showToast('오답! 심지가 2초 줄어듭니다!', 'error');
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'defuse') this._defuse(evt.opt, evt.slot, evt.qn);
    else if (evt.actionType === 'boom') this._boom(evt.loser, evt.qn);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const isMine = this.players[this.holderIdx] === this.mySlot;
    const title = document.createElement('div');
    title.style.fontSize = '1.7rem';
    title.style.fontWeight = '700';
    title.style.textAlign = 'center';
    title.textContent = isMine ? `💣 해제 문제: ${this.question.text}` : `💣 ${this.getPlayerName(this.players[this.holderIdx])}님이 푸는 중...`;
    this.panel.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    this.question.opts.forEach((o) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = String(o);
      b.disabled = !isMine || this.finished;
      this.on(b, 'click', () => {
        const qn = this.qn;
        this._defuse(o, this.mySlot, qn);
        this.sendGameEvent('defuse', { opt: o, slot: this.mySlot, qn });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}
