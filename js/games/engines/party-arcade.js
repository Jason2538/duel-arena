/**
 * 3인·4인 실시간·아케이드·타이밍 파티 게임 12종
 */

import { BaseGame } from '../base-game.js';
import { randInt } from '../../utils/rng.js';
import { sound } from '../../utils/sound.js';

// ============================================================================
// 1. 3/4인 스모 배틀로얄
// ============================================================================
export class PartySumoGame extends BaseGame {
  init() {
    this.w = 480;
    this.h = 480;
    this.ringR = 205;
    this.createCanvas(this.w, this.h);
    const angles = this.players.map((_, i) => (Math.PI * 2 * i) / this.players.length);
    this.state = {};
    this.players.forEach((s, i) => {
      this.state[s] = {
        x: 240 + Math.cos(angles[i]) * 105,
        y: 240 + Math.sin(angles[i]) * 105,
        vx: 0,
        vy: 0,
        alive: true
      };
    });
    this.lastSync = 0;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
  }

  start() {
    this.started = true;
    this.setBanner('방향키/WASD로 밀쳐내어 최후의 1인이 되세요!');
    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this._step(dt, now);
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
  }

  _step(dt, now) {
    const me = this.state[this.mySlot];
    if (me && me.alive) {
      const acc = 620 * dt;
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.vx -= acc;
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.vx += acc;
      if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) me.vy -= acc;
      if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) me.vy += acc;
    }

    if (!this.isHost) {
      if (me && me.alive) {
        me.x += me.vx * dt; me.y += me.vy * dt;
        me.vx *= 0.9; me.vy *= 0.9;
      }
      if (now - this.lastSync > 55) {
        this.lastSync = now;
        this.sendRealtime({ kind: 'pos', x: me.x, y: me.y, vx: me.vx, vy: me.vy });
      }
      return;
    }

    for (const s of this.players) {
      const p = this.state[s];
      if (!p.alive) continue;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.9; p.vy *= 0.9;
      if (Math.hypot(p.x - 240, p.y - 240) > this.ringR) {
        p.alive = false;
        sound.play('hit');
      }
    }

    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.state[this.players[i]];
        const b = this.state[this.players[j]];
        if (!a.alive || !b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < 40 && d > 0.01) {
          const nx = dx / d, ny = dy / d;
          const push = (40 - d) * 0.5;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          a.vx -= nx * 130; a.vy -= ny * 130;
          b.vx += nx * 130; b.vy += ny * 130;
          sound.play('hit');
        }
      }
    }

    const alive = this.players.filter((s) => this.state[s].alive);
    if (alive.length <= 1) {
      const w = alive[0] || this.players[0];
      this.scores[w] = 1;
      this.updateHudScores();
      this.sendGameEvent('ko', { winnerSlot: w });
      this.finishGame({ winnerSlot: w, reason: '배틀로얄 최후 생존!' });
      return;
    }

    if (now - this.lastSync > 55) {
      this.lastSync = now;
      this.sendRealtime({ kind: 'state', state: this.state });
    }
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos' && this.state[from]) {
      this.state[from].x = msg.x; this.state[from].y = msg.y;
      this.state[from].vx = msg.vx; this.state[from].vy = msg.vy;
    } else if (!this.isHost && msg.kind === 'state') {
      this.state = msg.state;
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'ko') {
      this.scores[evt.winnerSlot] = 1;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '배틀로얄 최후 생존!' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = '#1E293B';
    g.beginPath(); g.arc(240, 240, this.ringR, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#F59E0B'; g.lineWidth = 4; g.stroke();
    for (const s of this.players) {
      const p = this.state[s];
      if (!p.alive) continue;
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, 20, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 2. 네온 코인 쟁탈전 (3인/4인)
// ============================================================================
export class PartyCoinGrabGame extends BaseGame {
  init() {
    this.w = 500;
    this.h = 400;
    this.createCanvas(this.w, this.h);
    this.pos = {};
    this.players.forEach((s, i) => {
      this.pos[s] = { x: 90 + i * 100, y: 200 };
    });
    this.coins = [];
    this.timeLeft = 25;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
    this.on(this.canvas, 'pointermove', (e) => {
      if (this.finished) return;
      const pt = this.getCanvasPoint(e);
      this.pos[this.mySlot] = { x: Math.max(16, Math.min(this.w - 16, pt.x)), y: Math.max(16, Math.min(this.h - 16, pt.y)) };
    });
  }

  start() {
    this.started = true;
    if (this.isHost) {
      for (let i = 0; i < 6; i++) this._spawnCoin();
    }
    this.setInterval(() => {
      if (this.finished) return;
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      this.setBanner(`남은 시간 ${this.timeLeft}초 · 네온 코인을 먼저 모으세요!`);
      if (this.timeLeft === 0 && this.isHost) {
        const sorted = this.computeRankings(null);
        this.sendGameEvent('end', { winnerSlot: sorted[0], scores: this.scores });
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '코인 쟁탈전 종료' });
      }
    }, 1000);

    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const me = this.pos[this.mySlot];
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.x = Math.max(16, me.x - 260 * dt);
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.x = Math.min(this.w - 16, me.x + 260 * dt);
      if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) me.y = Math.max(16, me.y - 260 * dt);
      if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) me.y = Math.min(this.h - 16, me.y + 260 * dt);

      if (this.isHost) {
        for (let i = this.coins.length - 1; i >= 0; i--) {
          const c = this.coins[i];
          for (const s of this.players) {
            if (Math.hypot(this.pos[s].x - c.x, this.pos[s].y - c.y) < 24) {
              this.scores[s] += c.val;
              this.updateHudScores();
              sound.play('score');
              this.coins.splice(i, 1);
              this._spawnCoin();
              break;
            }
          }
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) this.sendRealtime({ kind: 'state', coins: this.coins, pos: this.pos, scores: this.scores });
      else this.sendRealtime({ kind: 'pos', x: this.pos[this.mySlot].x, y: this.pos[this.mySlot].y });
    }, 60);
  }

  _spawnCoin() {
    this.coins.push({ x: 30 + Math.random() * (this.w - 60), y: 30 + Math.random() * (this.h - 60), val: Math.random() < 0.2 ? 3 : 1 });
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos' && this.pos[from]) this.pos[from] = { x: msg.x, y: msg.y };
    else if (!this.isHost && msg.kind === 'state') {
      this.coins = msg.coins;
      this.scores = msg.scores;
      this.updateHudScores();
      for (const s of this.players) if (s !== this.mySlot && msg.pos[s]) this.pos[s] = msg.pos[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'end') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '코인 쟁탈전 종료' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    for (const c of this.coins) {
      g.fillStyle = c.val === 3 ? '#A855F7' : '#FACC15';
      g.beginPath(); g.arc(c.x, c.y, c.val === 3 ? 11 : 8, 0, Math.PI * 2); g.fill();
    }
    for (const s of this.players) {
      const p = this.pos[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, 15, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 3. 왕좌 쟁탈전 (3인/4인)
// ============================================================================
export class PartyKothGame extends BaseGame {
  init() {
    this.w = 480;
    this.h = 400;
    this.createCanvas(this.w, this.h);
    this.pos = {};
    this.players.forEach((s, i) => {
      this.pos[s] = { x: 80 + i * 95, y: 320 };
    });
    this.zone = { x: 240, y: 180, r: 58 };
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
  }

  start() {
    this.started = true;
    this.setBanner('황금 왕좌 원 안에 머물러 점령 게이지 100을 먼저 채우세요!');
    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const me = this.pos[this.mySlot];
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.x = Math.max(16, me.x - 240 * dt);
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.x = Math.min(this.w - 16, me.x + 240 * dt);
      if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) me.y = Math.max(16, me.y - 240 * dt);
      if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) me.y = Math.min(this.h - 16, me.y + 240 * dt);
      this.render();
      this.raf(loop);
    };
    this.raf(loop);

    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) {
        this.zone.x = 240 + Math.cos(performance.now() / 1600) * 110;
        this.zone.y = 200 + Math.sin(performance.now() / 1200) * 80;
        for (const s of this.players) {
          if (Math.hypot(this.pos[s].x - this.zone.x, this.pos[s].y - this.zone.y) < this.zone.r) {
            this.scores[s] = Math.min(100, (this.scores[s] || 0) + 4);
            this.updateHudScores();
            if (this.scores[s] >= 100) {
              this.sendGameEvent('win', { winnerSlot: s, scores: this.scores });
              this.finishGame({ winnerSlot: s, reason: '왕좌 100% 점령!' });
              return;
            }
          }
        }
        this.sendRealtime({ kind: 'state', zone: this.zone, pos: this.pos, scores: this.scores });
      } else {
        this.sendRealtime({ kind: 'pos', x: this.pos[this.mySlot].x, y: this.pos[this.mySlot].y });
      }
    }, 80);
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos' && this.pos[from]) this.pos[from] = { x: msg.x, y: msg.y };
    else if (!this.isHost && msg.kind === 'state') {
      this.zone = msg.zone;
      this.scores = msg.scores;
      this.updateHudScores();
      for (const s of this.players) if (s !== this.mySlot && msg.pos[s]) this.pos[s] = msg.pos[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'win') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '왕좌 100% 점령!' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = 'rgba(250, 204, 21, 0.22)';
    g.strokeStyle = '#FACC15';
    g.lineWidth = 3;
    g.beginPath(); g.arc(this.zone.x, this.zone.y, this.zone.r, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const s of this.players) {
      const p = this.pos[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, 15, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 4. 폭탄 술래잡기 (3인/4인)
// ============================================================================
export class PartyBombTagGame extends BaseGame {
  init() {
    this.w = 480;
    this.h = 400;
    this.createCanvas(this.w, this.h);
    this.pos = {};
    this.players.forEach((s, i) => {
      this.pos[s] = { x: 90 + i * 95, y: 200 };
    });
    this.bomber = this.players[0];
    this.fuse = 18;
    this.tagCooldown = 0;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
  }

  start() {
    this.started = true;
    this.setInterval(() => {
      if (this.finished) return;
      this.fuse = Math.max(0, this.fuse - 1);
      this.setBanner(`💣 폭탄 보유: ${this.getPlayerName(this.bomber)} · 폭발까지 ${this.fuse}초`);
      if (this.fuse === 0 && this.isHost) {
        const survivors = this.players.filter((s) => s !== this.bomber);
        for (const s of survivors) this.scores[s] = 1;
        this.updateHudScores();
        this.sendGameEvent('boom', { loser: this.bomber, winnerSlot: survivors[0] });
        this.finishGame({ winnerSlot: survivors[0], reason: `${this.getPlayerName(this.bomber)} 폭탄 폭발!` });
      }
    }, 1000);

    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const me = this.pos[this.mySlot];
      const spd = this.bomber === this.mySlot ? 265 : 230;
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.x = Math.max(16, me.x - spd * dt);
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.x = Math.min(this.w - 16, me.x + spd * dt);
      if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) me.y = Math.max(16, me.y - spd * dt);
      if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) me.y = Math.min(this.h - 16, me.y + spd * dt);

      if (this.isHost && now > this.tagCooldown) {
        const bPos = this.pos[this.bomber];
        for (const s of this.players) {
          if (s !== this.bomber && Math.hypot(bPos.x - this.pos[s].x, bPos.y - this.pos[s].y) < 30) {
            this.bomber = s;
            this.tagCooldown = now + 700;
            sound.play('hit');
            break;
          }
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) this.sendRealtime({ kind: 'state', bomber: this.bomber, pos: this.pos });
      else this.sendRealtime({ kind: 'pos', x: this.pos[this.mySlot].x, y: this.pos[this.mySlot].y });
    }, 60);
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos' && this.pos[from]) this.pos[from] = { x: msg.x, y: msg.y };
    else if (!this.isHost && msg.kind === 'state') {
      this.bomber = msg.bomber;
      for (const s of this.players) if (s !== this.mySlot && msg.pos[s]) this.pos[s] = msg.pos[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'boom') {
      this.scores[evt.winnerSlot] = 1;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: `${this.getPlayerName(evt.loser)} 폭탄 폭발!` });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    for (const s of this.players) {
      const p = this.pos[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, 16, 0, Math.PI * 2); g.fill();
      if (s === this.bomber) {
        g.strokeStyle = '#EF4444'; g.lineWidth = 4; g.stroke();
      }
    }
  }
}

