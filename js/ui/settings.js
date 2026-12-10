/**
 * 사용자 환경 설정 모달 컨트롤러
 * - 테마 / 포인트 컬러 / 글자 크기 / 카드 배열 / 모션 최소화
 * - 효과음 켜기·끄기 + 테스트 + 볼륨 미리듣기 / 모바일 진동(햅틱)
 * - 기본 AI 난이도 / 학습 가이드 / 핑 표시기 / 기본 닉네임 / GAS URL 런타임 전환
 */

import { qs, qsa, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';
import { applyTheme, getTheme } from './theme.js';

const KEYS = {
  theme: 'duel_arena_theme',
  accent: 'duel_arena_accent',
  font: 'duel_arena_font_size',
  grid: 'duel_arena_grid_cols',
  motion: 'duel_arena_motion',
  muted: 'duel_arena_muted',
  volume: 'duel_arena_volume',
  haptic: 'duel_arena_haptic',
  aiDiff: 'duel_arena_ai_diff',
  showGuide: 'duel_arena_show_guide',
  showPing: 'duel_arena_show_ping',
  nickname: 'duel_arena_nickname',
  gasUrl: 'duel_arena_gas_url'
};

const ACCENT_PRESETS = {
  blue: { label: '블루', accent: '#0071E3', hover: '#0077ED', soft: 'rgba(0, 113, 227, 0.12)' },
  purple: { label: '퍼플', accent: '#A855F7', hover: '#B975F9', soft: 'rgba(168, 85, 247, 0.18)' },
  emerald: { label: '에메랄드', accent: '#10B981', hover: '#059669', soft: 'rgba(16, 185, 129, 0.16)' },
  coral: { label: '코랄', accent: '#F43F5E', hover: '#E11D48', soft: 'rgba(244, 63, 94, 0.16)' },
  gold: { label: '골드', accent: '#D97706', hover: '#B45309', soft: 'rgba(217, 119, 6, 0.16)' }
};

const FONT_SIZES = {
  sm: { label: '작게', size: '14px' },
  md: { label: '보통', size: '16px' },
  lg: { label: '크게', size: '18px' }
};

const AI_DIFF_LABELS = {
  easy: '입문',
  normal: '보통',
  hard: '고수'
};

function readStorage(key, fallback = '') {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch (_) {
    return fallback;
  }
}

function writeStorage(key, val) {
  try {
    localStorage.setItem(key, String(val));
  } catch (_) {}
}

export function getSavedAiDifficulty() {
  const val = readStorage(KEYS.aiDiff, 'normal');
  return AI_DIFF_LABELS[val] ? val : 'normal';
}

export class SettingsController {
  constructor({ network, onSoundChanged, onAiDiffChanged, onPingChanged } = {}) {
    this.network = network;
    this.onSoundChanged = onSoundChanged;
    this.onAiDiffChanged = onAiDiffChanged;
    this.onPingChanged = onPingChanged;

    this.modal = qs('#settings-modal');
    this.soundEnabledCheck = qs('#setting-sound-enabled');
    this.volumeRange = qs('#setting-sound-volume');
    this.volumeLabel = qs('#setting-volume-label');
    this.motionCheck = qs('#setting-reduced-motion');
    this.hapticCheck = qs('#setting-haptic');
    this.guideCheck = qs('#setting-show-guide');
    this.pingCheck = qs('#setting-show-ping');
    this.nickInput = qs('#setting-nickname');
    this.gasUrlInput = qs('#setting-gas-url');
    this.netStatusEl = qs('#setting-net-status');

    this._applyAllSaved();
    this._bindEvents();
  }

  _applyAccent(key) {
    const preset = ACCENT_PRESETS[key] || ACCENT_PRESETS.blue;
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      if (!key || key === 'blue') {
        root.style.removeProperty('--accent');
        root.style.removeProperty('--accent-hover');
        root.style.removeProperty('--accent-soft');
      } else {
        root.style.setProperty('--accent', preset.accent);
        root.style.setProperty('--accent-hover', preset.hover);
        root.style.setProperty('--accent-soft', preset.soft);
      }
      const themeMeta = qs('meta[name="theme-color"]');
      if (themeMeta) themeMeta.setAttribute('content', preset.accent);
    }
    return ACCENT_PRESETS[key] ? key : 'blue';
  }

  _applyFontSize(key) {
    const entry = FONT_SIZES[key] || FONT_SIZES.md;
    if (typeof document !== 'undefined') {
      if (key === 'sm' || key === 'lg') {
        document.documentElement.style.fontSize = entry.size;
      } else {
        document.documentElement.style.removeProperty('font-size');
      }
    }
    return FONT_SIZES[key] ? key : 'md';
  }

  _applyGridCols(cols) {
    const c = (cols === '2' || cols === '4') ? cols : '3';
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.gridCols = c;
    }
    return c;
  }

  _applySavedMotion() {
    if (typeof document === 'undefined') return false;
    const reduced = readStorage(KEYS.motion, 'normal') === 'reduced';
    if (reduced) document.documentElement.dataset.motion = 'reduced';
    else delete document.documentElement.dataset.motion;
    return reduced;
  }

  _applyShowGuide() {
    const show = readStorage(KEYS.showGuide, '1') !== '0';
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.showGuide = show ? '1' : '0';
    }
    return show;
  }

  _applyShowPing() {
    const show = readStorage(KEYS.showPing, '1') !== '0';
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.showPing = show ? '1' : '0';
    }
    return show;
  }

  _applyAllSaved() {
    this._applyAccent(readStorage(KEYS.accent, 'blue'));
    this._applyFontSize(readStorage(KEYS.font, 'md'));
    this._applyGridCols(readStorage(KEYS.grid, '3'));
    this._applySavedMotion();
    this._applyShowGuide();
    this._applyShowPing();
  }

  _bindEvents() {
    qs('#btn-open-settings')?.addEventListener('click', () => {
      sound.play('click');
      this.open();
    });

    qs('#btn-close-settings')?.addEventListener('click', () => {
      sound.play('click');
      this.close();
    });

    qs('#btn-close-settings-footer')?.addEventListener('click', () => {
      sound.play('click');
      this.close();
    });

    // Backdrop click to close
    this.modal?.addEventListener('click', (e) => {
      if (e.target === this.modal) {
        sound.play('click');
        this.close();
      }
    });

    // Escape key to close
    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.modal && !this.modal.classList.contains('hidden')) {
          this.close();
        }
      });
    }

    // Theme segmented buttons
    qsa('[data-setting-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.settingTheme === 'rezero' ? 'rezero' : 'apple';
        applyTheme(val);
        this.syncInputs();
        sound.play('click');
        showToast(val === 'rezero' ? '리제로 월광 테마가 적용되었습니다.' : '애플 스튜디오 테마가 적용되었습니다.');
      });
    });

    // Accent color swatches
    qsa('[data-setting-accent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.settingAccent;
        const applied = this._applyAccent(key);
        writeStorage(KEYS.accent, applied);
        this.syncInputs();
        sound.play('click');
        showToast(`포인트 컬러: ${ACCENT_PRESETS[applied].label}`);
      });
    });

    // Font size segmented buttons
    qsa('[data-setting-font]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = this._applyFontSize(btn.dataset.settingFont);
        writeStorage(KEYS.font, key);
        this.syncInputs();
        sound.play('click');
        showToast(`글자 크기: ${FONT_SIZES[key].label} (${FONT_SIZES[key].size})`);
      });
    });

    // Grid column segmented buttons
    qsa('[data-setting-grid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cols = this._applyGridCols(btn.dataset.settingGrid);
        writeStorage(KEYS.grid, cols);
        this.syncInputs();
        sound.play('click');
        showToast(`게임 목록 배열이 ${cols}열로 변경되었습니다.`);
      });
    });

    // Reduced motion toggle
    this.motionCheck?.addEventListener('change', () => {
      const reduced = this.motionCheck.checked;
      writeStorage(KEYS.motion, reduced ? 'reduced' : 'normal');
      this._applySavedMotion();
      sound.play('click');
      showToast(reduced ? '모션 애니메이션 최소화 켜짐' : '모션 애니메이션 기본값 복원');
    });

    // Sound enabled toggle (checked = sound ON)
    this.soundEnabledCheck?.addEventListener('change', () => {
      const enabled = this.soundEnabledCheck.checked;
      sound.setMute(!enabled);
      if (this.onSoundChanged) this.onSoundChanged();
      if (enabled) {
        sound.play('score');
        showToast('효과음이 켜졌습니다.');
      } else {
        showToast('효과음이 음소거되었습니다.');
      }
    });

    // Sound test button
    qs('#btn-test-sound')?.addEventListener('click', () => {
      if (sound.muted) {
        sound.setMute(false);
        if (this.soundEnabledCheck) this.soundEnabledCheck.checked = true;
        if (this.onSoundChanged) this.onSoundChanged();
      }
      if (sound.volume <= 0) {
        sound.setVolume(0.5);
        this.syncInputs();
      }
      sound.play('win');
      showToast(`효과음 테스트 재생 (${Math.round(sound.volume * 100)}%)`);
    });

    // Volume slider
    this.volumeRange?.addEventListener('input', () => {
      const pct = Number(this.volumeRange.value);
      sound.setVolume(pct / 100);
      if (this.volumeLabel) this.volumeLabel.textContent = `${pct}%`;
    });

    this.volumeRange?.addEventListener('change', () => {
      const pct = Number(this.volumeRange.value);
      if (pct > 0 && sound.muted) {
        sound.setMute(false);
        if (this.soundEnabledCheck) this.soundEnabledCheck.checked = true;
        if (this.onSoundChanged) this.onSoundChanged();
      }
      if (!sound.muted && pct > 0) {
        sound.play('score');
      }
    });

    // Haptic toggle
    this.hapticCheck?.addEventListener('change', () => {
      const on = this.hapticCheck.checked;
      sound.setHaptic(on);
      if (on) sound.vibrate(25);
      sound.play('click');
      showToast(on ? '모바일 진동 피드백 켜짐' : '모바일 진동 피드백 꺼짐');
    });

    // Default AI difficulty
    qsa('[data-setting-ai-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = AI_DIFF_LABELS[btn.dataset.settingAiDiff] ? btn.dataset.settingAiDiff : 'normal';
        writeStorage(KEYS.aiDiff, diff);
        this.syncInputs();
        if (this.onAiDiffChanged) this.onAiDiffChanged(diff);
        sound.play('click');
        showToast(`기본 AI 난이도: ${AI_DIFF_LABELS[diff]}`);
      });
    });

    // Learning guide toggle
    this.guideCheck?.addEventListener('change', () => {
      const show = this.guideCheck.checked;
      writeStorage(KEYS.showGuide, show ? '1' : '0');
      this._applyShowGuide();
      sound.play('click');
      showToast(show ? '게임 학습 가이드 표시 켜짐' : '게임 학습 가이드 숨김');
    });

    // Ping indicator toggle
    this.pingCheck?.addEventListener('change', () => {
      const show = this.pingCheck.checked;
      writeStorage(KEYS.showPing, show ? '1' : '0');
      this._applyShowPing();
      sound.play('click');
      showToast(show ? '네트워크 핑 표시기 켜짐' : '네트워크 핑 표시기 숨김');
    });

    // Nickname save
    qs('#btn-save-setting-nick')?.addEventListener('click', () => {
      const nick = this.nickInput?.value.trim() || '';
      if (!nick) {
        showToast('저장할 닉네임을 입력해 주세요.', 'error');
        return;
      }
      this.network?.setNickname(nick);
      const lobbyNick = qs('#input-nickname');
      if (lobbyNick) lobbyNick.value = this.network?.nickname || nick;
      sound.play('score');
      showToast(`기본 닉네임 '${nick}'이(가) 저장되었습니다.`, 'success');
    });

    // GAS URL apply
    qs('#btn-save-gas-url')?.addEventListener('click', () => {
      const url = (this.gasUrlInput?.value || '').trim();
      if (!url) {
        showToast('GAS 웹 앱 URL을 입력하거나 [로컬] 버튼을 눌러주세요.', 'error');
        return;
      }
      if (!/^https:\/\/script\.google\.com\/macros\//i.test(url) && !/^https?:\/\//i.test(url)) {
        showToast('올바른 http(s) 웹 앱 URL을 입력해 주세요.', 'error');
        return;
      }
      if (this.network?.room) {
        showToast('진행 중인 방을 나간 뒤 서버 URL을 변경해 주세요.', 'error');
        return;
      }
      this.network?.setGasUrl(url);
      if (this.onPingChanged) this.onPingChanged();
      this.syncInputs();
      sound.play('score');
      showToast('Google Apps Script 서버 모드로 전환되었습니다.', 'success');
    });

    // Switch back to local mode
    qs('#btn-clear-gas-url')?.addEventListener('click', () => {
      if (this.network?.room) {
        showToast('진행 중인 방을 나간 뒤 전환해 주세요.', 'error');
        return;
      }
      this.network?.setGasUrl('');
      if (this.onPingChanged) this.onPingChanged();
      this.syncInputs();
      sound.play('click');
      showToast('로컬 멀티탭 모드로 전환되었습니다.');
    });

    // Reset all settings
    qs('#btn-reset-local-settings')?.addEventListener('click', () => {
      try {
        Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
      } catch (_) {}
      applyTheme('apple');
      sound.setMute(false);
      sound.setVolume(0.8);
      sound.setHaptic(true);
      this._applyAllSaved();
      this.network?.setNickname('');
      this.network?.setGasUrl('');
      const lobbyNick = qs('#input-nickname');
      if (lobbyNick) lobbyNick.value = '';
      if (this.onSoundChanged) this.onSoundChanged();
      if (this.onAiDiffChanged) this.onAiDiffChanged('normal');
      if (this.onPingChanged) this.onPingChanged();
      this.syncInputs();
      sound.play('score');
      showToast('모든 설정이 기본값으로 복원되었습니다.', 'success');
    });
  }

  syncInputs() {
    const theme = getTheme();
    qsa('[data-setting-theme]').forEach((b) => b.classList.toggle('active', b.dataset.settingTheme === theme));

    const accent = readStorage(KEYS.accent, 'blue');
    const activeAccent = ACCENT_PRESETS[accent] ? accent : 'blue';
    qsa('[data-setting-accent]').forEach((b) => b.classList.toggle('active', b.dataset.settingAccent === activeAccent));

    const font = readStorage(KEYS.font, 'md');
    const activeFont = FONT_SIZES[font] ? font : 'md';
    qsa('[data-setting-font]').forEach((b) => b.classList.toggle('active', b.dataset.settingFont === activeFont));

    const grid = this._applyGridCols(readStorage(KEYS.grid, '3'));
    qsa('[data-setting-grid]').forEach((b) => b.classList.toggle('active', b.dataset.settingGrid === grid));

    if (this.motionCheck) {
      this.motionCheck.checked = document.documentElement.dataset.motion === 'reduced';
    }

    if (this.soundEnabledCheck) {
      this.soundEnabledCheck.checked = !sound.muted;
    }

    const pct = Math.round((sound.volume ?? 0.8) * 100);
    if (this.volumeRange) this.volumeRange.value = String(pct);
    if (this.volumeLabel) this.volumeLabel.textContent = `${pct}%`;

    if (this.hapticCheck) {
      this.hapticCheck.checked = sound.hapticEnabled;
    }

    const aiDiff = getSavedAiDifficulty();
    qsa('[data-setting-ai-diff]').forEach((b) => b.classList.toggle('active', b.dataset.settingAiDiff === aiDiff));

    if (this.guideCheck) {
      this.guideCheck.checked = readStorage(KEYS.showGuide, '1') !== '0';
    }
    if (this.pingCheck) {
      this.pingCheck.checked = readStorage(KEYS.showPing, '1') !== '0';
    }

    if (this.nickInput) {
      this.nickInput.value = this.network?.nickname || this.network?.currentUser?.nickname || '';
    }
    if (this.gasUrlInput) {
      this.gasUrlInput.value = this.network?.getCustomGasUrl?.() || '';
    }
    if (this.netStatusEl) {
      const effective = this.network?.getEffectiveGasUrl?.() || '';
      this.netStatusEl.textContent = this.network?.guestServerUrl
        ? '현재: 초대 링크로 연결된 서버 (비회원 전용)'
        : effective
        ? '현재: 온라인 GAS 서버 연결 모드'
        : '현재: 로컬 멀티탭 모드 (서버 URL 미설정)';
    }
  }

  open() {
    this.syncInputs();
    this.modal?.classList.remove('hidden');
  }

  close() {
    this.modal?.classList.add('hidden');
  }
}
