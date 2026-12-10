/**
 * 3인·4인 두뇌·심리·퀴즈·빙고 파티 게임 20종
 */

import { BaseGame } from '../base-game.js';
import { randInt, shuffle } from '../../utils/rng.js';
import { sound } from '../../utils/sound.js';

// ============================================================================
// 1. 색깔 착시 퀴즈 (Stroop 3P/4P)
// ============================================================================
export class PartyStroopGame extends BaseGame {
  init() {
    this.colors = [
      { name: '빨강', hex: '#EF4444' },
      { name: '파랑', hex: '#3B82F6' },
      { name: '초록', hex: '#22C55E' },
      { name: '노랑', hex: '#EAB308' }
    ];
    this.round = 1;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this._gen();
  }

  _gen() {
    const wordIdx = Math.floor(this.rng() * 4);
    const inkIdx = (wordIdx + 1 + Math.floor(this.rng() * 3)) % 4;
    this.word = this.colors[wordIdx].name;
    this.ink = this.colors[inkIdx];
  }

  start() {
    this.started = true;
    this.setBanner('글자의 뜻이 아닌 실제 글자 색상을 가장 먼저 누르세요! (6라운드)');
    this.render();
  }

  _claim(name, slot) {
    if (this.finished || name !== this.ink.name) return;
    this.scores[slot] += 1;
    this.updateHudScores();
    sound.play('score');
    if (this.round >= 6) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '착시 퀴즈 종료' });
      return;
    }
    this.round++;
    this._gen();
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'ans') this._claim(evt.name, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const w = document.createElement('div');
    w.style.fontSize = '3rem';
    w.style.fontWeight = '800';
    w.style.textAlign = 'center';
    w.style.color = this.ink.hex;
    w.textContent = this.word;
    this.panel.appendChild(w);

    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    this.colors.forEach((c) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = c.name;
      this.on(b, 'click', () => {
        if (c.name === this.ink.name) {
          this._claim(c.name, this.mySlot);
          this.sendGameEvent('ans', { name: c.name, slot: this.mySlot });
        } else {
          sound.play('hit');
        }
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 2. 7.77초 눈감고 멈추기 (3P/4P)
// ============================================================================
export class PartyStop777Game extends BaseGame {
  init() {
    this.startAt = 0;
    this.stopped = {};
    this.diffs = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.startAt = performance.now();
    this.setBanner('3초 후 타이머가 숨겨집니다! 정확히 7.77초에 멈추세요.');
    this.setInterval(() => {
      if (!this.finished && !this.stopped[this.mySlot]) this.render();
    }, 60);
    this.render();
  }

  _stop() {
    if (this.stopped[this.mySlot] || this.finished) return;
    const elapsed = (performance.now() - this.startAt) / 1000;
    const diff = Math.abs(7.77 - elapsed);
    this.stopped[this.mySlot] = elapsed;
    this.diffs[this.mySlot] = diff;
    this.scores[this.mySlot] = Math.max(0, Math.round(1000 - diff * 200));
    this.updateHudScores();
    sound.play('score');
    this.sendGameEvent('stop', { slot: this.mySlot, elapsed, diff, score: this.scores[this.mySlot] });
    this.render();
    this._checkDone();
  }

  _checkDone() {
    if (this.players.every((s) => this.stopped[s] != null)) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: `우승 기록 ${this.stopped[sorted[0]].toFixed(2)}초` });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'stop') {
      this.stopped[evt.slot] = evt.elapsed;
      this.diffs[evt.slot] = evt.diff;
      this.scores[evt.slot] = evt.score;
      this.updateHudScores();
      this._checkDone();
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const el = (performance.now() - this.startAt) / 1000;
    const disp = document.createElement('div');
    disp.style.fontSize = '2.4rem';
    disp.style.fontFamily = 'var(--font-mono)';
    disp.style.textAlign = 'center';
    disp.textContent = this.stopped[this.mySlot] != null
      ? `${this.stopped[this.mySlot].toFixed(2)}초`
      : el < 3.0 ? `${el.toFixed(2)}초` : '?.??초';
    this.panel.appendChild(disp);

    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = this.stopped[this.mySlot] != null ? '기록 완료! 대기 중...' : '7.77초 멈추기!';
    b.disabled = this.stopped[this.mySlot] != null || this.finished;
    this.on(b, 'click', () => this._stop());
    this.panel.appendChild(b);
  }
}

// ============================================================================
// 3. 3인 뒤집기 심리전 / 4인 소수결 심리전 (공용 소수파 득점)
// ============================================================================
export class PartyMinorityGame extends BaseGame {
  init() {
    this.round = 1;
    this.picks = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('라운드 1/4 · 더 적은 인원이 고른 선택지만 득점합니다!');
    this.render();
  }

  _pick(side, slot) {
    if (this.picks[slot] || this.finished) return;
    this.picks[slot] = side;
    if (this.players.every((s) => this.picks[s])) {
      const aList = this.players.filter((s) => this.picks[s] === 'A');
      const bList = this.players.filter((s) => this.picks[s] === 'B');
      if (aList.length > 0 && bList.length > 0 && aList.length !== bList.length) {
        const winners = aList.length < bList.length ? aList : bList;
        for (const w of winners) this.scores[w] += 2;
        this.updateHudScores();
        sound.play('score');
      }
      if (this.round >= 4) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '소수결 심리전 종료' });
        return;
      }
      this.round++;
      this.picks = {};
      this.setBanner(`라운드 ${this.round}/4 · 소수파를 노리세요!`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'pick') this._pick(evt.side, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    const labels = this.players.length === 3 ? ['앞면 (A)', '뒷면 (B)'] : ['진영 A', '진영 B'];
    ['A', 'B'].forEach((side, i) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = labels[i];
      b.disabled = Boolean(this.picks[this.mySlot]) || this.finished;
      this.on(b, 'click', () => {
        this._pick(side, this.mySlot);
        this.sendGameEvent('pick', { side, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 4. 보석 경매 심리전 (3P/4P)
// ============================================================================
export class PartyGemAuctionGame extends BaseGame {
  init() {
    this.round = 1;
    this.coins = {};
    this.bids = {};
    for (const s of this.players) this.coins[s] = 30;
    this.gemVal = randInt(5, 12, this.rng);
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`라운드 1/4 · 보석 가치 ${this.gemVal}점! 비밀 입찰가를 정하세요`);
    this.render();
  }

  _bid(amt, slot) {
    if (this.bids[slot] != null || this.finished) return;
    const valid = Math.max(0, Math.min(this.coins[slot], amt));
    this.bids[slot] = valid;
    if (this.players.every((s) => this.bids[s] != null)) {
      let best = -1, winner = null;
      for (const s of this.players) {
        this.coins[s] -= this.bids[s];
        if (this.bids[s] > best) { best = this.bids[s]; winner = s; }
      }
      if (winner) {
        this.scores[winner] += this.gemVal;
        this.updateHudScores();
        sound.play('score');
      }
      if (this.round >= 4) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '보석 경매 종료' });
        return;
      }
      this.round++;
      this.gemVal = randInt(5, 14, this.rng);
      this.bids = {};
      this.setBanner(`라운드 ${this.round}/4 · 보석 가치 ${this.gemVal}점`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'bid') this._bid(evt.amt, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const info = document.createElement('div');
    info.className = 'hud-sub';
    info.textContent = `남은 입찰 코인: ${this.coins[this.mySlot]} · 이번 보석 가치: 💎 ${this.gemVal}점`;
    this.panel.appendChild(info);

    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [0, 3, 6, 10, 15].forEach((amt) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = `${amt} 코인`;
      b.disabled = this.bids[this.mySlot] != null || this.coins[this.mySlot] < amt || this.finished;
      this.on(b, 'click', () => {
        this._bid(amt, this.mySlot);
        this.sendGameEvent('bid', { amt, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 5. 확장 4목 빙고 (3인 사목 빙고 9x7 / 4인 쿼드 커넥트 10x8)
// ============================================================================
export class PartyConnect4BingoGame extends BaseGame {
  init() {
    this.cols = this.players.length === 4 ? 10 : 9;
    this.rows = this.players.length === 4 ? 8 : 7;
    this.board = Array.from({ length: this.rows }, () => new Array(this.cols).fill(null));
    this.turnIdx = 0;
    this.createCanvas(500, 380);
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished || this.players[this.turnIdx] !== this.mySlot) return;
      const pt = this.getCanvasPoint(e);
      const col = Math.floor(pt.x / (this.width / this.cols));
      if (col >= 0 && col < this.cols && this._drop(col, this.mySlot)) {
        this.sendGameEvent('drop', { col, slot: this.mySlot });
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례`);
    this.render();
  }

  _drop(col, slot) {
    let tr = -1;
    for (let r = this.rows - 1; r >= 0; r--) {
      if (!this.board[r][col]) { tr = r; break; }
    }
    if (tr === -1) return false;
    this.board[tr][col] = slot;
    sound.play('place');
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      let cnt = 1;
      for (const s of [1, -1]) for (let k = 1; k < 4; k++) {
        const nr = tr + dr * k * s, nc = col + dc * k * s;
        if (this.board[nr]?.[nc] !== slot) break;
        cnt++;
      }
      if (cnt >= 4) {
        this.scores[slot] = 1;
        this.updateHudScores();
        this.render();
        this.finishGame({ winnerSlot: slot, reason: '4목 완성!' });
        return true;
      }
    }
    if (this.board[0].every(Boolean)) {
      this.render();
      this.finishGame({ winnerSlot: null, reason: '보드 가득 참 무승부' });
      return true;
    }
    this.turnIdx = (this.turnIdx + 1) % this.players.length;
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'drop') this._drop(evt.col, evt.slot);
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cw = this.width / this.cols, ch = this.height / this.rows;
    g.fillStyle = '#1E293B';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const s = this.board[r][c];
      g.fillStyle = s ? this.getPlayerColor(s) : '#0F172A';
      g.beginPath(); g.arc(c * cw + cw / 2, r * ch + ch / 2, Math.min(cw, ch) * 0.36, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 6. 유일한 최소 숫자 (3P/4P)
// ============================================================================
export class PartyUniqueLowestGame extends BaseGame {
  init() {
    this.maxNum = this.players.length === 4 ? 12 : 10;
    this.round = 1;
    this.picks = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`라운드 1/4 · 1~${this.maxNum} 중 겹치지 않는 가장 작은 숫자를 고르세요!`);
    this.render();
  }

  _pick(num, slot) {
    if (this.picks[slot] != null || this.finished) return;
    this.picks[slot] = num;
    if (this.players.every((s) => this.picks[s] != null)) {
      const counts = {};
      for (const s of this.players) counts[this.picks[s]] = (counts[this.picks[s]] || 0) + 1;
      let bestNum = Infinity, winner = null;
      for (const s of this.players) {
        const n = this.picks[s];
        if (counts[n] === 1 && n < bestNum) { bestNum = n; winner = s; }
      }
      if (winner) {
        this.scores[winner] += 1;
        this.updateHudScores();
        sound.play('score');
      }
      if (this.round >= 4) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '유일한 최소 숫자 종료' });
        return;
      }
      this.round++;
      this.picks = {};
      this.setBanner(`라운드 ${this.round}/4 · 직전 승자: ${winner ? `${this.getPlayerName(winner)} (${bestNum})` : '없음'}`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'num') this._pick(evt.num, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    for (let n = 1; n <= this.maxNum; n++) {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = String(n);
      b.disabled = this.picks[this.mySlot] != null || this.finished;
      this.on(b, 'click', () => {
        this._pick(n, this.mySlot);
        this.sendGameEvent('num', { num: n, slot: this.mySlot });
      });
      grid.appendChild(b);
    }
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 7. 패턴 기억 배틀 (3P/4P)
// ============================================================================
export class PartyPatternMemoryGame extends BaseGame {
  init() {
    this.seq = Array.from({ length: 6 }, () => randInt(0, 3, this.rng));
    this.step = 0;
    this.showing = true;
    this.flashIdx = -1;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('순서대로 반짝이는 타일을 외워 그대로 클릭하세요!');
    let i = 0;
    const playShow = () => {
      if (this.finished) return;
      if (i >= this.seq.length) {
        this.showing = false;
        this.flashIdx = -1;
        this.setBanner('이제 기억한 순서대로 6개를 누르세요!');
        this.render();
        return;
      }
      this.flashIdx = this.seq[i++];
      sound.play('click');
      this.render();
      this.setTimeout(() => {
        this.flashIdx = -1;
        this.render();
        this.setTimeout(playShow, 180);
      }, 420);
    };
    this.setTimeout(playShow, 300);
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'win') {
      this.scores[evt.slot] = 6;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.slot, reason: `${this.getPlayerName(evt.slot)} 패턴 완주!` });
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const colors = ['#EF4444', '#3B82F6', '#22C55E', '#F59E0B'];
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = '1fr 1fr';
    grid.style.gap = '12px';
    colors.forEach((hex, idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.style.height = '96px';
      b.style.background = hex;
      b.style.opacity = this.flashIdx === idx ? '1' : '0.45';
      b.style.color = '#FFF';
      b.textContent = String(idx + 1);
      b.disabled = this.showing || this.finished;
      this.on(b, 'click', () => {
        if (this.showing || this.finished) return;
        if (idx === this.seq[this.step]) {
          this.step++;
          this.scores[this.mySlot] = this.step;
          this.updateHudScores();
          sound.play('score');
          if (this.step >= this.seq.length) {
            this.sendGameEvent('win', { slot: this.mySlot });
            this.finishGame({ winnerSlot: this.mySlot, reason: '패턴 기억 1등!' });
          }
        } else {
          this.step = 0;
          this.scores[this.mySlot] = 0;
          sound.play('hit');
        }
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 8. 색깔 스피드 헌트 (3P)
// ============================================================================
export class PartyColorHuntGame extends BaseGame {
  init() {
    this.palette = [
      { name: '빨강', hex: '#EF4444' },
      { name: '파랑', hex: '#3B82F6' },
      { name: '초록', hex: '#22C55E' },
      { name: '노랑', hex: '#EAB308' },
      { name: '보라', hex: '#A855F7' },
      { name: '주황', hex: '#F97316' }
    ];
    this.round = 1;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this._gen();
  }

  _gen() {
    this.tiles = shuffle([...this.palette, ...this.palette], this.rng);
    this.target = this.palette[Math.floor(this.rng() * this.palette.length)];
  }

  start() {
    this.started = true;
    this.setBanner('제시된 색상 이름의 타일을 가장 먼저 찾으세요! (5라운드)');
    this.render();
  }

  _claim(name, slot) {
    if (this.finished || name !== this.target.name) return;
    this.scores[slot]++;
    this.updateHudScores();
    sound.play('score');
    if (this.round >= 5) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '색깔 헌트 종료' });
      return;
    }
    this.round++;
    this._gen();
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'hit') this._claim(evt.name, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const hdr = document.createElement('div');
    hdr.style.fontSize = '1.6rem';
    hdr.style.fontWeight = '700';
    hdr.style.textAlign = 'center';
    hdr.textContent = `찾을 색: ${this.target.name}`;
    this.panel.appendChild(hdr);

    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(4, 1fr)';
    grid.style.gap = '8px';
    this.tiles.forEach((t) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.style.background = t.hex;
      this.on(b, 'click', () => {
        if (t.name === this.target.name) {
          this._claim(t.name, this.mySlot);
          this.sendGameEvent('hit', { name: t.name, slot: this.mySlot });
        } else sound.play('hit');
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 9. 5x5 스피드 빙고 (3P/4P)
// ============================================================================
export class PartyBingo5x5Game extends BaseGame {
  init() {
    const nums = Array.from({ length: 25 }, (_, i) => i + 1);
    this.myBoard = shuffle(nums, createLocalSeed(this.seed, this.mySlot));
    this.marked = new Array(25).fill(false);
    this.called = new Set();
    this.drawOrder = shuffle(nums, this.rng);
    this.drawIdx = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this._callNext();
    this.setInterval(() => {
      if (!this.finished) this._callNext();
    }, 1800);
    this.render();
  }

  _callNext() {
    if (this.drawIdx >= this.drawOrder.length) return;
    const n = this.drawOrder[this.drawIdx++];
    this.called.add(n);
    this.setBanner(`호명 숫자: [ ${n} ] · 내 5×5 판에서 눌러 2줄 빙고를 완성하세요!`);
    this.render();
  }

  _countLines() {
    let lines = 0;
    for (let i = 0; i < 5; i++) {
      if ([0, 1, 2, 3, 4].every((j) => this.marked[i * 5 + j])) lines++;
      if ([0, 1, 2, 3, 4].every((j) => this.marked[j * 5 + i])) lines++;
    }
    if ([0, 6, 12, 18, 24].every((i) => this.marked[i])) lines++;
    if ([4, 8, 12, 16, 20].every((i) => this.marked[i])) lines++;
    return lines;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'bingo') {
      this.scores[evt.slot] = 2;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.slot, reason: `${this.getPlayerName(evt.slot)} 2줄 빙고!` });
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(5, 1fr)';
    grid.style.gap = '6px';
    this.myBoard.forEach((n, idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = this.marked[idx] ? '✓' : String(n);
      if (this.marked[idx]) b.style.borderColor = 'var(--el-3)';
      this.on(b, 'click', () => {
        if (this.finished || this.marked[idx] || !this.called.has(n)) return;
        this.marked[idx] = true;
        sound.play('score');
        const lines = this._countLines();
        this.scores[this.mySlot] = lines;
        this.updateHudScores();
        this.render();
        if (lines >= 2) {
          this.sendGameEvent('bingo', { slot: this.mySlot });
          this.finishGame({ winnerSlot: this.mySlot, reason: '2줄 빙고 완성!' });
        }
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

function createLocalSeed(seed, slot) {
  let h = 0;
  const s = `${seed}_${slot}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return () => {
    h = (h * 1664525 + 1013904223) >>> 0;
    return h / 4294967296;
  };
}

// ============================================================================
// 10. 주사위 배틀 (3P/4P) & 하이카드 심리전 (3P/4P) & 하이로우 예측 (4P)
// ============================================================================
export class PartyDiceBattleGame extends BaseGame {
  init() {
    this.round = 1;
    this.rolls = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('라운드 1/5 · 일반 또는 더블 주사위를 선택해 굴리세요');
    this.render();
  }

  _roll(mode, val, slot) {
    if (this.rolls[slot] != null || this.finished) return;
    this.rolls[slot] = val;
    this.scores[slot] += val;
    this.updateHudScores();
    sound.play('score');
    if (this.players.every((s) => this.rolls[s] != null)) {
      if (this.round >= 5) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '주사위 배틀 종료' });
        return;
      }
      this.round++;
      this.rolls = {};
      this.setBanner(`라운드 ${this.round}/5`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'roll') this._roll(evt.mode, evt.val, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [['safe', '안전 주사위 (3~6)'], ['risk', '도박 주사위 (1 or 10)']].forEach(([m, lbl]) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = lbl;
      b.disabled = this.rolls[this.mySlot] != null || this.finished;
      this.on(b, 'click', () => {
        const val = m === 'safe' ? randInt(3, 6) : (Math.random() < 0.45 ? 10 : 1);
        this._roll(m, val, this.mySlot);
        this.sendGameEvent('roll', { mode: m, val, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

export class PartyHighCardGame extends BaseGame {
  init() {
    this.round = 1;
    this.hand = [2, 5, 7, 9, 12];
    this.plays = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('라운드 1/5 · 손에 있는 카드 1장을 내어 최고 숫자로 승점을 얻으세요');
    this.render();
  }

  _play(card, slot) {
    if (this.plays[slot] != null || this.finished) return;
    this.plays[slot] = card;
    if (slot === this.mySlot) {
      const idx = this.hand.indexOf(card);
      if (idx >= 0) this.hand.splice(idx, 1);
    }
    if (this.players.every((s) => this.plays[s] != null)) {
      let best = -1, winner = null;
      for (const s of this.players) {
        if (this.plays[s] > best) { best = this.plays[s]; winner = s; }
      }
      if (winner) {
        this.scores[winner]++;
        this.updateHudScores();
        sound.play('score');
      }
      if (this.round >= 5) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '하이카드 심리전 종료' });
        return;
      }
      this.round++;
      this.plays = {};
      this.setBanner(`라운드 ${this.round}/5`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'card') this._play(evt.card, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    this.hand.forEach((c) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = `[ ${c} ]`;
      b.disabled = this.plays[this.mySlot] != null || this.finished;
      this.on(b, 'click', () => {
        this._play(c, this.mySlot);
        this.sendGameEvent('card', { card: c, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 11. 보물섬 발굴 (3P/4P) & 미스터리 박스 (3P/4P)
// ============================================================================
export class PartyTreasureDigGame extends BaseGame {
  init() {
    this.n = this.players.length === 4 ? 6 : 5;
    this.cells = Array.from({ length: this.n * this.n }, () => {
      const r = this.rng();
      return r < 0.2 ? -2 : r < 0.55 ? 3 : 1;
    });
    this.opened = new Array(this.n * this.n).fill(false);
    this.turnIdx = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례 · 보물을 발굴하세요`);
    this.render();
  }

  _dig(idx, slot) {
    if (this.opened[idx] || this.finished) return false;
    this.opened[idx] = true;
    const val = this.cells[idx];
    this.scores[slot] = Math.max(0, (this.scores[slot] || 0) + val);
    this.updateHudScores();
    sound.play(val > 0 ? 'score' : 'hit');
    const openedCount = this.opened.filter(Boolean).length;
    if (openedCount >= Math.min(16, this.cells.length)) {
      const sorted = this.computeRankings(null);
      this.render();
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '보물섬 발굴 종료' });
      return true;
    }
    this.turnIdx = (this.turnIdx + 1) % this.players.length;
    this.setBanner(`${this.getPlayerName(this.players[this.turnIdx])} 차례 (${val > 0 ? `+${val}점` : '함정 -2점'})`);
    this.render();
    return true;
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'dig') this._dig(evt.idx, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = `repeat(${this.n}, 1fr)`;
    grid.style.gap = '6px';
    this.cells.forEach((v, idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = this.opened[idx] ? (v === 3 ? '💎' : v === 1 ? '🪙' : '💣') : '🏝️';
      b.disabled = this.opened[idx] || this.players[this.turnIdx] !== this.mySlot || this.finished;
      this.on(b, 'click', () => {
        if (this._dig(idx, this.mySlot)) this.sendGameEvent('dig', { idx, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

export class PartyMysteryBoxGame extends BaseGame {
  init() {
    this.round = 1;
    this.picks = {};
    this.rewards = shuffle([10, 5, -3, 15], this.rng);
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('라운드 1/4 · 미스터리 박스 하나를 선택하세요!');
    this.render();
  }

  _pick(idx, slot) {
    if (this.picks[slot] != null || this.finished) return;
    this.picks[slot] = idx;
    this.scores[slot] = Math.max(0, (this.scores[slot] || 0) + this.rewards[idx]);
    this.updateHudScores();
    sound.play(this.rewards[idx] > 0 ? 'score' : 'hit');
    if (this.players.every((s) => this.picks[s] != null)) {
      if (this.round >= 4) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '미스터리 박스 종료' });
        return;
      }
      this.round++;
      this.picks = {};
      this.rewards = shuffle([12, 6, -4, 15], this.rng);
      this.setBanner(`라운드 ${this.round}/4`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'box') this._pick(evt.idx, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [0, 1, 2, 3].forEach((idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = `🎁 상자 ${idx + 1}`;
      b.disabled = this.picks[this.mySlot] != null || this.finished;
      this.on(b, 'click', () => {
        this._pick(idx, this.mySlot);
        this.sendGameEvent('box', { idx, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 12. 라이어 투표 · 나눔과 배신 · 숨은 이모지 · 순간 숫자 기억 · 초성 퀴즈
// ============================================================================
export class PartyLiarVoteGame extends BaseGame {
  init() {
    const words = ['사과', '지하철', '바다', '피자', '노트북', '겨울'];
    this.keyword = words[Math.floor(this.rng() * words.length)];
    this.liarSlot = this.players[Math.floor(this.rng() * this.players.length)];
    this.votes = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    const isLiar = this.mySlot === this.liarSlot;
    this.setBanner(isLiar ? '당신은 라이어입니다! 정체를 숨기고 투표하세요' : `비밀 제시어: [ ${this.keyword} ] · 라이어를 지목하세요`);
    this.render();
  }

  _vote(targetSlot, fromSlot) {
    if (this.votes[fromSlot] || this.finished) return;
    this.votes[fromSlot] = targetSlot;
    if (this.players.every((s) => this.votes[s])) {
      const tally = {};
      for (const t of Object.values(this.votes)) tally[t] = (tally[t] || 0) + 1;
      const caught = (tally[this.liarSlot] || 0) >= Math.ceil(this.players.length / 2);
      if (caught) {
        for (const s of this.players) if (s !== this.liarSlot) this.scores[s] = 1;
      } else {
        this.scores[this.liarSlot] = 2;
      }
      this.updateHudScores();
      const sorted = this.computeRankings(null);
      this.finishGame({
        winnerSlot: sorted[0],
        rankings: sorted,
        reason: caught ? `라이어(${this.getPlayerName(this.liarSlot)}) 검거!` : `라이어(${this.getPlayerName(this.liarSlot)}) 생존 성공!`
      });
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'vote') this._vote(evt.targetSlot, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const role = document.createElement('div');
    role.className = 'result-row';
    role.innerHTML = `<strong>${this.mySlot === this.liarSlot ? '🎭 당신은 라이어!' : `🔑 제시어: ${this.keyword}`}</strong><span>채팅/대화로 추리 후 투표</span>`;
    this.panel.appendChild(role);

    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    this.players.forEach((s) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = `${this.getPlayerName(s)} 지목`;
      b.disabled = Boolean(this.votes[this.mySlot]) || this.finished;
      this.on(b, 'click', () => {
        this._vote(s, this.mySlot);
        this.sendGameEvent('vote', { targetSlot: s, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

export class PartySplitStealGame extends BaseGame {
  init() {
    this.round = 1;
    this.picks = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('라운드 1/4 · 나눔(협력)과 배신(독식) 중 선택하세요');
    this.render();
  }

  _pick(choice, slot) {
    if (this.picks[slot] || this.finished) return;
    this.picks[slot] = choice;
    if (this.players.every((s) => this.picks[s])) {
      const stealers = this.players.filter((s) => this.picks[s] === 'steal');
      const sharers = this.players.filter((s) => this.picks[s] === 'split');
      if (stealers.length === 0) {
        for (const s of sharers) this.scores[s] += 6;
      } else if (stealers.length === 1) {
        this.scores[stealers[0]] += 12;
      } else {
        for (const s of sharers) this.scores[s] += 2;
      }
      this.updateHudScores();
      sound.play('score');
      if (this.round >= 4) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '나눔과 배신 종료' });
        return;
      }
      this.round++;
      this.picks = {};
      this.setBanner(`라운드 ${this.round}/4`);
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'ss') this._pick(evt.choice, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [['split', '🤝 나눔 (+6 / 안전)'], ['steal', '🗡️ 배신 (단독 시 +12)']].forEach(([c, lbl]) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = lbl;
      b.disabled = Boolean(this.picks[this.mySlot]) || this.finished;
      this.on(b, 'click', () => {
        this._pick(c, this.mySlot);
        this.sendGameEvent('ss', { choice: c, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

export class PartyHiddenEmojiGame extends BaseGame {
  init() {
    this.pairs = [['😀', '😃'], ['🐶', '🐺'], ['🍎', '🍅'], ['🌙', '🌛'], ['⭐', '🌟']];
    this.round = 1;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this._gen();
  }

  _gen() {
    const [base, odd] = this.pairs[(this.round - 1) % this.pairs.length];
    this.oddIdx = Math.floor(this.rng() * 16);
    this.gridItems = Array.from({ length: 16 }, (_, i) => (i === this.oddIdx ? odd : base));
  }

  start() {
    this.started = true;
    this.setBanner('다른 이모지 1개를 가장 먼저 찾아 누르세요! (5라운드)');
    this.render();
  }

  _claim(idx, slot) {
    if (this.finished || idx !== this.oddIdx) return;
    this.scores[slot]++;
    this.updateHudScores();
    sound.play('score');
    if (this.round >= 5) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '숨은 이모지 찾기 종료' });
      return;
    }
    this.round++;
    this._gen();
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'found') this._claim(evt.idx, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(4, 1fr)';
    grid.style.gap = '8px';
    this.gridItems.forEach((em, idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.style.fontSize = '1.6rem';
      b.textContent = em;
      this.on(b, 'click', () => {
        if (idx === this.oddIdx) {
          this._claim(idx, this.mySlot);
          this.sendGameEvent('found', { idx, slot: this.mySlot });
        } else sound.play('hit');
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

export class PartyFlashNumberGame extends BaseGame {
  init() {
    this.target = String(randInt(10000, 99999, this.rng));
    this.visible = true;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('잠깐 나타나는 5자리 숫자를 기억하세요!');
    this.setTimeout(() => {
      if (this.finished) return;
      this.visible = false;
      this.setBanner('방금 본 5자리 숫자를 먼저 정확히 입력하세요!');
      this.render();
    }, 1500);
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'win') {
      this.scores[evt.slot] = 1;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.slot, reason: `${this.getPlayerName(evt.slot)} 정답!` });
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const box = document.createElement('div');
    box.style.fontSize = '2.6rem';
    box.style.fontFamily = 'var(--font-mono)';
    box.style.textAlign = 'center';
    box.textContent = this.visible ? this.target : '?????';
    this.panel.appendChild(box);
    if (!this.visible && !this.finished) {
      const inp = document.createElement('input');
      inp.className = 'input';
      inp.placeholder = '기억한 5자리 숫자 입력';
      this.on(inp, 'input', () => {
        if (inp.value.trim() === this.target) {
          this.scores[this.mySlot] = 1;
          this.updateHudScores();
          sound.play('win');
          this.sendGameEvent('win', { slot: this.mySlot });
          this.finishGame({ winnerSlot: this.mySlot, reason: '순간 숫자 기억 우승!' });
        }
      });
      this.panel.appendChild(inp);
    }
  }
}

export class PartyChosungQuizGame extends BaseGame {
  init() {
    this.items = shuffle([
      { q: 'ㅅㄱ', hint: '과일', a: '사과' },
      { q: 'ㅂㄴㄴ', hint: '노란 과일', a: '바나나' },
      { q: 'ㄱㅇㅈ', hint: '반려동물', a: '강아지' },
      { q: 'ㄱㅇㅇ', hint: '반려동물', a: '고양이' },
      { q: 'ㅍㅈ', hint: '음식', a: '피자' },
      { q: 'ㅈㅎㅊ', hint: '대중교통', a: '지하철' }
    ], this.rng);
    this.idx = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('초성과 힌트를 보고 정답 단어를 가장 먼저 입력하세요! (4문제)');
    this.render();
  }

  _solved(slot) {
    if (this.finished) return;
    this.scores[slot]++;
    this.updateHudScores();
    sound.play('score');
    this.idx++;
    if (this.idx >= 4) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '초성 퀴즈 종료' });
      return;
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'ok') this._solved(evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const cur = this.items[this.idx];
    if (!cur) return;
    const title = document.createElement('div');
    title.style.fontSize = '2.2rem';
    title.style.fontWeight = '800';
    title.style.textAlign = 'center';
    title.textContent = `${cur.q} (${cur.hint})`;
    this.panel.appendChild(title);

    const inp = document.createElement('input');
    inp.className = 'input';
    inp.placeholder = '정답 단어 입력';
    this.on(inp, 'input', () => {
      if (this.finished) return;
      if (inp.value.trim() === cur.a) {
        this._solved(this.mySlot);
        this.sendGameEvent('ok', { slot: this.mySlot });
      }
    });
    this.panel.appendChild(inp);
  }
}