// ============================================================================
// 5. 4방향 쿼드 에어하키 (4인 · 드래그 전용 · 초저마찰)
// ============================================================================
export class QuadAirHockeyGame extends BaseGame {
  init() {
    this.size = 460;
    this.createCanvas(this.size, this.size);
    this.padR = 20;
    this.puckR = 12;
    this.friction = 0.997;
    this.pads = {
      host: { x: 230, y: 410 },   // bottom
      guest: { x: 230, y: 50 },   // top
      guest2: { x: 50, y: 230 },  // left
      guest3: { x: 410, y: 230 }  // right
    };
    for (const s of this.players) this.scores[s] = 5; // 5 HP per goal
    this.puck = { x: 230, y: 230, vx: 3.0, vy: 2.2 };
    this.dragging = false;
    this.lastPt = null;

    this.on(this.canvas, 'pointerdown', (e) => {
      this.dragging = true;
      this.lastPt = this.getCanvasPoint(e);
    });
    this.on(this.canvas, 'pointermove', (e) => {
      if (!this.dragging || this.finished) return;
      const pt = this.getCanvasPoint(e);
      if (!this.lastPt) { this.lastPt = pt; return; }
      const dx = pt.x - this.lastPt.x;
      const dy = pt.y - this.lastPt.y;
      this.lastPt = pt;
      const p = this.pads[this.mySlot];
      if (!p) return;
      p.x = Math.max(30, Math.min(this.size - 30, p.x + dx));
      p.y = Math.max(30, Math.min(this.size - 30, p.y + dy));
      if (!this.isHost) this.sendRealtime({ kind: 'pad', x: p.x, y: p.y });
    });
    const end = () => { this.dragging = false; this.lastPt = null; };
    this.on(this.canvas, 'pointerup', end);
    this.on(this.canvas, 'pointercancel', end);
  }

