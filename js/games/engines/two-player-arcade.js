/**
 * 2인 실시간·아케이드·스피드 게임 15종
 * (퐁, 에어하키, 줄다리기, 스모, 탱크, 트론, 두더지, 운석, 반응속도, 타자, 암산, 승부차기, 바람 활쏘기, 벽돌깨기, 스피드 다트)
 */

import { BaseGame } from '../base-game.js';
import { randInt, shuffle } from '../../utils/rng.js';
import { sound } from '../../utils/sound.js';

// ============================================================================
// 27. 퐁 (득점 후 1.6초 서브 대기 텀 + 겹침 없는 서브 배너)
// ============================================================================
export class PongGame extends BaseGame {
  init() {
    this.w = 600;
    this.h = 380;
    this.createCanvas(this.w, this.h);
    this.padH = 74;
    this.padW = 12;
    this.paddles = { host: this.h / 2, guest: this.h / 2 };
    this.ball = { x: this.w / 2, y: this.h / 2, vx: 4.5, vy: 2.8 };
    this.servePauseUntil = 0;
    this.serveDir = 1;
    this.lastSync = 0;

    this.on(this.canvas, 'pointermove', (e) => {
      if (this.finished) return;
      const pt = this.getCanvasPoint(e);
      const y = Math.max(this.padH / 2, Math.min(this.h - this.padH / 2, pt.y));
      this.paddles[this.mySlot] = y;
      if (!this.isHost) {
        this.sendRealtime({ kind: 'pad', y });
      }
    });
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
  }

  start() {
    this.started = true;
    this._resetRound(1, 1200);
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

  _resetRound(dir, pauseMs = 1600) {
    this.serveDir = dir;
    this.ball.x = this.w / 2;
    this.ball.y = this.h / 2;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.servePauseUntil = performance.now() + pauseMs;
    this.setBanner(`서브 준비 중... (${this.scores.host} : ${this.scores.guest})`);
  }

  _step(dt, now) {
    const step = 360 * dt;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) {
      this.paddles[this.mySlot] = Math.max(this.padH / 2, this.paddles[this.mySlot] - step);
    }
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) {
      this.paddles[this.mySlot] = Math.min(this.h - this.padH / 2, this.paddles[this.mySlot] + step);
    }

    if (!this.isHost) {
      if (now - this.lastSync > 50) {
        this.lastSync = now;
        this.sendRealtime({ kind: 'pad', y: this.paddles.guest });
      }
      return;
    }

    if (this.servePauseUntil > 0) {
      if (now >= this.servePauseUntil) {
        this.servePauseUntil = 0;
        this.ball.vx = 300 * this.serveDir;
        this.ball.vy = (Math.random() > 0.5 ? 1 : -1) * (140 + Math.random() * 90);
        this.setBanner(`랠리 진행 중 · ${this.scores.host} : ${this.scores.guest} (5점 선승)`);
      }
    } else {
      this.ball.x += this.ball.vx * dt;
      this.ball.y += this.ball.vy * dt;

      if (this.ball.y < 10) { this.ball.y = 10; this.ball.vy = Math.abs(this.ball.vy); sound.play('hit'); }
      if (this.ball.y > this.h - 10) { this.ball.y = this.h - 10; this.ball.vy = -Math.abs(this.ball.vy); sound.play('hit'); }

      // Left paddle (host)
      if (this.ball.x <= 26 && this.ball.x >= 14 && Math.abs(this.ball.y - this.paddles.host) <= this.padH / 2 + 8) {
        this.ball.x = 27;
        this.ball.vx = Math.abs(this.ball.vx) * 1.04;
        this.ball.vy += (this.ball.y - this.paddles.host) * 2.5;
        sound.play('hit');
      }
      // Right paddle (guest)
      if (this.ball.x >= this.w - 26 && this.ball.x <= this.w - 14 && Math.abs(this.ball.y - this.paddles.guest) <= this.padH / 2 + 8) {
        this.ball.x = this.w - 27;
        this.ball.vx = -Math.abs(this.ball.vx) * 1.04;
        this.ball.vy += (this.ball.y - this.paddles.guest) * 2.5;
        sound.play('hit');
      }

      if (this.ball.x < 0) {
        this.scores.guest++;
        this.updateHudScores();
        sound.play('score');
        if (this.scores.guest >= 5) {
          this.sendGameEvent('win', { winnerSlot: 'guest', scores: this.scores });
          this.finishGame({ winnerSlot: 'guest', reason: '5점 선승' });
          return;
        }
        this._resetRound(1, 1600);
      } else if (this.ball.x > this.w) {
        this.scores.host++;
        this.updateHudScores();
        sound.play('score');
        if (this.scores.host >= 5) {
          this.sendGameEvent('win', { winnerSlot: 'host', scores: this.scores });
          this.finishGame({ winnerSlot: 'host', reason: '5점 선승' });
          return;
        }
        this._resetRound(-1, 1600);
      }
    }

    if (now - this.lastSync > 50) {
      this.lastSync = now;
      this.sendRealtime({
        kind: 'state',
        hostY: this.paddles.host,
        bx: this.ball.x,
        by: this.ball.y,
        scores: this.scores,
        serving: this.servePauseUntil > 0
      });
    }
  }

  onRealtimeData(_from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pad') {
      this.paddles.guest = msg.y;
    } else if (!this.isHost && msg.kind === 'state') {
      this.paddles.host = msg.hostY;
      this.ball.x = msg.bx;
      this.ball.y = msg.by;
      this.scores = msg.scores || this.scores;
      this.updateHudScores();
      this.servePauseUntil = msg.serving ? performance.now() + 300 : 0;
      this.setBanner(msg.serving ? `서브 준비 중... (${this.scores.host} : ${this.scores.guest})` : `랠리 진행 중 · ${this.scores.host} : ${this.scores.guest}`);
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'win') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '5점 선승' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.setLineDash([8, 8]);
    g.beginPath(); g.moveTo(this.w / 2, 0); g.lineTo(this.w / 2, this.h); g.stroke();
    g.setLineDash([]);

    g.fillStyle = '#38BDF8';
    g.fillRect(14, this.paddles.host - this.padH / 2, this.padW, this.padH);
    g.fillStyle = '#FB7185';
    g.fillRect(this.w - 26, this.paddles.guest - this.padH / 2, this.padW, this.padH);

    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.arc(this.ball.x, this.ball.y, 9, 0, Math.PI * 2); g.fill();

    // Non-overlapping serve waiting badge placed in upper-center zone above ball
    if (this.servePauseUntil > 0) {
      g.fillStyle = 'rgba(15, 23, 42, 0.85)';
      g.fillRect(this.w / 2 - 92, 42, 184, 34);
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.strokeRect(this.w / 2 - 92, 42, 184, 34);
      g.fillStyle = '#F8FAFC';
      g.font = 'bold 14px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('잠시 후 서브 시작!', this.w / 2, 59);
    }
  }
}

