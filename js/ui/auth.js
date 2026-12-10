/**
 * 로그인 & 회원가입 인증 컨트롤러 (비회원 플레이 기본 허용 + 선택 로그인)
 */

import { qs, qsa, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

export class AuthController {
  constructor({ network, onAuthChanged, onAdminLogin }) {
    this.network = network;
    this.onAuthChanged = onAuthChanged;
    this.onAdminLogin = onAdminLogin;
    this.mode = 'login';

    this.overlay = qs('#auth-overlay');
    this.form = qs('#auth-form');
    this.usernameInput = qs('#auth-username');
    this.passwordInput = qs('#auth-password');
    this.nicknameInput = qs('#auth-nickname');
    this.nicknameWrap = qs('#auth-nickname-wrap');
    this.submitBtn = qs('#auth-submit-btn');
    this.userBtn = qs('#btn-user-menu');
    this.userLabel = qs('#user-menu-label');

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

    qs('#btn-guest-continue')?.addEventListener('click', () => {
      sound.play('click');
      this.closeAuthOverlay();
    });

    qs('#btn-close-auth')?.addEventListener('click', () => {
      sound.play('click');
      this.closeAuthOverlay();
    });

    this.userBtn?.addEventListener('click', async () => {
      if (this.network.currentUser) {
        sound.play('click');
        await this.network.logout();
        showToast('로그아웃되었습니다. 비회원 상태로 계속 이용하실 수 있습니다.');
        this.syncUserUi();
      } else {
        sound.play('click');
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
      // 일반 로그인 창에 관리자 아이디를 넣어도 관리자 페이지로 들어간다.
      if (this.mode === 'login' && username.toLowerCase() === 'admin') {
        const adminRes = await this.network.adminLogin(username, password);
        if (!adminRes.ok) {
          showToast(adminRes.message || '관리자 로그인에 실패했습니다.', 'error');
          return;
        }
        sound.play('start');
        this.closeAuthOverlay();
        if (this.passwordInput) this.passwordInput.value = '';
        if (this.onAdminLogin) this.onAdminLogin();
        return;
      }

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
      showToast(`${res.user.nickname}님 환영합니다!`, 'success');
      this.syncUserUi();
      if (this.onAuthChanged) this.onAuthChanged(res.user);
    } finally {
      if (this.submitBtn) this.submitBtn.disabled = false;
    }
  }

  async restoreSession() {
    const res = await this.network.fetchMe();
    this.syncUserUi();
    // 비회원도 바로 플레이할 수 있으므로 미로그인 상태에서도 오버레이를 강제로 띄우지 않음
    this.closeAuthOverlay();
    return res.ok ? res.user : null;
  }

  syncUserUi() {
    const u = this.network.currentUser;
    if (this.userLabel) {
      this.userLabel.textContent = u ? `${u.nickname} · 로그아웃` : '로그인 / 가입';
    }
    const nickInput = qs('#input-nickname');
    if (nickInput && u && !nickInput.value) {
      nickInput.value = u.nickname;
    }
  }
}