  start() {
    this.started = true;
    this.setBanner('드래그 전용으로 퍽을 막아내며 상대 골대에 넣으세요! (체력 5)');
    const loop = () => {
      if (this.finished) return;
      if (this.isHost) {
        this.puck.x += this.puck.vx;
        this.puck.y += this.puck.vy;
        this.puck.vx *= this.friction;
        this.puck.vy *= this.friction;

        const inCenter = (v) => Math.abs(v - 230) < 65;
        let hitSide = null;
        if (this.puck.y > this.size - this.puckR) {
          if (inCenter(this.puck.x)) hitSide = 'host';
          else { this.puck.y = this.size - this.puckR; this.puck.vy *= -1; }
        } else if (this.puck.y < this.puckR) {
          if (inCenter(this.puck.x)) hitSide = 'guest';
          else { this.puck.y = this.puckR; this.puck.vy *= -1; }
        } else if (this.puck.x < this.puckR) {
          if (inCenter(this.puck.y)) hitSide = 'guest2';
          else { this.puck.x = this.puckR; this.puck.vx *= -1; }
        } else if (this.puck.x > this.size - this.puckR) {
          if (inCenter(this.puck.y)) hitSide = 'guest3';
          else { this.puck.x = this.size - this.puckR; this.puck.vx *= -1; }
        }

        if (hitSide && this.scores[hitSide] > 0) {
          this.scores[hitSide]--;
          this.updateHudScores();
          sound.play('score');
          this.puck = { x: 230, y: 230, vx: (Math.random() > 0.5 ? 1 : -1) * 3.1, vy: (Math.random() > 0.5 ? 1 : -1) * 2.3 };
          if (this.scores[hitSide] <= 0) {
            const sorted = this.computeRankings(null);
            this.sendGameEvent('end', { winnerSlot: sorted[0], scores: this.scores });
            this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '쿼드 에어하키 종료' });
            return;
          }
        }

        for (const s of this.players) {
          const p = this.pads[s];
          const dx = this.puck.x - p.x, dy = this.puck.y - p.y;
          const d = Math.hypot(dx, dy);
          if (d < this.padR + this.puckR && d > 0.01) {
            const nx = dx / d, ny = dy / d;
            this.puck.x = p.x + nx * (this.padR + this.puckR);
            this.puck.y = p.y + ny * (this.padR + this.puckR);
            this.puck.vx = nx * 5.2;
            this.puck.vy = ny * 5.2;
            sound.play('hit');
          }
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) this.sendRealtime({ kind: 'state', pads: this.pads, puck: this.puck, scores: this.scores });
    }, 55);
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pad' && this.pads[from]) {
      this.pads[from] = { x: msg.x, y: msg.y };
    } else if (!this.isHost && msg.kind === 'state') {
      this.puck = msg.puck;
      this.scores = msg.scores;
      this.updateHudScores();
      for (const s of this.players) if (s !== this.mySlot && msg.pads[s]) this.pads[s] = msg.pads[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'end') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '쿼드 에어하키 종료' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.size, this.size);
    g.fillStyle = '#38BDF8';
    g.fillRect(165, this.size - 6, 130, 6);
    g.fillRect(165, 0, 130, 6);
    g.fillRect(0, 165, 6, 130);
    g.fillRect(this.size - 6, 165, 6, 130);
    for (const s of this.players) {
      const p = this.pads[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, this.padR, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#FACC15';
    g.beginPath(); g.arc(this.puck.x, this.puck.y, this.puckR, 0, Math.PI * 2); g.fill();
  }
}