// ============================================================================
// 28. 에어하키 (초저마찰 0.997 · 드래그 전용 조작 · 클릭 순간이동 절대 금지)
// ============================================================================
export class AirHockeyGame extends BaseGame {
  init() {
    this.w = 600;
    this.h = 380;
    this.createCanvas(this.w, this.h);
    this.padR = 24;
    this.puckR = 14;
    this.friction = 0.997; // 초저마찰
    this.pads = {
      host: { x: 90, y: this.h / 2, vx: 0, vy: 0 },
      guest: { x: this.w - 90, y: this.h / 2, vx: 0, vy: 0 }
    };
    this.puck = { x: this.w / 2, y: this.h / 2, vx: 2.8, vy: 1.9 };
    this.dragging = false;
    this.lastDragPt = null;
    this.lastSync = 0;

    // Drag-only: pointerdown NEVER teleports paddle; only pointermove applies delta
    this.on(this.canvas, 'pointerdown', (e) => {
      if (this.finished) return;
      this.dragging = true;
      this.lastDragPt = this.getCanvasPoint(e);
      if (this.canvas.setPointerCapture) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    this.on(this.canvas, 'pointermove', (e) => {
      if (!this.dragging || this.finished) return;
      const pt = this.getCanvasPoint(e);
      if (!this.lastDragPt) { this.lastDragPt = pt; return; }
      const dx = pt.x - this.lastDragPt.x;
      const dy = pt.y - this.lastDragPt.y;
      this.lastDragPt = pt;
      const pad = this.pads[this.mySlot];
      const minX = this.mySlot === 'host' ? this.padR : this.w / 2 + this.padR;
      const maxX = this.mySlot === 'host' ? this.w / 2 - this.padR : this.w - this.padR;
      const nx = Math.max(minX, Math.min(maxX, pad.x + dx));
      const ny = Math.max(this.padR, Math.min(this.h - this.padR, pad.y + dy));
      pad.vx = nx - pad.x;
      pad.vy = ny - pad.y;
      pad.x = nx;
      pad.y = ny;
      if (!this.isHost) {
        this.sendRealtime({ kind: 'pad', x: pad.x, y: pad.y, vx: pad.vx, vy: pad.vy });
      }
    });

    const endDrag = () => {
      this.dragging = false;
      this.lastDragPt = null;
      if (this.pads[this.mySlot]) {
        this.pads[this.mySlot].vx = 0;
        this.pads[this.mySlot].vy = 0;
      }
    };
    this.on(this.canvas, 'pointerup', endDrag);
    this.on(this.canvas, 'pointercancel', endDrag);
  }

  start() {
    this.started = true;
    this.setBanner('내 진영에서 드래그로 패들을 조종해 5골을 넣으세요 (드래그 전용)');
    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (this.isHost) this._stepHost(dt, now);
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
  }

  _stepHost(dt, now) {
    const scale = dt * 60;
    this.puck.x += this.puck.vx * scale;
    this.puck.y += this.puck.vy * scale;
    this.puck.vx *= Math.pow(this.friction, scale);
    this.puck.vy *= Math.pow(this.friction, scale);

    // Top/bottom walls
    if (this.puck.y < this.puckR) { this.puck.y = this.puckR; this.puck.vy = Math.abs(this.puck.vy) * 0.99; sound.play('hit'); }
    if (this.puck.y > this.h - this.puckR) { this.puck.y = this.h - this.puckR; this.puck.vy = -Math.abs(this.puck.vy) * 0.99; sound.play('hit'); }

    // Goal opening (center 130px)
    const inGoalY = Math.abs(this.puck.y - this.h / 2) < 65;
    if (this.puck.x < this.puckR) {
      if (inGoalY) {
        this.scores.guest++;
        this.updateHudScores();
        sound.play('score');
        if (this.scores.guest >= 5) {
          this.sendGameEvent('win', { winnerSlot: 'guest', scores: this.scores });
          this.finishGame({ winnerSlot: 'guest', reason: '5골 달성' });
          return;
        }
        this.puck = { x: this.w / 2 - 40, y: this.h / 2, vx: 0, vy: 0 };
      } else {
        this.puck.x = this.puckR;
        this.puck.vx = Math.abs(this.puck.vx);
        sound.play('hit');
      }
    } else if (this.puck.x > this.w - this.puckR) {
      if (inGoalY) {
        this.scores.host++;
        this.updateHudScores();
        sound.play('score');
        if (this.scores.host >= 5) {
          this.sendGameEvent('win', { winnerSlot: 'host', scores: this.scores });
          this.finishGame({ winnerSlot: 'host', reason: '5골 달성' });
          return;
        }
        this.puck = { x: this.w / 2 + 40, y: this.h / 2, vx: 0, vy: 0 };
      } else {
        this.puck.x = this.w - this.puckR;
        this.puck.vx = -Math.abs(this.puck.vx);
        sound.play('hit');
      }
    }

    // Paddle collisions
    for (const s of ['host', 'guest']) {
      const p = this.pads[s];
      const dx = this.puck.x - p.x;
      const dy = this.puck.y - p.y;
      const dist = Math.hypot(dx, dy);
      const minD = this.padR + this.puckR;
      if (dist < minD && dist > 0.001) {
        const nx = dx / dist, ny = dy / dist;
        this.puck.x = p.x + nx * minD;
        this.puck.y = p.y + ny * minD;
        const relV = (this.puck.vx - p.vx) * nx + (this.puck.vy - p.vy) * ny;
        if (relV < 0) {
          this.puck.vx -= 1.95 * relV * nx;
          this.puck.vy -= 1.95 * relV * ny;
        }
        this.puck.vx = Math.max(-13, Math.min(13, this.puck.vx + p.vx * 0.45));
        this.puck.vy = Math.max(-13, Math.min(13, this.puck.vy + p.vy * 0.45));
        sound.play('hit');
      }
    }

    if (now - this.lastSync > 45) {
      this.lastSync = now;
      this.sendRealtime({
        kind: 'state',
        hx: this.pads.host.x,
        hy: this.pads.host.y,
        px: this.puck.x,
        py: this.puck.y,
        scores: this.scores
      });
    }
  }

  onRealtimeData(_from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pad') {
      this.pads.guest.x = msg.x;
      this.pads.guest.y = msg.y;
      this.pads.guest.vx = msg.vx || 0;
      this.pads.guest.vy = msg.vy || 0;
    } else if (!this.isHost && msg.kind === 'state') {
      this.pads.host.x = msg.hx;
      this.pads.host.y = msg.hy;
      this.puck.x = msg.px;
      this.puck.y = msg.py;
      this.scores = msg.scores || this.scores;
      this.updateHudScores();
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'win') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '5골 달성' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.w, this.h);
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(this.w / 2, 0); g.lineTo(this.w / 2, this.h); g.stroke();
    g.beginPath(); g.arc(this.w / 2, this.h / 2, 54, 0, Math.PI * 2); g.stroke();

    // Goals
    g.fillStyle = '#38BDF8';
    g.fillRect(0, this.h / 2 - 65, 6, 130);
    g.fillStyle = '#FB7185';
    g.fillRect(this.w - 6, this.h / 2 - 65, 6, 130);

    // Pads
    g.fillStyle = '#0071E3';
    g.beginPath(); g.arc(this.pads.host.x, this.pads.host.y, this.padR, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FF3B30';
    g.beginPath(); g.arc(this.pads.guest.x, this.pads.guest.y, this.padR, 0, Math.PI * 2); g.fill();

    // Puck
    g.fillStyle = '#FACC15';
    g.beginPath(); g.arc(this.puck.x, this.puck.y, this.puckR, 0, Math.PI * 2); g.fill();
  }
}

// ============================================================================
// 29. 줄다리기 연타
// ============================================================================
export class TugOfWarGame extends BaseGame {
  init() {
    this.rope = 0; // -100 host win, +100 guest win
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
    this.onKey('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        this._pull(this.mySlot);
      }
    });
  }

  start() {
    this.started = true;
    this.setBanner('스페이스바 또는 버튼을 빠르게 연타해 줄을 당기세요!');
    this.render();
  }

  _pull(slot, remote = false) {
    if (this.finished || !this.started) return;
    this.rope += slot === 'host' ? -7 : 7;
    this.scores.host = Math.max(0, Math.round(50 - this.rope / 2));
    this.scores.guest = Math.max(0, Math.round(50 + this.rope / 2));
    this.updateHudScores();
    sound.play('click');
    if (!remote) this.sendGameEvent('pull', { slot });
    this.render();
    if (this.rope <= -100 || this.rope >= 100) {
      const winnerSlot = this.rope <= -100 ? 'host' : 'guest';
      this.finishGame({ winnerSlot, reason: '줄다리기 승리!' });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'pull') this._pull(evt.slot, true);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const pct = Math.max(0, Math.min(100, 50 + this.rope / 2));
    const bar = document.createElement('div');
    bar.style.height = '26px';
    bar.style.borderRadius = '13px';
    bar.style.background = 'linear-gradient(90deg, #0071E3 ' + pct + '%, #FF3B30 ' + pct + '%)';
    bar.style.border = '1px solid var(--border-strong)';
    this.panel.appendChild(bar);

    const btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.style.height = '64px';
    btn.style.fontSize = '1.15rem';
    btn.textContent = '당기기! (Space / 클릭)';
    this.on(btn, 'click', () => this._pull(this.mySlot));
    this.panel.appendChild(btn);
  }
}

