/**
 * 관리자 통합 대시보드 컨트롤러 (회원 생성/수정/정지/삭제, 모든 방 종료, 3,000종 게임 관리,
 * 공지·비회원허용·점검모드·비밀번호 변경·DB JSON 내보내기·시즌 랭킹 초기화)
 */

import { GAME_CATALOG } from '../games/catalog.js';
import { qs, qsa, escapeHtml, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

export class AdminController {
  constructor({ network, onSystemUpdated, onLocked, onUnlocked }) {
    this.network = network;
    this.onSystemUpdated = onSystemUpdated;
    this.onLocked = onLocked;
    this.onUnlocked = onUnlocked;
    this.activeTab = 'dashboard';
    this.gamePage = 1;
    this.gamePageSize = 30;
    this.gameQuery = '';
    this._pendingGrant = null;

    this.authModal = qs('#admin-auth-modal');
    this.authForm = qs('#admin-auth-form');
    this.passwordInput = qs('#admin-password-input');
    this.statsEl = qs('#admin-stats-grid');
    this.dbInfoEl = qs('#admin-db-info');
    this.usersBodyEl = qs('#admin-users-body');
    this.userSearchEl = qs('#admin-user-search');
    this.roomsBodyEl = qs('#admin-rooms-body');
    this.gamesBodyEl = qs('#admin-games-body');
    this.gameSearchEl = qs('#admin-game-search');
    this.gamePageLabel = qs('#admin-game-page-label');
    this.announceInput = qs('#admin-announcement-input');
    this.signupCheck = qs('#admin-allow-signup');
    this.guestCheck = qs('#admin-allow-guest');
    this.maintCheck = qs('#admin-maintenance-mode');

    this.editUserModal = qs('#admin-edit-user-modal');
    this.editUserForm = qs('#admin-edit-user-form');

    this._bindEvents();
  }

  _bindEvents() {
    qsa('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.switchTab(btn.dataset.adminTab);
      });
    });

    qs('#btn-admin-refresh')?.addEventListener('click', () => {
      sound.play('click');
      this.refreshAll();
    });

    qs('#btn-admin-logout')?.addEventListener('click', async () => {
      sound.play('click');
      await this.network.adminLogout();
      showToast('관리자 모드가 잠겼습니다.');
      if (this.onLocked) this.onLocked();
    });

    qs('#btn-close-admin-auth')?.addEventListener('click', () => {
      this._pendingGrant = null;
      this.authModal?.classList.add('hidden');
    });

    this.authForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = this.passwordInput?.value || '';
      const res = await this.network.adminLogin(qs('#admin-username-input')?.value || '', pw);
      if (!res.ok) {
        sound.play('hit');
        showToast(res.message || '비밀번호가 올바르지 않습니다.', 'error');
        return;
      }
      sound.play('start');
      if (this.passwordInput) this.passwordInput.value = '';
      this.authModal?.classList.add('hidden');
      if (this.onUnlocked) this.onUnlocked();
      const cb = this._pendingGrant;
      this._pendingGrant = null;
      if (cb) cb();
    });

    // Create User
    qs('#admin-create-user-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await this.network.adminCreateUser({
        username: qs('#admin-new-username')?.value || '',
        password: qs('#admin-new-password')?.value || '',
        nickname: qs('#admin-new-nickname')?.value || '',
        rating: Number(qs('#admin-new-rating')?.value || 1000)
      });
      if (res.ok) {
        sound.play('score');
        showToast(`회원 ${res.user.nickname} 계정이 생성되었습니다.`, 'success');
        e.target.reset();
        this.loadUsers();
        this.refreshOverview();
      } else {
        showToast(res.message || '회원 생성 실패', 'error');
      }
    });

    // Edit User Modal
    qs('#btn-close-edit-user')?.addEventListener('click', () => this.editUserModal?.classList.add('hidden'));
    this.editUserForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = qs('#edit-user-id')?.value || '';
      const res = await this.network.adminUpdateUser(userId, {
        nickname: qs('#edit-user-nickname')?.value || '',
        rating: Number(qs('#edit-user-rating')?.value || 1000),
        wins: Number(qs('#edit-user-wins')?.value || 0),
        losses: Number(qs('#edit-user-losses')?.value || 0),
        role: qs('#edit-user-role')?.value || 'user'
      });
      if (res.ok) {
        this.editUserModal?.classList.add('hidden');
        showToast('회원 정보가 수정되었습니다.', 'success');
        this.loadUsers();
      } else {
        showToast(res.message || '수정 실패', 'error');
      }
    });

    this.userSearchEl?.addEventListener('input', () => this.loadUsers());

    qs('#btn-admin-close-all-rooms')?.addEventListener('click', async () => {
      const res = await this.network.adminCloseAllRooms();
      if (res.ok) {
        showToast(`활성 방 ${res.closedCount || 0}개를 모두 종료했습니다.`);
        this.refreshOverview();
      }
    });

    this.gameSearchEl?.addEventListener('input', () => {
      this.gameQuery = this.gameSearchEl.value.trim().toLowerCase();
      this.gamePage = 1;
      this.renderGames();
    });

    qs('#btn-admin-game-prev')?.addEventListener('click', () => {
      if (this.gamePage > 1) { this.gamePage--; this.renderGames(); }
    });
    qs('#btn-admin-game-next')?.addEventListener('click', () => {
      this.gamePage++;
      this.renderGames();
    });

    qs('#btn-admin-enable-all-games')?.addEventListener('click', async () => {
      const res = await this.network.adminUpdateSystem({ disabledGames: [] });
      if (res.ok) {
        showToast('모든 비활성 게임을 다시 활성화했습니다.', 'success');
        this.renderGames();
        if (this.onSystemUpdated) this.onSystemUpdated();
      }
    });

    qs('#btn-admin-save-system')?.addEventListener('click', async () => {
      sound.play('click');
      const res = await this.network.adminUpdateSystem({
        announcement: this.announceInput?.value || '',
        allowSignup: Boolean(this.signupCheck?.checked),
        allowGuestPlay: Boolean(this.guestCheck?.checked),
        maintenanceMode: Boolean(this.maintCheck?.checked)
      });
      if (res.ok) {
        showToast('시스템 설정과 공지가 저장되었습니다.', 'success');
        if (this.onSystemUpdated) this.onSystemUpdated();
      } else {
        showToast(res.message || '저장에 실패했습니다.', 'error');
      }
    });

    qs('#btn-admin-export-db')?.addEventListener('click', async () => {
      const res = await this.network.adminExportDb();
      if (!res.ok) {
        showToast(res.message || '내보내기 실패', 'error');
        return;
      }
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `duel-arena-db-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('데이터베이스 JSON 백업이 다운로드되었습니다.', 'success');
    });

    qs('#btn-admin-reset-rankings')?.addEventListener('click', async () => {
      const res = await this.network.adminResetRankings();
      if (res.ok) {
        showToast('전체 시즌 랭킹과 전적이 초기화되었습니다.', 'success');
        this.refreshAll();
      } else {
        showToast(res.message || '초기화 실패', 'error');
      }
    });

    qs('#admin-change-pw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = qs('#admin-new-admin-pw');
      const res = await this.network.adminChangePassword(inp?.value || '');
      if (res.ok) {
        if (inp) inp.value = '';
        showToast('관리자 비밀번호가 변경되었습니다.', 'success');
      } else {
        showToast(res.message || '비밀번호 변경 실패', 'error');
      }
    });
  }

  async requestAccess(onGranted) {
    if (this.network.adminToken) {
      const check = await this.network.adminOverview();
      if (check.ok) {
        onGranted();
        return;
      }
      await this.network.adminLogout();
    }
    this._pendingGrant = onGranted;
    if (this.passwordInput) this.passwordInput.value = '';
    this.authModal?.classList.remove('hidden');
    const idInput = qs('#admin-username-input');
    (idInput && !idInput.value ? idInput : this.passwordInput)?.focus();
  }

  switchTab(tab) {
    this.activeTab = tab;
    qsa('[data-admin-tab]').forEach((b) => b.classList.toggle('active', b.dataset.adminTab === tab));
    qsa('[data-admin-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.adminPanel !== tab));
    if (tab === 'users') this.loadUsers();
    else if (tab === 'games') this.renderGames();
    else this.refreshOverview();
  }

  async refreshAll() {
    await this.refreshOverview();
    await this.loadUsers();
    this.renderGames();
  }

  async refreshOverview() {
    const res = await this.network.adminOverview();
    if (!res.ok) return;

    if (this.statsEl) {
      const st = res.stats || {};
      this.statsEl.innerHTML = `
        <div class="stat-card"><div class="hud-sub">전체 회원</div><div class="stat-val">${st.totalUsers || 0}</div></div>
        <div class="stat-card"><div class="hud-sub">정지 계정</div><div class="stat-val">${st.bannedUsers || 0}</div></div>
        <div class="stat-card"><div class="hud-sub">활성 방</div><div class="stat-val">${st.activeRoomsCount || 0}</div></div>
        <div class="stat-card"><div class="hud-sub">누적 경기</div><div class="stat-val">${st.totalMatches || 0}</div></div>
      `;
    }

    if (this.dbInfoEl) {
      this.dbInfoEl.textContent = `데이터베이스 저장 위치: ${res.dbFolderName || 'DUEL_ARENA_DB'} · 등록 게임 3,000종`;
    }

    if (res.system) {
      if (this.announceInput) this.announceInput.value = res.system.announcement || '';
      if (this.signupCheck) this.signupCheck.checked = res.system.allowSignup !== false;
      if (this.guestCheck) this.guestCheck.checked = res.system.allowGuestPlay !== false;
      if (this.maintCheck) this.maintCheck.checked = Boolean(res.system.maintenanceMode);
    }

    if (this.roomsBodyEl) {
      const rooms = res.activeRooms || [];
      this.roomsBodyEl.innerHTML = '';
      if (rooms.length === 0) {
        this.roomsBodyEl.innerHTML = '<tr><td colspan="5">현재 열려 있는 방이 없습니다.</td></tr>';
      } else {
        rooms.forEach((r) => {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td><strong>${escapeHtml(r.code)}</strong></td>
            <td>${r.playerCount} / ${r.maxPlayers}명</td>
            <td>${escapeHtml(r.phase)}</td>
            <td>${escapeHtml(r.gameId)}</td>
            <td><button type="button" class="mini-btn danger" data-close-room="${escapeHtml(r.code)}">강제 종료</button></td>
          `;
          tr.querySelector('[data-close-room]')?.addEventListener('click', async () => {
            await this.network.adminCloseRoom(r.code);
            showToast(`방 ${r.code}를 종료했습니다.`);
            this.refreshOverview();
          });
          this.roomsBodyEl.appendChild(tr);
        });
      }
    }
  }

  async loadUsers() {
    const q = this.userSearchEl?.value || '';
    const res = await this.network.adminListUsers(q);
    if (!res.ok || !this.usersBodyEl) return;
    this.usersBodyEl.innerHTML = '';
    const users = res.users || [];
    if (users.length === 0) {
      this.usersBodyEl.innerHTML = '<tr><td colspan="5">일치하는 회원이 없습니다.</td></tr>';
      return;
    }
    users.forEach((u) => {
      const tr = document.createElement('tr');
      const isSelf = this.network.currentUser?.id === u.id;
      tr.innerHTML = `
        <td><strong>${escapeHtml(u.nickname)}</strong> (@${escapeHtml(u.username)})</td>
        <td>${u.role === 'admin' ? '관리자' : '일반'}</td>
        <td>${u.rating}점 (${u.wins}승 ${u.losses}패)</td>
        <td>${u.banned ? '정지됨' : '정상'}</td>
        <td class="inline-actions">
          <button type="button" class="mini-btn" data-act="edit">정보 수정</button>
          <button type="button" class="mini-btn" data-act="ban">${u.banned ? '정지 해제' : '계정 정지'}</button>
          <button type="button" class="mini-btn" data-act="reset">전적 초기화</button>
          ${isSelf ? '' : '<button type="button" class="mini-btn danger" data-act="delete">삭제</button>'}
        </td>
      `;
      tr.querySelector('[data-act="edit"]')?.addEventListener('click', () => {
        if (qs('#edit-user-id')) qs('#edit-user-id').value = u.id;
        if (qs('#edit-user-nickname')) qs('#edit-user-nickname').value = u.nickname;
        if (qs('#edit-user-rating')) qs('#edit-user-rating').value = String(u.rating || 1000);
        if (qs('#edit-user-wins')) qs('#edit-user-wins').value = String(u.wins || 0);
        if (qs('#edit-user-losses')) qs('#edit-user-losses').value = String(u.losses || 0);
        if (qs('#edit-user-role')) qs('#edit-user-role').value = u.role || 'user';
        this.editUserModal?.classList.remove('hidden');
      });
      tr.querySelector('[data-act="ban"]')?.addEventListener('click', async () => {
        await this.network.adminUpdateUser(u.id, { banned: !u.banned });
        this.loadUsers();
      });
      tr.querySelector('[data-act="reset"]')?.addEventListener('click', async () => {
        await this.network.adminUpdateUser(u.id, { resetStats: true });
        showToast(`${u.nickname}님의 전적을 초기화했습니다.`);
        this.loadUsers();
      });
      tr.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
        const dRes = await this.network.adminDeleteUser(u.id);
        if (!dRes.ok) showToast(dRes.message || '삭제 실패', 'error');
        this.loadUsers();
      });
      this.usersBodyEl.appendChild(tr);
    });
  }

  renderGames() {
    if (!this.gamesBodyEl) return;
    const sys = this.network.systemConfig || {};
    const disabled = new Set(sys.disabledGames || []);
    const featured = new Set(sys.featuredGames || []);

    const filtered = GAME_CATALOG.filter((g) => {
      if (!this.gameQuery) return true;
      return g.name.toLowerCase().includes(this.gameQuery) || g.id.toLowerCase().includes(this.gameQuery);
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / this.gamePageSize));
    if (this.gamePage > totalPages) this.gamePage = totalPages;
    const start = (this.gamePage - 1) * this.gamePageSize;
    const slice = filtered.slice(start, start + this.gamePageSize);

    if (this.gamePageLabel) {
      this.gamePageLabel.textContent = `${this.gamePage} / ${totalPages} (총 ${filtered.length.toLocaleString()}종)`;
    }

    this.gamesBodyEl.innerHTML = '';
    slice.forEach((g) => {
      const isOff = disabled.has(g.id);
      const isFeat = featured.has(g.id);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${g.icon} <strong>${escapeHtml(g.name)}</strong></td>
        <td>${g.players}인</td>
        <td>${isOff ? '비활성' : '활성'}${isFeat ? ' · 추천' : ''}</td>
        <td class="inline-actions">
          <button type="button" class="mini-btn" data-gact="toggle">${isOff ? '활성화' : '비활성화'}</button>
          <button type="button" class="mini-btn" data-gact="feat">${isFeat ? '추천 해제' : '추천 지정'}</button>
        </td>
      `;
      tr.querySelector('[data-gact="toggle"]')?.addEventListener('click', async () => {
        await this.network.adminUpdateSystem({ toggleDisabledGame: g.id });
        this.renderGames();
        if (this.onSystemUpdated) this.onSystemUpdated();
      });
      tr.querySelector('[data-gact="feat"]')?.addEventListener('click', async () => {
        await this.network.adminUpdateSystem({ toggleFeaturedGame: g.id });
        this.renderGames();
        if (this.onSystemUpdated) this.onSystemUpdated();
      });
      this.gamesBodyEl.appendChild(tr);
    });
  }
}