// ============================================================================
// 6. 레이저 피하기 (3인/4인)
// ============================================================================
export class PartyLaserDodgeGame extends BaseGame {
  init() {
    this.w = 460;
    this.h = 460;
    this.createCanvas(this.w, this.h);
    this.pos = {};
    this.alive = {};
    this.players.forEach((s, i) => {
      const ang = (Math.PI * 2 * i) / this.players.length;
      this.pos[s] = { x: 230 + Math.cos(ang) * 140, y: 230 + Math.sin(ang) * 140 };
      this.alive[s] = true;
    });
    this.angle = 0;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
  }

  start() {
    this.started = true;
    this.setBanner('회전하는 레이저 빔을 피해 끝까지 생존하세요!');
    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.angle += dt * 1.45;
      const me = this.pos[this.mySlot];
      if (this.alive[this.mySlot]) {
        if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.x = Math.max(20, me.x - 240 * dt);
        if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.x = Math.min(this.w - 20, me.x + 240 * dt);
        if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) me.y = Math.max(20, me.y - 240 * dt);
        if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) me.y = Math.min(this.h - 20, me.y + 240 * dt);
      }
      if (this.isHost) {
        for (const s of this.players) {
          if (!this.alive[s]) continue;
          const p = this.pos[s];
          const dx = p.x - 230, dy = p.y - 230;
          const r = Math.hypot(dx, dy);
          if (r > 20) {
            const pAng = Math.atan2(dy, dx);
            const diff = Math.abs(Math.sin(pAng - this.angle));
            if (diff < 0.06 && r < 220) {
              this.alive[s] = false;
              sound.play('hit');
            }
          }
        }
        const aliveList = this.players.filter((s) => this.alive[s]);
        if (aliveList.length <= 1) {
          const w = aliveList[0] || this.players[0];
          this.scores[w] = 1;
          this.updateHudScores();
          this.sendGameEvent('end', { winnerSlot: w });
          this.finishGame({ winnerSlot: w, reason: '레이저 서바이벌 승리!' });
          return;
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) this.sendRealtime({ kind: 'state', pos: this.pos, alive: this.alive, angle: this.angle });
      else this.sendRealtime({ kind: 'pos', x: this.pos[this.mySlot].x, y: this.pos[this.mySlot].y });
    }, 60);
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos' && this.pos[from]) this.pos[from] = { x: msg.x, y: msg.y };
    else if (!this.isHost && msg.kind === 'state') {
      this.alive = msg.alive;
      this.angle = msg.angle;
      for (const s of this.players) if (s !== this.mySlot && msg.pos[s]) this.pos[s] = msg.pos[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'end') {
      this.scores[evt.winnerSlot] = 1;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '레이저 서바이벌 승리!' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    g.strokeStyle = '#EF4444';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(230 - Math.cos(this.angle) * 220, 230 - Math.sin(this.angle) * 220);
    g.lineTo(230 + Math.cos(this.angle) * 220, 230 + Math.sin(this.angle) * 220);
    g.stroke();
    for (const s of this.players) {
      if (!this.alive[s]) continue;
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(this.pos[s].x, this.pos[s].y, 13, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 7. 100m 달리기 (3인/4인)
// ============================================================================
export class PartyDash100mGame extends BaseGame {
  init() {
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this.onKey('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        this._step();
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner('스페이스바 또는 버튼을 광클해 100m 결승선을 먼저 돌파하세요!');
    this.render();
  }

  _step() {
    if (this.finished) return;
    this.scores[this.mySlot] = Math.min(100, (this.scores[this.mySlot] || 0) + 4);
    this.updateHudScores();
    sound.play('click');
    this.sendGameEvent('run', { slot: this.mySlot, dist: this.scores[this.mySlot] });
    this.render();
    if (this.scores[this.mySlot] >= 100) {
      this.finishGame({ winnerSlot: this.mySlot, reason: '100m 1등 골인!' });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'run') {
      this.scores[evt.slot] = evt.dist;
      this.updateHudScores();
      this.render();
      if (evt.dist >= 100) {
        this.finishGame({ winnerSlot: evt.slot, reason: `${this.getPlayerName(evt.slot)} 1등 골인!` });
      }
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    for (const s of this.players) {
      const row = document.createElement('div');
      row.className = 'result-row';
      row.innerHTML = `<span>${this.getPlayerName(s)}</span><strong>${this.scores[s] || 0}m / 100m</strong>`;
      this.panel.appendChild(row);
    }
    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.style.height = '64px';
    b.textContent = '달리기! (Space / 연타)';
    this.on(b, 'click', () => this._step());
    this.panel.appendChild(b);
  }
}

// ============================================================================
// 8. 무궁화 꽃이 피었습니다 (3인/4인)
// ============================================================================
export class PartyRlglGame extends BaseGame {
  init() {
    this.light = 'green'; // 'green' | 'red'
    this.frozen = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('초록불에만 전진하세요! 빨간불에 움직이면 처음으로 돌아갑니다.');
    if (this.isHost) {
      this.setInterval(() => {
        if (this.finished) return;
        this.light = this.light === 'green' ? 'red' : 'green';
        this.sendGameEvent('light', { light: this.light });
        this.render();
      }, 1500);
    }
    this.render();
  }

  _move() {
    if (this.finished) return;
    if (this.light === 'red') {
      this.scores[this.mySlot] = 0;
      sound.play('hit');
    } else {
      this.scores[this.mySlot] = Math.min(100, (this.scores[this.mySlot] || 0) + 10);
      sound.play('click');
    }
    this.updateHudScores();
    this.sendGameEvent('prog', { slot: this.mySlot, val: this.scores[this.mySlot] });
    this.render();
    if (this.scores[this.mySlot] >= 100) {
      this.finishGame({ winnerSlot: this.mySlot, reason: '무궁화 결승선 터치!' });
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'light') { this.light = evt.light; this.render(); }
    else if (evt.actionType === 'prog') {
      this.scores[evt.slot] = evt.val;
      this.updateHudScores();
      this.render();
      if (evt.val >= 100) {
        this.finishGame({ winnerSlot: evt.slot, reason: `${this.getPlayerName(evt.slot)} 승리!` });
      }
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const sig = document.createElement('div');
    sig.style.padding = '16px';
    sig.style.borderRadius = '14px';
    sig.style.textAlign = 'center';
    sig.style.fontWeight = '700';
    sig.style.color = '#FFF';
    sig.style.background = this.light === 'green' ? '#22C55E' : '#EF4444';
    sig.textContent = this.light === 'green' ? '🟢 초록불! 전진하세요' : '🔴 빨간불! 멈추세요';
    this.panel.appendChild(sig);

    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.style.height = '58px';
    b.textContent = `전진하기 (${this.scores[this.mySlot] || 0} / 100)`;
    this.on(b, 'click', () => this._move());
    this.panel.appendChild(b);
  }
}

// ============================================================================
// 9. 별빛 캐치 (3인)
// ============================================================================
export class PartyStarCatchGame extends BaseGame {
  init() {
    this.w = 480;
    this.h = 380;
    this.createCanvas(this.w, this.h);
    this.px = {};
    this.players.forEach((s, i) => { this.px[s] = 100 + i * 140; });
    this.items = [];
    this.timeLeft = 22;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
    this.on(this.canvas, 'pointermove', (e) => {
      const pt = this.getCanvasPoint(e);
      this.px[this.mySlot] = Math.max(24, Math.min(this.w - 24, pt.x));
    });
  }

  start() {
    this.started = true;
    this.setInterval(() => {
      if (this.finished) return;
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      this.setBanner(`남은 시간 ${this.timeLeft}초 · ⭐ 별은 받고 🌑 유성은 피하세요`);
      if (this.timeLeft === 0 && this.isHost) {
        const sorted = this.computeRankings(null);
        this.sendGameEvent('end', { winnerSlot: sorted[0], scores: this.scores });
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '별빛 캐치 종료' });
      }
    }, 1000);

    let spawn = 0;
    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) this.px[this.mySlot] = Math.max(24, this.px[this.mySlot] - 280 * dt);
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) this.px[this.mySlot] = Math.min(this.w - 24, this.px[this.mySlot] + 280 * dt);

      if (this.isHost) {
        spawn += dt;
        if (spawn > 0.35) {
          spawn = 0;
          this.items.push({ x: 24 + Math.random() * (this.w - 48), y: -12, bad: Math.random() < 0.25 });
        }
        for (let i = this.items.length - 1; i >= 0; i--) {
          const it = this.items[i];
          it.y += 170 * dt;
          if (it.y > this.h + 10) { this.items.splice(i, 1); continue; }
          if (it.y > this.h - 45) {
            for (const s of this.players) {
              if (Math.abs(it.x - this.px[s]) < 26) {
                this.scores[s] = Math.max(0, (this.scores[s] || 0) + (it.bad ? -2 : 2));
                this.updateHudScores();
                sound.play(it.bad ? 'hit' : 'score');
                this.items.splice(i, 1);
                break;
              }
            }
          }
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) this.sendRealtime({ kind: 'state', items: this.items, px: this.px, scores: this.scores });
      else this.sendRealtime({ kind: 'px', x: this.px[this.mySlot] });
    }, 60);
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'px') this.px[from] = msg.x;
    else if (!this.isHost && msg.kind === 'state') {
      this.items = msg.items;
      this.scores = msg.scores;
      this.updateHudScores();
      for (const s of this.players) if (s !== this.mySlot && msg.px[s] != null) this.px[s] = msg.px[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'end') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '별빛 캐치 종료' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    for (const it of this.items) {
      g.fillStyle = it.bad ? '#EF4444' : '#FACC15';
      g.beginPath(); g.arc(it.x, it.y, 9, 0, Math.PI * 2); g.fill();
    }
    for (const s of this.players) {
      g.fillStyle = this.getPlayerColor(s);
      g.fillRect(this.px[s] - 22, this.h - 28, 44, 12);
    }
  }
}

// ============================================================================
// 10. 리듬 타이밍 배틀 (3인/4인)
// ============================================================================
export class PartyRhythmGame extends BaseGame {
  init() {
    this.createCanvas(420, 320);
    this.noteY = 0;
    this.hits = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    const canvas = this.canvas;
    this.stage.innerHTML = '';
    this.stage.appendChild(canvas);
    this.stage.appendChild(this.panel);
    this.onKey('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); this._hit(); }
    });
  }

  start() {
    this.started = true;
    this.setBanner('노트가 초록 판정선(y=260)에 닿을 때 Space 또는 클릭! (8회)');
    this.setInterval(() => {
      if (this.finished) return;
      this.noteY += 6;
      if (this.noteY > 320) this.noteY = 0;
      this.render();
    }, 20);
    this._renderBtn();
  }

  _hit() {
    if (this.finished || this.hits >= 8) return;
    const diff = Math.abs(this.noteY - 260);
    const pts = diff < 12 ? 30 : diff < 28 ? 15 : 5;
    this.scores[this.mySlot] += pts;
    this.hits++;
    this.noteY = 0;
    this.updateHudScores();
    sound.play(pts >= 30 ? 'score' : 'click');
    this.sendGameEvent('hit', { slot: this.mySlot, score: this.scores[this.mySlot], done: this.hits >= 8 });
    this._renderBtn();
    this._checkEnd();
  }

  _checkEnd() {
    if (this.hits >= 8 && Object.values(this.doneMap || {}).filter(Boolean).length >= this.players.length - 1) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '리듬 배틀 종료' });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'hit') {
      this.scores[evt.slot] = evt.score;
      this.doneMap = this.doneMap || {};
      if (evt.done) this.doneMap[evt.slot] = true;
      this.updateHudScores();
      this._checkEnd();
    }
  }

  _renderBtn() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = this.hits >= 8 ? '완료! 다른 플레이어 대기 중...' : `노트 히트! (${this.hits}/8)`;
    b.disabled = this.hits >= 8 || this.finished;
    this.on(b, 'click', () => this._hit());
    this.panel.appendChild(b);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, 420, 320);
    g.strokeStyle = '#22C55E'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(40, 260); g.lineTo(380, 260); g.stroke();
    g.fillStyle = '#38BDF8';
    g.fillRect(160, this.noteY - 10, 100, 20);
  }
}