// ============================================================================
// 30. 스모 밀어내기 (2인)
// ============================================================================
export class SumoPushGame extends BaseGame {
  init() {
    this.w = 460;
    this.h = 460;
    this.ringR = 190;
    this.createCanvas(this.w, this.h);
    this.state = {
      host: { x: 165, y: 230, vx: 0, vy: 0 },
      guest: { x: 295, y: 230, vx: 0, vy: 0 }
    };
    this.lastSync = 0;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
    const pad = document.createElement('div');
    pad.className = 'touch-pad';
    [['←', 'ArrowLeft'], ['↑', 'ArrowUp'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']].forEach(([lbl, k]) => {
      const b = document.createElement('button');
      b.className = 'pad-btn'; b.textContent = lbl;
      this.on(b, 'pointerdown', () => this.keysDown.add(k));
      this.on(b, 'pointerup', () => this.keysDown.delete(k));
      pad.appendChild(b);
    });
    this.stage.appendChild(pad);
  }

  start() {
    this.started = true;
    this.setBanner('방향키/WASD로 상대를 원형 링 밖으로 밀어내세요!');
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
    const acc = 640 * dt;
    const me = this.state[this.mySlot];
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.vx -= acc;
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.vx += acc;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) me.vy -= acc;
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) me.vy += acc;

    if (!this.isHost) {
      me.x += me.vx * dt; me.y += me.vy * dt;
      me.vx *= 0.9; me.vy *= 0.9;
      if (now - this.lastSync > 50) {
        this.lastSync = now;
        this.sendRealtime({ kind: 'pos', x: me.x, y: me.y, vx: me.vx, vy: me.vy });
      }
      return;
    }

    for (const s of ['host', 'guest']) {
      const p = this.state[s];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.9; p.vy *= 0.9;
    }
    const a = this.state.host, b = this.state.guest;
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 44 && dist > 0.01) {
      const nx = dx / dist, ny = dy / dist;
      const push = (44 - dist) * 0.5;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const imp = 150;
      a.vx -= nx * imp; a.vy -= ny * imp;
      b.vx += nx * imp; b.vy += ny * imp;
      sound.play('hit');
    }

    for (const s of ['host', 'guest']) {
      const p = this.state[s];
      if (Math.hypot(p.x - 230, p.y - 230) > this.ringR) {
        const winnerSlot = s === 'host' ? 'guest' : 'host';
        this.scores[winnerSlot] = 1;
        this.updateHudScores();
        this.sendGameEvent('ko', { winnerSlot });
        this.finishGame({ winnerSlot, reason: '링 아웃!' });
        return;
      }
    }

    if (now - this.lastSync > 50) {
      this.lastSync = now;
      this.sendRealtime({ kind: 'state', state: this.state });
    }
  }

  onRealtimeData(_from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos') {
      this.state.guest.x = msg.x; this.state.guest.y = msg.y;
      this.state.guest.vx = msg.vx; this.state.guest.vy = msg.vy;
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
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '링 아웃!' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = '#1E293B';
    g.beginPath(); g.arc(230, 230, this.ringR, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#F59E0B'; g.lineWidth = 4; g.stroke();
    for (const s of ['host', 'guest']) {
      const p = this.state[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, 22, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 31. 탱크 대결 (도탄 포탄 · 3 HP)
// ============================================================================
export class TankDuelGame extends BaseGame {
  init() {
    this.w = 560;
    this.h = 380;
    this.createCanvas(this.w, this.h);
    this.tanks = {
      host: { x: 70, y: 190, angle: 0, hp: 3 },
      guest: { x: 490, y: 190, angle: Math.PI, hp: 3 }
    };
    this.bullets = [];
    this.cooldown = 0;
    this.onKey('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        this._fire(this.mySlot);
      }
    });
    this.onKey('keyup', () => {});
    this.on(this.canvas, 'pointerdown', (e) => {
      const pt = this.getCanvasPoint(e);
      const t = this.tanks[this.mySlot];
      t.angle = Math.atan2(pt.y - t.y, pt.x - t.x);
      this._fire(this.mySlot);
    });
  }

  _fire(slot, remote = false) {
    if (this.finished || !this.started) return;
    const t = this.tanks[slot];
    if (!remote && performance.now() < this.cooldown) return;
    if (!remote) {
      this.cooldown = performance.now() + 450;
      this.sendGameEvent('fire', { slot, x: t.x, y: t.y, angle: t.angle });
    }
    this.bullets.push({
      owner: slot,
      x: t.x + Math.cos(t.angle) * 20,
      y: t.y + Math.sin(t.angle) * 20,
      vx: Math.cos(t.angle) * 320,
      vy: Math.sin(t.angle) * 320,
      bounces: 2
    });
    sound.play('hit');
  }

  start() {
    this.started = true;
    this.setBanner('WASD/방향키 이동 · 클릭 또는 Space로 사격 (도탄 가능)');
    let last = performance.now();
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this._step(dt);
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      const t = this.tanks[this.mySlot];
      this.sendRealtime({ kind: 'tank', x: t.x, y: t.y, angle: t.angle });
    }, 60);
  }

  _step(dt) {
    const me = this.tanks[this.mySlot];
    let dx = 0, dy = 0;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) dx -= 1;
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) dx += 1;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('w')) dy -= 1;
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('s')) dy += 1;
    if (dx || dy) {
      me.x = Math.max(24, Math.min(this.w - 24, me.x + dx * 160 * dt));
      me.y = Math.max(24, Math.min(this.h - 24, me.y + dy * 160 * dt));
      me.angle = Math.atan2(dy, dx);
    }

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < 6 || b.x > this.w - 6) {
        if (b.bounces-- > 0) b.vx *= -1; else { this.bullets.splice(i, 1); continue; }
      }
      if (b.y < 6 || b.y > this.h - 6) {
        if (b.bounces-- > 0) b.vy *= -1; else { this.bullets.splice(i, 1); continue; }
      }
      const targetSlot = b.owner === 'host' ? 'guest' : 'host';
      const tgt = this.tanks[targetSlot];
      if (Math.hypot(b.x - tgt.x, b.y - tgt.y) < 20) {
        this.bullets.splice(i, 1);
        if (this.isHost) {
          tgt.hp--;
          this.scores.host = 3 - this.tanks.guest.hp;
          this.scores.guest = 3 - this.tanks.host.hp;
          this.updateHudScores();
          this.sendGameEvent('hp', { hostHp: this.tanks.host.hp, guestHp: this.tanks.guest.hp });
          if (tgt.hp <= 0) {
            this.finishGame({ winnerSlot: b.owner, reason: '상대 탱크 격파!' });
          }
        }
      }
    }
  }

  onRealtimeData(from, msg) {
    if (msg?.kind === 'tank' && this.tanks[from]) {
      this.tanks[from].x = msg.x;
      this.tanks[from].y = msg.y;
      this.tanks[from].angle = msg.angle;
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'fire') {
      this.tanks[evt.slot].x = evt.x;
      this.tanks[evt.slot].y = evt.y;
      this.tanks[evt.slot].angle = evt.angle;
      this._fire(evt.slot, true);
    } else if (evt.actionType === 'hp') {
      this.tanks.host.hp = evt.hostHp;
      this.tanks.guest.hp = evt.guestHp;
      this.scores.host = 3 - evt.guestHp;
      this.scores.guest = 3 - evt.hostHp;
      this.updateHudScores();
      if (evt.hostHp <= 0 || evt.guestHp <= 0) {
        this.finishGame({ winnerSlot: evt.hostHp <= 0 ? 'guest' : 'host', reason: '상대 탱크 격파!' });
      }
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.w, this.h);
    // Center obstacle
    g.fillStyle = '#334155';
    g.fillRect(this.w / 2 - 18, this.h / 2 - 60, 36, 120);

    for (const s of ['host', 'guest']) {
      const t = this.tanks[s];
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(t.x, t.y, 16, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#FFFFFF'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(t.x, t.y); g.lineTo(t.x + Math.cos(t.angle) * 22, t.y + Math.sin(t.angle) * 22); g.stroke();
    }
    g.fillStyle = '#FACC15';
    for (const b of this.bullets) {
      g.beginPath(); g.arc(b.x, b.y, 5, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 32. 뱀 대결 (트론 2인/3인/4인 공용)
// ============================================================================
export class TronSnakeGame extends BaseGame {
  init() {
    this.cols = 32;
    this.rows = 24;
    this.grid = Array.from({ length: this.rows }, () => new Array(this.cols).fill(null));
    const starts = [
      { r: 12, c: 5, dr: 0, dc: 1 },
      { r: 12, c: 26, dr: 0, dc: -1 },
      { r: 5, c: 16, dr: 1, dc: 0 },
      { r: 18, c: 16, dr: -1, dc: 0 }
    ];
    this.snakes = {};
    this.players.forEach((s, i) => {
      const st = starts[i];
      this.snakes[s] = { ...st, alive: true };
      this.grid[st.r][st.c] = s;
    });
    this.createCanvas(512, 384);
    const setDir = (dr, dc) => {
      const me = this.snakes[this.mySlot];
      if (!me || !me.alive || (me.dr === -dr && me.dc === -dc)) return;
      me.dr = dr; me.dc = dc;
      this.sendGameEvent('dir', { slot: this.mySlot, dr, dc });
    };
    this.onKey('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); setDir(-1, 0); }
      else if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); setDir(1, 0); }
      else if (e.key === 'ArrowLeft' || e.key === 'a') { e.preventDefault(); setDir(0, -1); }
      else if (e.key === 'ArrowRight' || e.key === 'd') { e.preventDefault(); setDir(0, 1); }
    });
  }

  start() {
    this.started = true;
    this.setBanner('방향키/WASD로 궤적을 피해 끝까지 생존하세요');
    this.setInterval(() => {
      if (this.finished || !this.isHost) return;
      for (const s of this.players) {
        const sn = this.snakes[s];
        if (!sn.alive) continue;
        sn.r += sn.dr; sn.c += sn.dc;
        if (sn.r < 0 || sn.r >= this.rows || sn.c < 0 || sn.c >= this.cols || this.grid[sn.r][sn.c]) {
          sn.alive = false;
          sound.play('hit');
        } else {
          this.grid[sn.r][sn.c] = s;
        }
      }
      const alive = this.players.filter((s) => this.snakes[s].alive);
      this.sendGameEvent('tick', { snakes: this.snakes });
      this.render();
      if (alive.length <= 1) {
        const winnerSlot = alive[0] || this.players[0];
        this.scores[winnerSlot] = 1;
        this.updateHudScores();
        this.finishGame({ winnerSlot, reason: '트론 최후 생존!' });
      }
    }, 120);
    this.render();
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'dir' && this.snakes[evt.slot]) {
      this.snakes[evt.slot].dr = evt.dr;
      this.snakes[evt.slot].dc = evt.dc;
    } else if (evt.actionType === 'tick' && !this.isHost) {
      this.snakes = evt.snakes;
      for (const s of this.players) {
        const sn = this.snakes[s];
        if (sn.alive && this.grid[sn.r]?.[sn.c] === null) this.grid[sn.r][sn.c] = s;
      }
      const alive = this.players.filter((s) => this.snakes[s].alive);
      this.render();
      if (alive.length <= 1) {
        const winnerSlot = alive[0] || this.players[0];
        this.scores[winnerSlot] = 1;
        this.updateHudScores();
        this.finishGame({ winnerSlot, reason: '트론 최후 생존!' });
      }
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    const cw = this.width / this.cols;
    const ch = this.height / this.rows;
    g.fillStyle = '#050814';
    g.fillRect(0, 0, this.width, this.height);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const s = this.grid[r][c];
      if (s) {
        g.fillStyle = this.getPlayerColor(s);
        g.fillRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
      }
    }
  }
}

