/**
 * Web Audio API 프로시저럴 사운드 엔진 (볼륨 조절 + 음소거 지원)
 */

const MUTE_KEY = 'duel_arena_muted';
const VOL_KEY = 'duel_arena_volume';
const HAPTIC_KEY = 'duel_arena_haptic';

class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.8;
    this.hapticEnabled = true;
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
      const v = Number(localStorage.getItem(VOL_KEY));
      if (!Number.isNaN(v) && v >= 0 && v <= 1 && localStorage.getItem(VOL_KEY) !== null) {
        this.volume = v;
      }
      this.hapticEnabled = localStorage.getItem(HAPTIC_KEY) !== '0';
    } catch (_) {}
  }

  setHaptic(flag) {
    this.hapticEnabled = Boolean(flag);
    try {
      localStorage.setItem(HAPTIC_KEY, this.hapticEnabled ? '1' : '0');
    } catch (_) {}
    return this.hapticEnabled;
  }

  vibrate(ms = 12) {
    if (!this.hapticEnabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch (_) {}
  }

  ensureCtx() {
    if (this.muted || this.volume <= 0 || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch (_) {}
    return this.muted;
  }

  setMute(flag) {
    this.muted = Boolean(flag);
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch (_) {}
    return this.muted;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val)));
    try {
      localStorage.setItem(VOL_KEY, String(this.volume));
    } catch (_) {}
    return this.volume;
  }

  tone(freq, dur = 0.08, type = 'sine', vol = 0.12, slideTo = null) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const effectiveVol = Math.max(0.001, vol * this.volume);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    }
    gain.gain.setValueAtTime(effectiveVol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  play(name) {
    if (name === 'place' || name === 'hit' || name === 'score' || name === 'win') {
      this.vibrate(name === 'win' ? 24 : 10);
    }
    if (this.muted || this.volume <= 0) return;
    switch (name) {
      case 'click':
        this.tone(540, 0.045, 'triangle', 0.08);
        break;
      case 'place':
        this.tone(260, 0.06, 'sine', 0.13, 180);
        break;
      case 'score':
        this.tone(523.25, 0.09, 'triangle', 0.12, 659.25);
        break;
      case 'hit':
        this.tone(180, 0.07, 'square', 0.08, 90);
        break;
      case 'tick':
        this.tone(720, 0.035, 'sine', 0.07);
        break;
      case 'start':
        this.tone(440, 0.08, 'triangle', 0.11);
        setTimeout(() => this.tone(660, 0.12, 'triangle', 0.12), 90);
        break;
      case 'win':
        this.tone(523.25, 0.1, 'triangle', 0.12);
        setTimeout(() => this.tone(659.25, 0.1, 'triangle', 0.12), 100);
        setTimeout(() => this.tone(783.99, 0.22, 'triangle', 0.14), 200);
        break;
      case 'lose':
        this.tone(330, 0.12, 'sawtooth', 0.07, 220);
        break;
      case 'emote':
        this.tone(640, 0.06, 'sine', 0.09, 860);
        break;
      default:
        break;
    }
  }
}

export const sound = new SoundManager();