// ============================================================================
// 11. 타이밍 타워 쌓기 (3인/4인)
// ============================================================================
export class PartyTowerGame extends BaseGame {
  init() {
    this.createCanvas(360, 360);
    this.blocks = [{ x: 110, w: 140 }];
    this.curX = 40;
    this.dir = 1;
    this.doneMap = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    const canvas = this.canvas;
    this.stage.innerHTML = '';
    this.stage.appendChild(canvas);
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('움직이는 블록을 멈춰 8층까지 높이 쌓으세요!');
    this.setInterval(() => {
      if (this.finished) return;
      this.curX += this.dir * 4.5;
      if (this.curX > 260 || this.curX < 10) this.dir *= -1;
      this.render();
    }, 20);
    this._renderBtn();
  }

  _drop() {
    if (this.finished || this.doneMap[this.mySlot]) return;
    const prev = this.blocks[this.blocks.length - 1];
    const left = Math.max(prev.x, this.curX);
    const right = Math.min(prev.x + prev.w, this.curX + prev.w);
    const overlap = right - left;
    if (overlap <= 4 || this.blocks.length >= 9) {
      this.doneMap[this.mySlot] = true;
      this.sendGameEvent('tower', { slot: this.mySlot, score: this.scores[this.mySlot], done: true });
      this._renderBtn();
      this._checkDone();
      return;
    }
    this.blocks.push({ x: left, w: overlap });
    this.scores[this.mySlot] += Math.round(overlap / 5);
    this.updateHudScores();
    sound.play('place');
    const isDone = this.blocks.length >= 9;
    if (isDone) this.doneMap[this.mySlot] = true;
    this.sendGameEvent('tower', { slot: this.mySlot, score: this.scores[this.mySlot], done: isDone });
    this._renderBtn();
    this._checkDone();
  }

