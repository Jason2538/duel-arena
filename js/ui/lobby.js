/**
 * 로비 & 3,000종 게임 카탈로그 UI 컨트롤러 (페이지네이션 + 대표 121종 필터 + 점검/비활성 게임 가드)
 */

import { GAME_CATALOG } from '../games/catalog.js';
import { qs, qsa, el, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

const CAT_LABELS = {
  turn: '턴제·두뇌',
  arcade: '실시간·아케이드',
  speed: '반응·스피드'
};

export class LobbyController {
  constructor({ network, onEnteredRoom }) {
    this.network = network;
    this.onEnteredRoom = onEnteredRoom;
    this.filterPlayers = 2;
    this.filterCategory = 'all';
    this.searchQuery = '';
    this.coreOnly = false;
    this.page = 1;
    this.pageSize = 36;

    this.gridEl = qs('#games-grid');
    this.nickInput = qs('#input-nickname');
    this.codeInput = qs('#input-room-code');
    this.searchInput = qs('#catalog-search');
    this.pageInfoEl = qs('#catalog-page-info');
    this.coreOnlyBtn = qs('#btn-toggle-core-only');
    this.qmModal = qs('#qm-modal');

    if (this.nickInput && this.network.nickname) {
      this.nickInput.value = this.network.nickname;
    }

    this._bindEvents();
    this.renderCatalog();
  }

  _bindEvents() {
    qsa('[data-create-players]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const maxPlayers = Number(btn.dataset.createPlayers);
        await this.createRoomWithPlayers(maxPlayers);
      });
    });

    qs('#btn-join-room')?.addEventListener('click', () => {
      this.joinByCode(this.codeInput?.value || '');
    });

    this.codeInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.joinByCode(this.codeInput.value);
      }
    });

    qs('#btn-quick-match')?.addEventListener('click', () => {
      if (!this._checkPlayAllowed()) return;
      sound.play('click');
      this.qmModal?.classList.remove('hidden');
      this.network.startQuickMatch(
        this.nickInput?.value || '',
        () => {
          this.qmModal?.classList.add('hidden');
          sound.play('start');
          this.onEnteredRoom();
        },
        (errMsg) => {
          this.qmModal?.classList.add('hidden');
          showToast(errMsg || '매칭에 실패했습니다.', 'error');
        }
      );
    });

    qs('#btn-cancel-qm')?.addEventListener('click', () => {
      this.network.stopQuickMatch();
      this.qmModal?.classList.add('hidden');
    });

    qsa('.seg-btn[data-players]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.filterPlayers = Number(btn.dataset.players);
        this.page = 1;
        qsa('.seg-btn[data-players]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderCatalog();
      });
    });

    qsa('.cat-btn[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.filterCategory = btn.dataset.cat;
        this.page = 1;
        qsa('.cat-btn[data-cat]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderCatalog();
      });
    });

    this.searchInput?.addEventListener('input', () => {
      this.searchQuery = this.searchInput.value.trim().toLowerCase();
      this.page = 1;
      this.renderCatalog();
    });

    this.coreOnlyBtn?.addEventListener('click', () => {
      sound.play('click');
      this.coreOnly = !this.coreOnly;
      this.page = 1;
      this.coreOnlyBtn.textContent = this.coreOnly ? '전체 3,000종 보기' : '대표 121종만 보기';
      this.renderCatalog();
    });

    qs('#btn-catalog-prev')?.addEventListener('click', () => {
      if (this.page > 1) {
        sound.play('click');
        this.page--;
        this.renderCatalog();
      }
    });

    qs('#btn-catalog-next')?.addEventListener('click', () => {
      sound.play('click');
      this.page++;
      this.renderCatalog();
    });
  }

  _checkPlayAllowed() {
    const sys = this.network.systemConfig || {};
    if (sys.maintenanceMode && this.network.currentUser?.role !== 'admin') {
      showToast('현재 서버 점검 중입니다. 잠시 후 다시 이용해 주세요.', 'error');
      return false;
    }
    return true;
  }

  async createRoomWithPlayers(maxPlayers, preselectGameId = null) {
    if (!this._checkPlayAllowed()) return;
    sound.play('click');
    const res = await this.network.createRoom(maxPlayers, this.nickInput?.value || '');
    if (!res.ok) {
      showToast(res.message || '방 생성에 실패했습니다.', 'error');
      return;
    }
    if (preselectGameId) {
      await this.network.updateSettings({ gameId: preselectGameId });
    }
    this.onEnteredRoom();
  }

  async joinByCode(rawCode) {
    if (!this._checkPlayAllowed()) return;
    const code = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (code.length !== 5) {
      showToast('5자리 방 코드를 정확히 입력하세요.', 'error');
      return;
    }
    sound.play('click');
    const probe = await this.network.probeRoom(code);
    if (!probe.ok) {
      showToast(probe.message || '방을 찾을 수 없습니다.', 'error');
      return;
    }
    const res = await this.network.joinRoom(code, this.nickInput?.value || '');
    if (!res.ok) {
      showToast(res.message || '방 입장에 실패했습니다.', 'error');
      return;
    }
    this.onEnteredRoom();
  }

  renderCatalog() {
    if (!this.gridEl) return;
    const sys = this.network.systemConfig || {};
    const disabled = new Set(sys.disabledGames || []);
    const featured = new Set(sys.featuredGames || []);

    const list = GAME_CATALOG.filter((g) => {
      if (disabled.has(g.id)) return false;
      if (g.players !== this.filterPlayers) return false;
      if (this.coreOnly && !g.isCore) return false;
      if (this.filterCategory !== 'all' && g.category !== this.filterCategory) return false;
      if (this.searchQuery) {
        const hay = `${g.name} ${g.desc}`.toLowerCase();
        if (!hay.includes(this.searchQuery)) return false;
      }
      return true;
    });

    if (featured.size > 0) {
      list.sort((a, b) => (featured.has(b.id) ? 1 : 0) - (featured.has(a.id) ? 1 : 0));
    }

    const totalPages = Math.max(1, Math.ceil(list.length / this.pageSize));
    if (this.page > totalPages) this.page = totalPages;
    const startIdx = (this.page - 1) * this.pageSize;
    const slice = list.slice(startIdx, startIdx + this.pageSize);

    if (this.pageInfoEl) {
      this.pageInfoEl.textContent = `${this.page} / ${totalPages} 페이지 · 총 ${list.length.toLocaleString()}종`;
    }

    this.gridEl.innerHTML = '';
    if (slice.length === 0) {
      this.gridEl.appendChild(el('p', { className: 'hud-sub', textContent: '검색 조건에 맞는 게임이 없습니다.' }));
      return;
    }

    slice.forEach((game, idx) => {
      const delayMs = Math.min(idx * 8, 160);
      const featPrefix = featured.has(game.id) ? '★ ' : '';
      const card = el('button', {
        type: 'button',
        className: 'game-card',
        style: `animation-delay: ${delayMs}ms`,
        onClick: () => this.createRoomWithPlayers(game.players, game.id)
      }, [
        el('div', { className: 'game-card-head' }, [
          el('div', { className: 'icon-tile', textContent: game.icon }),
          el('div', { className: 'game-card-titles' }, [
            el('div', { className: 'game-card-title', textContent: `${featPrefix}${game.name}` }),
            el('div', { className: 'game-card-meta', textContent: `${CAT_LABELS[game.category] || game.category} · ${game.duration}` })
          ])
        ]),
        el('div', { className: 'game-card-desc', textContent: game.desc })
      ]);
      this.gridEl.appendChild(card);
    });
  }
}