// ============================================================================
// 33. 두더지 잡기 (2/3/4인 공용)
// ============================================================================
export class WhackMoleGame extends BaseGame {
  init() {
    this.moles = new Array(9).fill(0); // 0=empty, 1=normal(+1), 2=gold(+3)
    this.timeLeft = 25;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    if (this.isHost) {
      this.setInterval(() => {
        if (this.finished) return;
        const next = new Array(9).fill(0);
        const i1 = randInt(0, 8), i2 = randInt(0, 8);
        next[i1] = Math.random() < 0.22 ? 2 : 1;
        next[i2] = 1;
        this.moles = next;
        this.sendGameEvent('moles', { moles: next });
        this.render();
      }, 850);
    }
    this.setInterval(() => {
      if (this.finished) return;
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      this.setBanner(`남은 시간 ${this.timeLeft}초 · 두더지를 빠르게 터치하세요!`);
      if (this.timeLeft === 0) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '두더지 잡기 종료' });
      }
    }, 1000);
    this.render();
  }

  _whack(idx, slot, remote = false) {
    const val = this.moles[idx];
    if (!val || this.finished) return;
    this.moles[idx] = 0;
    this.scores[slot] = (this.scores[slot] || 0) + (val === 2 ? 3 : 1);
    this.updateHudScores();
    sound.play('score');
    if (!remote) this.sendGameEvent('whack', { idx, slot });
    this.render();
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'moles') { this.moles = evt.moles; this.render(); }
    else if (evt.actionType === 'whack') this._whack(evt.idx, evt.slot, true);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
    grid.style.gap = '10px';
    this.moles.forEach((m, idx) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.style.height = '84px';
      b.style.fontSize = '1.7rem';
      b.textContent = m === 2 ? '🌟🐹' : m === 1 ? '🐹' : '🕳️';
      this.on(b, 'click', () => this._whack(idx, this.mySlot));
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 34. 운석 피하기 (2/3/4인 공용)
// ============================================================================
export class MeteorDodgeGame extends BaseGame {
  init() {
    this.w = 500;
    this.h = 400;
    this.createCanvas(this.w, this.h);
    this.pos = {};
    this.alive = {};
    this.players.forEach((s, i) => {
      this.pos[s] = { x: 100 + i * 95, y: this.h - 36 };
      this.alive[s] = true;
    });
    this.meteors = [];
    this.elapsed = 0;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
    this.on(this.canvas, 'pointermove', (e) => {
      if (!this.alive[this.mySlot] || this.finished) return;
      const pt = this.getCanvasPoint(e);
      this.pos[this.mySlot].x = Math.max(18, Math.min(this.w - 18, pt.x));
    });
  }

  start() {
    this.started = true;
    this.setBanner('좌우 이동 또는 드래그로 떨어지는 운석을 피하세요!');
    let last = performance.now();
    let spawnAcc = 0;
    const loop = (now) => {
      if (this.finished) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.elapsed += dt;
      const me = this.pos[this.mySlot];
      if (this.alive[this.mySlot]) {
        if (this.keysDown.has('ArrowLeft') || this.keysDown.has('a')) me.x = Math.max(18, me.x - 280 * dt);
        if (this.keysDown.has('ArrowRight') || this.keysDown.has('d')) me.x = Math.min(this.w - 18, me.x + 280 * dt);
      }
      if (this.isHost) {
        spawnAcc += dt;
        if (spawnAcc > 0.34) {
          spawnAcc = 0;
          this.meteors.push({ x: 20 + Math.random() * (this.w - 40), y: -12, vy: 180 + this.elapsed * 12, r: 12 });
        }
        for (let i = this.meteors.length - 1; i >= 0; i--) {
          const m = this.meteors[i];
          m.y += m.vy * dt;
          if (m.y > this.h + 20) { this.meteors.splice(i, 1); continue; }
          for (const s of this.players) {
            if (this.alive[s] && Math.hypot(m.x - this.pos[s].x, m.y - this.pos[s].y) < m.r + 14) {
              this.alive[s] = false;
              sound.play('hit');
            }
          }
        }
        const aliveList = this.players.filter((s) => this.alive[s]);
        if (aliveList.length <= 1) {
          const winnerSlot = aliveList[0] || this.players[0];
          this.scores[winnerSlot] = Math.round(this.elapsed * 10);
          this.updateHudScores();
          this.sendGameEvent('end', { winnerSlot, scores: this.scores });
          this.finishGame({ winnerSlot, reason: '운석 서바이벌 최후 생존!' });
          return;
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
    this.setInterval(() => {
      if (this.finished) return;
      if (this.isHost) {
        this.sendRealtime({ kind: 'state', meteors: this.meteors, pos: this.pos, alive: this.alive });
      } else {
        this.sendRealtime({ kind: 'pos', x: this.pos[this.mySlot].x });
      }
    }, 60);
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'pos' && this.pos[from]) this.pos[from].x = msg.x;
    else if (!this.isHost && msg.kind === 'state') {
      this.meteors = msg.meteors;
      this.alive = msg.alive;
      for (const s of this.players) if (s !== this.mySlot && msg.pos[s]) this.pos[s] = msg.pos[s];
    }
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'rt_delta') this.onRealtimeData(evt.fromSlot, evt);
    else if (evt.actionType === 'end') {
      this.scores = evt.scores || this.scores;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.winnerSlot, reason: '운석 서바이벌 최후 생존!' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = '#F97316';
    for (const m of this.meteors) {
      g.beginPath(); g.arc(m.x, m.y, m.r, 0, Math.PI * 2); g.fill();
    }
    for (const s of this.players) {
      if (!this.alive[s]) continue;
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(this.pos[s].x, this.pos[s].y, 14, 0, Math.PI * 2); g.fill();
    }
  }
}

// ============================================================================
// 35. 반응속도 대결 (2/3/4인 공용)
// ============================================================================
export class ReactionDuelGame extends BaseGame {
  init() {
    this.round = 1;
    this.greenAt = 0;
    this.results = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this._startRound();
  }

  _startRound() {
    this.greenAt = 0;
    this.results = {};
    this.setBanner(`라운드 ${this.round}/3 · 초록불이 켜지면 즉시 클릭!`);
    this.render();
    const delay = 1400 + Math.floor(this.rng() * 2000);
    this.setTimeout(() => {
      if (this.finished) return;
      this.greenAt = performance.now();
      sound.play('start');
      this.render();
    }, delay);
  }

  _record(ms, slot) {
    if (this.results[slot] != null || this.finished) return;
    this.results[slot] = ms;
    if (this.players.every((s) => this.results[s] != null)) {
      let bestSlot = this.players[0];
      let bestMs = Infinity;
      for (const s of this.players) {
        if (this.results[s] < bestMs) { bestMs = this.results[s]; bestSlot = s; }
      }
      this.scores[bestSlot] = (this.scores[bestSlot] || 0) + 1;
      this.updateHudScores();
      sound.play('score');
      if (this.round >= 3) {
        const sorted = this.computeRankings(null);
        this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: `최고 반응 ${bestMs}ms` });
      } else {
        this.round++;
        this.setTimeout(() => this._startRound(), 900);
      }
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'react') this._record(evt.ms, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const isGreen = this.greenAt > 0;
    const btn = document.createElement('button');
    btn.className = 'btn';
    btn.style.height = '180px';
    btn.style.fontSize = '1.35rem';
    btn.style.background = isGreen ? '#22C55E' : '#EF4444';
    btn.style.color = '#FFFFFF';
    btn.textContent = this.results[this.mySlot] != null
      ? `내 기록: ${this.results[this.mySlot]}ms (상대 대기 중)`
      : isGreen ? '지금 클릭!' : '초록불 대기 중...';
    this.on(btn, 'click', () => {
      if (this.results[this.mySlot] != null || this.finished) return;
      const ms = isGreen ? Math.max(1, Math.round(performance.now() - this.greenAt)) : 9999;
      this._record(ms, this.mySlot);
      this.sendGameEvent('react', { ms, slot: this.mySlot });
    });
    this.panel.appendChild(btn);
  }
}

// ============================================================================
// 36. 타자 대결 (2/3/4인 공용)
// ============================================================================
export class TypingDuelGame extends BaseGame {
  init() {
    const phrases = [
      '빠른 손끝이 승부를 가른다',
      '듀얼 아레나 챔피언 도전',
      '정확하고 신속한 타자 실력',
      '끝까지 포기하지 않는 승부사'
    ];
    this.target = phrases[Math.floor(this.rng() * phrases.length)];
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('제시 문장을 정확하게 먼저 입력하세요!');
    this.render();
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'prog') {
      this.scores[evt.slot] = evt.pct;
      this.updateHudScores();
    } else if (evt.actionType === 'done') {
      this.scores[evt.slot] = 100;
      this.updateHudScores();
      this.finishGame({ winnerSlot: evt.slot, reason: '타자 레이스 1등!' });
    }
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const box = document.createElement('div');
    box.style.fontSize = '1.35rem';
    box.style.fontWeight = '700';
    box.style.textAlign = 'center';
    box.textContent = this.target;
    this.panel.appendChild(box);

    const inp = document.createElement('input');
    inp.className = 'input';
    inp.placeholder = '여기에 그대로 입력하세요';
    this.on(inp, 'input', () => {
      if (this.finished) return;
      const val = inp.value;
      let match = 0;
      while (match < val.length && val[match] === this.target[match]) match++;
      const pct = Math.round((match / this.target.length) * 100);
      this.scores[this.mySlot] = pct;
      this.updateHudScores();
      this.sendGameEvent('prog', { slot: this.mySlot, pct });
      if (val === this.target) {
        sound.play('win');
        this.sendGameEvent('done', { slot: this.mySlot });
        this.finishGame({ winnerSlot: this.mySlot, reason: '타자 레이스 1등!' });
      }
    });
    this.panel.appendChild(inp);
  }
}

// ============================================================================
// 37. 암산 스피드 (2/3/4인 공용)
// ============================================================================
export class MentalMathGame extends BaseGame {
  init() {
    this.questions = Array.from({ length: 10 }, () => {
      const a = randInt(4, 25, this.rng);
      const b = randInt(3, 19, this.rng);
      const mul = this.rng() < 0.35;
      const ans = mul ? (a % 12 + 2) * (b % 9 + 2) : a + b;
      const text = mul ? `${a % 12 + 2} × ${b % 9 + 2}` : `${a} + ${b}`;
      const opts = shuffle([ans, ans + 2, ans - 3, ans + 7], this.rng);
      return { text, ans, opts };
    });
    this.qIdx = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('문제 1/10 · 정답을 가장 먼저 맞히세요!');
    this.render();
  }

  _answer(opt, slot) {
    if (this.finished) return;
    const q = this.questions[this.qIdx];
    if (!q || opt !== q.ans) return;
    this.scores[slot] = (this.scores[slot] || 0) + 1;
    this.updateHudScores();
    sound.play('score');
    this.qIdx++;
    if (this.qIdx >= this.questions.length) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '암산 10문제 완료' });
      return;
    }
    this.setBanner(`문제 ${this.qIdx + 1}/10`);
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'ans') this._answer(evt.opt, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const q = this.questions[this.qIdx];
    if (!q) return;
    const title = document.createElement('div');
    title.style.fontSize = '2rem';
    title.style.fontWeight = '700';
    title.style.textAlign = 'center';
    title.textContent = `${q.text} = ?`;
    this.panel.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    q.opts.forEach((o) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = String(o);
      this.on(b, 'click', () => {
        if (o === q.ans) {
          this._answer(o, this.mySlot);
          this.sendGameEvent('ans', { opt: o, slot: this.mySlot });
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
// 38. 승부차기 (5라운드 키커/키퍼 교대)
// ============================================================================
export class PenaltyShootoutGame extends BaseGame {
  init() {
    this.round = 1;
    this.kicker = 'host';
    this.picks = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.stage.innerHTML = '';
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this._updateBanner();
    this.render();
  }

  _updateBanner() {
    const role = this.kicker === this.mySlot ? '키커 (슛 방향 선택)' : '골키퍼 (방어 방향 선택)';
    this.setBanner(`라운드 ${this.round}/5 · ${role}`);
  }

  _pick(dir, slot) {
    if (this.picks[slot] || this.finished) return;
    this.picks[slot] = dir;
    if (this.picks.host && this.picks.guest) {
      const keeper = this.kicker === 'host' ? 'guest' : 'host';
      const goal = this.picks[this.kicker] !== this.picks[keeper];
      if (goal) {
        this.scores[this.kicker]++;
        sound.play('score');
      } else {
        sound.play('hit');
      }
      this.updateHudScores();
      if (this.round >= 5 && this.scores.host !== this.scores.guest) {
        this.finishGame({ winnerSlot: this.scores.host > this.scores.guest ? 'host' : 'guest', reason: `승부차기 ${this.scores.host}:${this.scores.guest}` });
        return;
      }
      this.round++;
      this.kicker = keeper;
      this.picks = {};
      this._updateBanner();
    }
    this.render();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'pk') this._pick(evt.dir, evt.slot);
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'choice-grid';
    [['left', '⬅️ 왼쪽'], ['center', '⬆️ 가운데'], ['right', '➡️ 오른쪽']].forEach(([d, lbl]) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = lbl;
      b.disabled = Boolean(this.picks[this.mySlot]) || this.finished;
      this.on(b, 'click', () => {
        this._pick(d, this.mySlot);
        this.sendGameEvent('pk', { dir: d, slot: this.mySlot });
      });
      grid.appendChild(b);
    });
    this.panel.appendChild(grid);
  }
}

// ============================================================================
// 39. 바람 활쏘기 대결
// ============================================================================
export class WindArcheryGame extends BaseGame {
  init() {
    this.turn = 'host';
    this.shotCount = { host: 0, guest: 0 };
    this.wind = randInt(-4, 4, this.rng);
    this.aimX = 0;
    this.dir = 1;
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    this.createCanvas(420, 260);
    const canvas = this.canvas;
    this.stage.innerHTML = '';
    this.stage.appendChild(canvas);
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 바람 ${this.wind >= 0 ? '→' : '←'} ${Math.abs(this.wind)}`);
    this.setInterval(() => {
      if (this.finished) return;
      this.aimX += this.dir * 5;
      if (this.aimX > 140) this.dir = -1;
      if (this.aimX < -140) this.dir = 1;
      this.render();
    }, 24);
    this._renderBtn();
  }

  _shoot(hitX, slot) {
    const dist = Math.abs(hitX);
    const pts = Math.max(0, Math.round(10 - dist / 14));
    this.scores[slot] += pts;
    this.shotCount[slot]++;
    this.updateHudScores();
    sound.play(pts >= 8 ? 'score' : 'place');
    if (this.shotCount.host >= 5 && this.shotCount.guest >= 5) {
      this.finishGame({ winnerSlot: this.scores.host === this.scores.guest ? null : this.scores.host > this.scores.guest ? 'host' : 'guest', reason: `총점 ${this.scores.host} : ${this.scores.guest}` });
      return;
    }
    this.turn = slot === 'host' ? 'guest' : 'host';
    this.wind = randInt(-4, 4, this.rng);
    this.setBanner(`${this.getPlayerName(this.turn)} 차례 · 바람 ${this.wind >= 0 ? '→' : '←'} ${Math.abs(this.wind)} · 방금 ${pts}점`);
    this._renderBtn();
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'shoot') this._shoot(evt.hitX, evt.slot);
  }

  _renderBtn() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = '활 쏘기!';
    b.disabled = this.turn !== this.mySlot || this.finished;
    this.on(b, 'click', () => {
      const hitX = this.aimX + this.wind * 12;
      this.sendGameEvent('shoot', { hitX, slot: this.mySlot });
      this._shoot(hitX, this.mySlot);
    });
    this.panel.appendChild(b);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.width, this.height);
    const cx = this.width / 2, cy = this.height / 2;
    [90, 65, 40, 18].forEach((r, i) => {
      g.fillStyle = ['#FFFFFF', '#38BDF8', '#EF4444', '#FACC15'][i];
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    });
    g.strokeStyle = '#10B981'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx + this.aimX, cy, 10, 0, Math.PI * 2); g.stroke();
  }
}

// ============================================================================
// 40. 벽돌깨기 스피드 배틀
// ============================================================================
export class BrickBreakerGame extends BaseGame {
  init() {
    this.w = 400;
    this.h = 360;
    this.createCanvas(this.w, this.h);
    this.padX = 200;
    this.ball = { x: 200, y: 260, vx: 3.1, vy: -3.2 };
    this.bricks = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) {
      this.bricks.push({ x: 16 + c * 46, y: 28 + r * 24, w: 42, h: 18, alive: true });
    }
    this.on(this.canvas, 'pointermove', (e) => {
      const pt = this.getCanvasPoint(e);
      this.padX = Math.max(40, Math.min(this.w - 40, pt.x));
    });
  }

  start() {
    this.started = true;
    this.setBanner('마우스/터치로 패들을 움직여 벽돌 32개를 먼저 모두 깨세요!');
    const loop = () => {
      if (this.finished) return;
      this.ball.x += this.ball.vx;
      this.ball.y += this.ball.vy;
      if (this.ball.x < 8 || this.ball.x > this.w - 8) this.ball.vx *= -1;
      if (this.ball.y < 8) this.ball.vy = Math.abs(this.ball.vy);
      if (this.ball.y >= this.h - 26 && Math.abs(this.ball.x - this.padX) < 46) {
        this.ball.vy = -Math.abs(this.ball.vy);
        this.ball.vx += (this.ball.x - this.padX) * 0.05;
        sound.play('hit');
      }
      if (this.ball.y > this.h + 10) {
        this.ball = { x: this.padX, y: 260, vx: 2.8, vy: -3.1 };
      }
      for (const br of this.bricks) {
        if (br.alive && this.ball.x > br.x && this.ball.x < br.x + br.w && this.ball.y > br.y && this.ball.y < br.y + br.h) {
          br.alive = false;
          this.ball.vy *= -1;
          this.scores[this.mySlot]++;
          this.updateHudScores();
          sound.play('score');
          this.sendGameEvent('prog', { slot: this.mySlot, score: this.scores[this.mySlot] });
          if (this.scores[this.mySlot] >= this.bricks.length) {
            this.sendGameEvent('win', { slot: this.mySlot });
            this.finishGame({ winnerSlot: this.mySlot, reason: '모든 벽돌 파괴!' });
            return;
          }
        }
      }
      this.render();
      this.raf(loop);
    };
    this.raf(loop);
  }

  onRemoteEvent(evt) {
    if (!evt) return;
    if (evt.actionType === 'prog') {
      this.scores[evt.slot] = evt.score;
      this.updateHudScores();
    } else if (evt.actionType === 'win') {
      this.finishGame({ winnerSlot: evt.slot, reason: '상대가 먼저 완파했습니다' });
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#090D16';
    g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = '#38BDF8';
    for (const br of this.bricks) if (br.alive) g.fillRect(br.x, br.y, br.w, br.h);
    g.fillStyle = '#FFFFFF';
    g.fillRect(this.padX - 40, this.h - 20, 80, 10);
    g.fillStyle = '#FACC15';
    g.beginPath(); g.arc(this.ball.x, this.ball.y, 7, 0, Math.PI * 2); g.fill();
  }
}

// ============================================================================
// 41. 스피드 다트 (2/3/4인 공용 · X/Y 조준 멈추기 5발)
// ============================================================================
export class SpeedDartsGame extends BaseGame {
  init() {
    this.createCanvas(360, 360);
    this.phase = 'x'; // 'x' -> 'y'
    this.aimX = 180;
    this.aimY = 180;
    this.dx = 4.5;
    this.dy = 4.5;
    this.shots = 0;
    this.done = {};
    this.panel = document.createElement('div');
    this.panel.className = 'dom-board-panel';
    const canvas = this.canvas;
    this.stage.innerHTML = '';
    this.stage.appendChild(canvas);
    this.stage.appendChild(this.panel);
  }

  start() {
    this.started = true;
    this.setBanner('다트 5발! X축과 Y축 조준선을 타이밍에 맞춰 멈추세요');
    this.setInterval(() => {
      if (this.finished) return;
      if (this.phase === 'x') {
        this.aimX += this.dx;
        if (this.aimX > 330 || this.aimX < 30) this.dx *= -1;
      } else {
        this.aimY += this.dy;
        if (this.aimY > 330 || this.aimY < 30) this.dy *= -1;
      }
      this.render();
    }, 20);
    this._renderBtn();
  }

  _lock() {
    if (this.finished || this.done[this.mySlot]) return;
    if (this.phase === 'x') {
      this.phase = 'y';
      sound.play('click');
      this._renderBtn();
      return;
    }
    const dist = Math.hypot(this.aimX - 180, this.aimY - 180);
    const pts = Math.max(1, Math.round(50 - dist / 3.4));
    this.scores[this.mySlot] += pts;
    this.shots++;
    this.updateHudScores();
    sound.play('score');
    this.sendGameEvent('score', { slot: this.mySlot, score: this.scores[this.mySlot], done: this.shots >= 5 });
    this.phase = 'x';
    if (this.shots >= 5) {
      this.done[this.mySlot] = true;
      this._checkAllDone();
    }
    this._renderBtn();
  }

  _checkAllDone() {
    if (this.players.every((s) => this.done[s])) {
      const sorted = this.computeRankings(null);
      this.finishGame({ winnerSlot: sorted[0], rankings: sorted, reason: '다트 5발 합산 종료' });
    }
  }

  onRemoteEvent(evt) {
    if (evt?.actionType === 'score') {
      this.scores[evt.slot] = evt.score;
      if (evt.done) this.done[evt.slot] = true;
      this.updateHudScores();
      this._checkAllDone();
    }
  }

  _renderBtn() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn btn-primary';
    b.textContent = this.done[this.mySlot]
      ? '5발 완료! 다른 플레이어 대기 중...'
      : `${this.shots + 1}/5발 · ${this.phase === 'x' ? 'X축 멈추기' : 'Y축 멈추기 & 발사'}`;
    b.disabled = Boolean(this.done[this.mySlot]) || this.finished;
    this.on(b, 'click', () => this._lock());
    this.panel.appendChild(b);
  }

  render() {
    const g = this.g;
    if (!g) return;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, 360, 360);
    [150, 110, 70, 30].forEach((r, i) => {
      g.fillStyle = ['#1E293B', '#38BDF8', '#EF4444', '#FACC15'][i];
      g.beginPath(); g.arc(180, 180, r, 0, Math.PI * 2); g.fill();
    });
    g.strokeStyle = '#10B981'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(this.aimX, 0); g.lineTo(this.aimX, 360); g.stroke();
    if (this.phase === 'y') {
      g.beginPath(); g.moveTo(0, this.aimY); g.lineTo(360, this.aimY); g.stroke();
    }
  }
}