  _checkDone() {
    if (this.players.every((s) => this.doneMap[s])) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '타워 쌓기 종료' });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'tower') {
      this.scores[evt.slot] = evt.score;
      if (evt.done) this.doneMap[evt.slot] = true;
      this.updateHudScores();
      this._checkDone();
    }
  }

  _renderBtn() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = this.doneMap[this.mySlot] ? '완성! 대기 중...' : `블록 내리기 (${this.blocks.length - 1}/8층)`;
    b.disabled = Boolean(this.doneMap[this.mySlot]) || this.finished;
    this.on(b, 'click', () => this._drop());
    this.panel.appendChild(b);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, 360, 360);
    this.blocks.forEach((b, i) => {
      g.fillStyle = `hsl(${200 + i * 18}, 80%, 58%)`;
      g.fillRect(b.x, 330 - i * 28, b.w, 24);
    });
    if (!this.doneMap[this.mySlot]) {
      const top = this.blocks[this.blocks.length - 1];
      g.fillStyle = '#FACC15';
      g.fillRect(this.curX, 330 - this.blocks.length * 28, top.w, 24);
    }
  }
}

// ============================================================================
// 12. 파워 게이지 크래시 (3인/4인)
// ============================================================================
export class PartyPowerCrashGame extends BaseGame {
  init() {
    this.gauge = 0;
    this.dir = 1;
    this.target = randInt(60, 88, this.rng);
    this.doneMap = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`목표 파워 ${this.target}%에 가장 가깝게 정지시키세요!`);
    this.setInterval(() => {
      if (this.finished || this.doneMap[this.mySlot]) return;
      this.gauge += this.dir * 3.5;
      if (this.gauge >= 100) { this.gauge = 100; this.dir = -1; }
      if (this.gauge <= 0) { this.gauge = 0; this.dir = 1; }
      this.render();
    }, 24);
    this.render();
  }

  _stop() {
    if (this.doneMap[this.mySlot] || this.finished) return;
    const pts = Math.max(0, Math.round(100 - Math.abs(this.gauge - this.target) * 2));
    this.scores[this.mySlot] = pts;
    this.doneMap[this.mySlot] = true;
    this.updateHudScores();
    sound.play('score');
    this.sendGameEvent('stop', { slot: this.mySlot, pts });
    this.render();
    this._checkDone();
  }

  _checkDone() {
    if (this.players.every((s) => this.doneMap[s])) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: `목표 ${this.target}% 크래시` });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'stop') {
      this.scores[evt.slot] = evt.pts;
      this.doneMap[evt.slot] = true;
      this.updateHudScores();
      this._checkDone();
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const bar = document.createElement('div');
    bar.style.height = '28px';
    bar.style.borderRadius = '12px';
    bar.style.background = `linear-gradient(90deg, var(--accent) ${this.gauge}%, var(--bg-subtle) ${this.gauge}%)`;
    bar.style.border = '1px solid var(--border-strong)';
    this.panel.appendChild(bar);

    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = this.doneMap[this.mySlot] ? `정지 완료 (${this.scores[this.mySlot]}점)` : `지금 정지! (현재 ${Math.round(this.gauge)}% / 목표 ${this.target}%)`;
    b.disabled = Boolean(this.doneMap[this.mySlot]) || this.finished;
    this.on(b, 'click', () => this._stop());
    this.panel.appendChild(b);
  }
}
