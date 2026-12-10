/**
 * 로그인 & 회원가입 인증 게이트 컨트롤러
 */

import { qs, qsa, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

export class AuthController {
  constructor({ network, onAuthChanged }) {
    this.network = network;
    this.onAuthChanged = onAuthChanged;
    this.mode = 'login'; // 'login' | 'register'

    this.overlay = qs('#auth-overlay');
    this.form = qs('#auth-form');
    this.usernameInput = qs('#auth-username');
    this.passwordInput = qs('#auth-password');
    this.nicknameInput = qs('#auth-nickname');
    this.nicknameWrap = qs('#auth-nickname-wrap');
    this.submitBtn = qs('#auth-submit-btn');
    this.userBtn = qs('#btn-user-menu');
    this.userLabel = qs('#user-menu-label');
    this.adminNavBtn = qs('.nav-link[data-nav="admin"]');

    this._bindEvents();
  }

  _bindEvents() {
    qsa('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.setMode(btn.dataset.authTab);
      });
    });

    this.form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.submit();
    });

    this.userBtn?.addEventListener('click', async () => {
      if (this.network.currentUser) {
        sound.play('click');
        await this.network.logout();
        showToast('로그아웃되었습니다.');
        this.openAuthOverlay('login');
      } else {
        this.openAuthOverlay('login');
      }
    });
  }

  setMode(mode) {
    this.mode = mode === 'register' ? 'register' : 'login';
    qsa('[data-auth-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.authTab === this.mode);
    });
    this.nicknameWrap?.classList.toggle('hidden', this.mode !== 'register');
    if (this.submitBtn) {
      this.submitBtn.textContent = this.mode === 'register' ? '회원가입 후 시작하기' : '로그인';
    }
  }

  openAuthOverlay(mode = 'login') {
    this.setMode(mode);
    this.overlay?.classList.remove('hidden');
  }

  closeAuthOverlay() {
    this.overlay?.classList.add('hidden');
  }

  async submit() {
    const username = this.usernameInput?.value.trim() || '';
    const password = this.passwordInput?.value || '';
    const nickname = this.nicknameInput?.value.trim() || '';

    if (this.submitBtn) this.submitBtn.disabled = true;
    try {
      const res = this.mode === 'register'
        ? await this.network.register({ username, password, nickname })
        : await this.network.login({ username, password });

      if (!res.ok) {
        showToast(res.message || '인증에 실패했습니다.', 'error');
        return;
      }

      sound.play('start');
      this.closeAuthOverlay();
      if (this.passwordInput) this.passwordInput.value = '';
      showToast(
        res.user.role === 'admin'
          ? `${res.user.nickname}님 (관리자) 환영합니다!`
          : `${res.user.nickname}님 환영합니다!`,
        'success'
      );
      this.syncUserUi();
      if (this.onAuthChanged) this.onAuthChanged(res.user);
    } finally {
      if (this.submitBtn) this.submitBtn.disabled = false;
    }
  }

  async restoreSession() {
    if (!this.network.authToken) {
      await this.network.fetchMe();
      this.syncUserUi();
      this.openAuthOverlay('login');
      return null;
    }
    const res = await this.network.fetchMe();
    this.syncUserUi();
    if (!res.ok || !res.user) {
      this.openAuthOverlay('login');
      return null;
    }
    this.closeAuthOverlay();
    return res.user;
  }

  syncUserUi() {
    const u = this.network.currentUser;
    if (this.userLabel) {
      this.userLabel.textContent = u ? `${u.nickname} · 로그아웃` : '로그인';
    }
    if (this.adminNavBtn) {
      this.adminNavBtn.classList.toggle('hidden', !u || u.role !== 'admin');
    }
    const nickInput = qs('#input-nickname');
    if (nickInput && u && !nickInput.value) {
      nickInput.value = u.nickname;
    }
  }
}
