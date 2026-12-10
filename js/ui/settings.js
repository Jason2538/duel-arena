/**
 * 사용자 환경 설정 모달 컨트롤러 (테마, 볼륨/음소거, 모션 최소화, 기본 닉네임, 로컬 데이터 초기화)
 */

import { qs, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';
import { applyTheme, getTheme } from './theme.js';

const MOTION_KEY = 'duel_arena_motion';

export class SettingsController {
  constructor({ network, onSoundChanged }) {
    this.network = network;
    this.onSoundChanged = onSoundChanged;

    this.modal = qs('#settings-modal');
    this.themeSelect = qs('#setting-theme');
    this.muteCheck = qs('#setting-sound-mute');
    this.volumeRange = qs('#setting-sound-volume');
    this.volumeLabel = qs('#setting-volume-label');
    this.motionCheck = qs('#setting-reduced-motion');
    this.nickInput = qs('#setting-nickname');

    this._applySavedMotion();
    this._bindEvents();
  }

  _applySavedMotion() {
    try {
      const m = localStorage.getItem(MOTION_KEY);
      if (m === 'reduced') document.documentElement.dataset.motion = 'reduced';
      else delete document.documentElement.dataset.motion;
    } catch (_) {}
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

    this.themeSelect?.addEventListener('change', () => {
      applyTheme(this.themeSelect.value);
      sound.play('click');
    });

    this.muteCheck?.addEventListener('change', () => {
      sound.setMute(this.muteCheck.checked);
      if (this.onSoundChanged) this.onSoundChanged();
      if (!sound.muted) sound.play('click');
    });

    this.volumeRange?.addEventListener('input', () => {
      const pct = Number(this.volumeRange.value);
      sound.setVolume(pct / 100);
      if (this.volumeLabel) this.volumeLabel.textContent = `${pct}%`;
    });

    this.motionCheck?.addEventListener('change', () => {
      const reduced = this.motionCheck.checked;
      try {
        localStorage.setItem(MOTION_KEY, reduced ? 'reduced' : 'normal');
      } catch (_) {}
      this._applySavedMotion();
    });

    qs('#btn-save-setting-nick')?.addEventListener('click', () => {
      const nick = this.nickInput?.value.trim() || '';
      this.network.setNickname(nick);
      const lobbyNick = qs('#input-nickname');
      if (lobbyNick) lobbyNick.value = this.network.nickname;
      sound.play('score');
      showToast('기본 닉네임이 저장되었습니다.', 'success');
    });

    qs('#btn-reset-local-settings')?.addEventListener('click', () => {
      try {
        ['duel_arena_theme', 'duel_arena_muted', 'duel_arena_volume', 'duel_arena_motion', 'duel_arena_nickname'].forEach((k) => {
          localStorage.removeItem(k);
        });
      } catch (_) {}
      applyTheme('apple');
      sound.setMute(false);
      sound.setVolume(0.8);
      this._applySavedMotion();
      if (this.onSoundChanged) this.onSoundChanged();
      this.syncInputs();
      showToast('로컬 환경설정이 기본값으로 초기화되었습니다.');
    });
  }

  syncInputs() {
    if (this.themeSelect) this.themeSelect.value = getTheme();
    if (this.muteCheck) this.muteCheck.checked = sound.muted;
    const pct = Math.round((sound.volume ?? 0.8) * 100);
    if (this.volumeRange) this.volumeRange.value = String(pct);
    if (this.volumeLabel) this.volumeLabel.textContent = `${pct}%`;
    if (this.motionCheck) {
      this.motionCheck.checked = document.documentElement.dataset.motion === 'reduced';
    }
    if (this.nickInput) {
      this.nickInput.value = this.network.nickname || this.network.currentUser?.nickname || '';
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
