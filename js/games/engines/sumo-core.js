/**
 * 스모(밀어내기) 공통 규칙 — 2인·3인·4인이 함께 쓴다.
 * 움직임과 부딪힘은 방장 컴퓨터가 한꺼번에 계산하고, 다른 사람은 누른 방향만 보낸다.
 * (각자 자기 위치를 계산하면 방장만 유리해지거나 밀쳐도 튕겨 나가지 않는다.)
 */

import { BaseGame } from '../base-game.js';
import { sound } from '../../utils/sound.js';

export class SumoGame extends BaseGame {
  /** 하위 클래스가 크기를 정한다 */
  get cfg() {
    return { size: 480, ringR: 205, bodyR: 20, startR: 105, accel: 620, bump: 130, winReason: '최후 생존!' };
  }

  init() {
    const { size, startR } = this.cfg;
    this.w = size;
    this.h = size;
    this.ringR = this.cfg.ringR;
    this.createCanvas(size, size);
    this.state = {};
    this.inputs = {};
    this.players.forEach((s, i) => {
      const ang = Math.PI + (Math.PI * 2 * i) / this.players.length;
      this.state[s] = {
        x: size / 2 + Math.cos(ang) * startR,
        y: size / 2 + Math.sin(ang) * startR,
        vx: 0,
        vy: 0,
        alive: true
      };
      this.inputs[s] = { dx: 0, dy: 0, at: 0 };
    });
    this.lastSync = 0;
    this.elapsed = 0;
    this.onKey('keydown', () => {});
    this.onKey('keyup', () => {});
    const pad = document.createElement('div');
    pad.className = 'touch-pad';
    [['←', 'ArrowLeft'], ['↑', 'ArrowUp'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']].forEach(([lbl, k]) => {
      const b = document.createElement('button');
      b.className = 'pad-btn';
      b.textContent = lbl;
      this.on(b, 'pointerdown', () => this.keysDown.add(k));
      for (const evt of ['pointerup', 'pointerleave', 'pointercancel']) this.on(b, evt, () => this.keysDown.delete(k));
      pad.appendChild(b);
    });
    this.stage.appendChild(pad);
  }

  start() {
    this.started = true;
    this.setBanner('방향키/WASD로 상대를 원형 링 밖으로 밀어내세요! (20초 뒤부터 링이 작아집니다)');
    this.runLoop((dt, now) => this._step(dt, now));
  }

  _myInput() {
    const k = this.keysDown;
    return {
      dx: (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0),
      dy: (k.has('ArrowDown') || k.has('s') ? 1 : 0) - (k.has('ArrowUp') || k.has('w') ? 1 : 0)
    };
  }

  _setInput(slot, { dx, dy }) {
    const clamp = (v) => Math.max(-1, Math.min(1, Number(v) || 0));
    this.inputs[slot] = { dx: clamp(dx), dy: clamp(dy), at: performance.now() };
  }

  _step(dt, now) {
    if (!this.isHost) {
      for (const s of this.players) {
        const p = this.state[s];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (now - this.lastSync > 50) {
        this.lastSync = now;
        this.sendRealtime({ kind: 'in', ...this._myInput() });
      }
      return;
    }

    const { size, bodyR, accel, bump, winReason } = this.cfg;
    this._setInput(this.mySlot, this._myInput());
    // 20초가 지나면 링이 점점 작아져서 반드시 승부가 난다.
    this.elapsed += dt;
    this.ringR = Math.max(bodyR, this.cfg.ringR - Math.max(0, this.elapsed - 20) * 4);
    const wasAlive = this.players.filter((s) => this.state[s].alive);
    const friction = Math.pow(0.9, dt * 60);
    for (const s of wasAlive) {
      const p = this.state[s];
      const inp = this.inputs[s];
      if (now - inp.at < 1500) {
        p.vx += inp.dx * accel * dt;
        p.vy += inp.dy * accel * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= friction;
      p.vy *= friction;
    }

    for (let i = 0; i < wasAlive.length; i++) {
      for (let j = i + 1; j < wasAlive.length; j++) {
        const a = this.state[wasAlive[i]];
        const b = this.state[wasAlive[j]];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= bodyR * 2 || d < 0.01) continue;
        const nx = dx / d, ny = dy / d;
        const push = (bodyR * 2 - d) * 0.5;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        a.vx -= nx * bump; a.vy -= ny * bump;
        b.vx += nx * bump; b.vy += ny * bump;
        sound.play('hit');
      }
    }

    for (const s of wasAlive) {
      const p = this.state[s];
      if (Math.hypot(p.x - size / 2, p.y - size / 2) > this.ringR) {
        p.alive = false;
        sound.play('hit');
      }
    }
    const alive = wasAlive.filter((s) => this.state[s].alive);
    if (alive.length <= 1) {
      // 동시에 밀려나면 마지막까지 남아 있던 사람들의 무승부(공동 우승)
      this.finishBySurvival(alive, wasAlive, winReason);
      return;
    }

    if (now - this.lastSync > 50) {
      this.lastSync = now;
      this.sendRealtime({ kind: 'state', state: this.state, ringR: this.ringR });
    }
  }

  onRealtimeData(from, msg) {
    if (!msg) return;
    if (this.isHost && msg.kind === 'in' && this.state[from]) this._setInput(from, msg);
    else if (!this.isHost && msg.kind === 'state' && msg.state) {
      this.state = msg.state;
      this.ringR = msg.ringR || this.ringR;
    }
  }

  render() {
    const g = this.g;
    if (!g) return;
    const c = this.cfg.size / 2;
    g.fillStyle = '#0F172A';
    g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = '#1E293B';
    g.beginPath(); g.arc(c, c, this.ringR, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#F59E0B'; g.lineWidth = 4; g.stroke();
    for (const s of this.players) {
      const p = this.state[s];
      if (!p?.alive) continue;
      g.fillStyle = this.getPlayerColor(s);
      g.beginPath(); g.arc(p.x, p.y, this.cfg.bodyR, 0, Math.PI * 2); g.fill();
    }
  }
}
