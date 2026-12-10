/**
 * 로비 & 3,000종 게임 카탈로그 UI 컨트롤러
 * - 빠른 매칭 6초 타임아웃 AI 자동 매칭 + 즉시 AI 대결 버튼
 * - AI 학습 대전 선택 모달 지원
 */

import { GAME_CATALOG } from '../games/catalog.js';
import { qs, qsa, el, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';
import { getSavedAiDifficulty } from './settings.js';

const CAT_LABELS = {
  turn: '턴제·두뇌',
  arcade: '실시간·아케이드',
  speed: '반응·스피드'
};

export class LobbyController {
  constructor({ network, onEnteredRoom, onStartAiPractice, onRequireAuth }) {
    this.network = network;
    this.onEnteredRoom = onEnteredRoom;
    this.onStartAiPractice = onStartAiPractice;
    this.onRequireAuth = onRequireAuth;

    this.filterPlayers = 2;
    this.filterCategory = 'all';
    this.searchQuery = '';
    this.coreOnly = false;
    this.page = 1;
    this.pageSize = 36;
    this._qmTickTimer = null;
    this._qmSec = 0;

    this.aiPlayersFilter = 2;
    this.aiDifficulty = getSavedAiDifficulty();
    this.aiSelectedGameId = 'omok';

    this.gridEl = qs('#games-grid');
    this.nickInput = qs('#input-nickname');
    this.codeInput = qs('#input-room-code');
    this.searchInput = qs('#catalog-search');
    this.pageInfoEl = qs('#catalog-page-info');
    this.coreOnlyBtn = qs('#btn-toggle-core-only');
    this.qmModal = qs('#qm-modal');
    this.qmTimerEl = qs('#qm-timer-text');

    this.aiModal = qs('#ai-modal');
    this.aiSearchInput = qs('#ai-game-search');
    this.aiListEl = qs('#ai-game-list');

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

    // Quick Match with live timer & 6s AI fallback
    qs('#btn-quick-match')?.addEventListener('click', () => {
      if (!this._checkPlayAllowed()) return;
      sound.play('click');
      this._startQuickMatchFlow();
    });

    qs('#btn-qm-ai-now')?.addEventListener('click', () => {
      this._stopQuickMatchFlow();
      sound.play('start');
      if (this.onStartAiPractice) {
        this.onStartAiPractice({ gameId: 'omok', difficulty: this.aiDifficulty });
      }
    });

    qs('#btn-cancel-qm')?.addEventListener('click', () => {
      this._stopQuickMatchFlow();
    });

    // AI Practice Modal
    qs('#btn-ai-practice')?.addEventListener('click', () => {
      if (!this._checkPlayAllowed()) return;
      sound.play('click');
      this.openAiModal();
    });

    qs('#btn-close-ai')?.addEventListener('click', () => {
      this.aiModal?.classList.add('hidden');
    });

    qsa('[data-ai-players]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.aiPlayersFilter = Number(btn.dataset.aiPlayers);
        qsa('[data-ai-players]').forEach((b) => b.classList.toggle('active', b === btn));
        this._renderAiGameList();
      });
    });

    qsa('[data-ai-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.aiDifficulty = btn.dataset.aiDiff;
        qsa('[data-ai-diff]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    this.aiSearchInput?.addEventListener('input', () => this._renderAiGameList());

    // Catalog filters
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

  _startQuickMatchFlow() {
    this._stopQuickMatchFlow();
    this._qmSec = 0;
    this.qmModal?.classList.remove('hidden');
    if (this.qmTimerEl) this.qmTimerEl.textContent = '다른 플레이어를 찾는 중입니다... (0 / 6초)';

    this._qmTickTimer = setInterval(() => {
      this._qmSec++;
      if (this.qmTimerEl) {
        this.qmTimerEl.textContent = `다른 플레이어를 찾는 중입니다... (${this._qmSec} / 6초)`;
      }
      if (this._qmSec >= 6) {
        this._stopQuickMatchFlow();
        showToast('대기 중인 상대가 없어 AI 대전으로 바로 연결합니다!');
        if (this.onStartAiPractice) {
          const pool = ['omok', 'pong', 'air-hockey', 'connect4', 'reaction-2p'];
          const pick = pool[Math.floor(Math.random() * pool.length)];
          this.onStartAiPractice({ gameId: pick, difficulty: this.aiDifficulty });
        }
      }
    }, 1000);

    this.network.startQuickMatch(
      this.nickInput?.value || '',
      () => {
        this._stopQuickMatchFlow();
        sound.play('start');
        this.onEnteredRoom();
      },
      (errMsg) => {
        this._stopQuickMatchFlow();
        showToast(errMsg || '매칭에 실패했습니다.', 'error');
      }
    );
  }

  _stopQuickMatchFlow() {
    if (this._qmTickTimer) {
      clearInterval(this._qmTickTimer);
      this._qmTickTimer = null;
    }
    this.network.stopQuickMatch();
    this.qmModal?.classList.add('hidden');
  }

  setDefaultAiDifficulty(diff) {
    this.aiDifficulty = diff || 'normal';
    qsa('[data-ai-diff]').forEach((b) => b.classList.toggle('active', b.dataset.aiDiff === this.aiDifficulty));
  }

  openAiModal() {
    if (this.aiSearchInput) this.aiSearchInput.value = '';
    qsa('[data-ai-diff]').forEach((b) => b.classList.toggle('active', b.dataset.aiDiff === this.aiDifficulty));
    this._renderAiGameList();
    this.aiModal?.classList.remove('hidden');
  }

  _renderAiGameList() {
    if (!this.aiListEl) return;
    const disabled = new Set(this.network.systemConfig?.disabledGames || []);
    const q = (this.aiSearchInput?.value || '').trim().toLowerCase();
    const list = GAME_CATALOG
      .filter((g) => g.players === this.aiPlayersFilter && !disabled.has(g.id) && (!q || g.name.toLowerCase().includes(q)))
      .slice(0, 60);

    this.aiListEl.innerHTML = '';
    for (const g of list) {
      const btn = el('button', {
        type: 'button',
        className: 'picker-item',
        onClick: () => {
          sound.play('start');
          this.aiModal?.classList.add('hidden');
          if (this.onStartAiPractice) {
            this.onStartAiPractice({ gameId: g.id, difficulty: this.aiDifficulty });
          }
        }
      }, [
        el('span', { textContent: g.icon }),
        el('span', { textContent: `${g.name}` })
      ]);
      this.aiListEl.appendChild(btn);
    }
  }

  _checkPlayAllowed() {
    const sys = this.network.systemConfig || {};
    if (sys.maintenanceMode && !this.network.adminToken) {
      showToast('현재 서버 점검 중입니다. 잠시 후 다시 이용해 주세요.', 'error');
      return false;
    }
    if (sys.allowGuestPlay === false && !this.network.currentUser && !this.network.adminToken) {
      showToast('현재 회원만 이용할 수 있습니다. 로그인해 주세요.', 'error');
      if (this.onRequireAuth) this.onRequireAuth();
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
