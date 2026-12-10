/**
 * 대기실 UI 컨트롤러 (2·3·4인 슬롯, 호스트 설정, 준비/시작, 채팅, 감정표현 6종, 게임 선택 모달)
 */

import { GAME_CATALOG, GAME_BY_ID } from '../games/catalog.js';
import { qs, qsa, el, escapeHtml, showToast } from '../utils/dom.js';
import { shuffle } from '../utils/rng.js';
import { sound } from '../utils/sound.js';

const SLOTS_BY_MAX = {
  2: ['host', 'guest'],
  3: ['host', 'guest', 'guest2'],
  4: ['host', 'guest', 'guest2', 'guest3']
};

const CAT_LABELS = {
  turn: '턴제·두뇌',
  arcade: '실시간·아케이드',
  speed: '반응·스피드'
};

export class RoomController {
  constructor({ network, onLeave, onStartMatch, onStartWithAi }) {
    this.network = network;
    this.onLeave = onLeave;
    this.onStartMatch = onStartMatch;
    this.onStartWithAi = onStartWithAi;

    this.pickerMode = 'single'; // 'single' | 'medley'
    this.tempMedley = [];

    this.codeEl = qs('#room-code-display');
    this.capEl = qs('#room-capacity-label');
    this.netBannerEl = qs('#room-net-banner');
    this.netTextEl = qs('#room-net-text');
    this.openGuestTabBtn = qs('#btn-open-guest-tab');
    this.slotsEl = qs('#room-slots');
    this.chatLogEl = qs('#room-chat-log');
    this.chatForm = qs('#room-chat-form');
    this.chatInput = qs('#room-chat-input');

    this.gameNameEl = qs('#room-game-name');
    this.gameMetaEl = qs('#room-game-meta');
    this.medleyGroup = qs('#medley-settings-group');
    this.medleyCountEl = qs('#medley-count-label');
    this.medleyPreviewEl = qs('#medley-list-preview');
    this.omokGroup = qs('#omok-settings-group');

    this.startHintEl = qs('#room-start-hint');
    this.readyBtn = qs('#btn-toggle-ready');
    this.fillAiBtn = qs('#btn-fill-ai-start');
    this.startBtn = qs('#btn-start-match');

    this.pickerModal = qs('#picker-modal');
    this.pickerTitle = qs('#picker-title');
    this.pickerSearch = qs('#picker-search');
    this.pickerList = qs('#picker-list');
    this.confirmMedleyBtn = qs('#btn-confirm-medley');

    this._bindEvents();
  }

  _getInviteUrl() {
    const code = this.network.room?.code;
    if (!code) return window.location.href;
    const base = `${window.location.origin}${window.location.pathname}?room=${code}`;
    const gasUrl = this.network.getInviteGasUrl?.() || '';
    return gasUrl ? `${base}&gas=${encodeURIComponent(gasUrl)}` : base;
  }

  _bindEvents() {
    qs('#btn-copy-link')?.addEventListener('click', async () => {
      const code = this.network.room?.code;
      if (!code) return;
      const url = this._getInviteUrl();
      try {
        await navigator.clipboard.writeText(url);
        showToast('초대 링크가 복사되었습니다!', 'success');
      } catch (_) {
        showToast(`방 코드: ${code}`);
      }
    });

    this.openGuestTabBtn?.addEventListener('click', () => {
      const url = this._getInviteUrl();
      sound.play('click');
      // noopener가 없으면 새 탭이 내 열쇠(sessionStorage)까지 복사해 나와 같은 사람이 된다.
      window.open(url, '_blank', 'noopener');
    });

    this.fillAiBtn?.addEventListener('click', async () => {
      const gameId = this.network.room?.settings?.gameId || 'omok';
      sound.play('start');
      await this.network.leaveRoom();
      this.clearChat();
      if (this.onStartWithAi) this.onStartWithAi({ gameId });
    });

    qs('#btn-leave-room')?.addEventListener('click', async () => {
      sound.play('click');
      await this.network.leaveRoom();
      this.onLeave();
    });

    this.chatForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = this.chatInput?.value || '';
      if (!text.trim()) return;
      this.chatInput.value = '';
      await this.network.sendChat(text);
    });

    qsa('.emote-btn[data-emote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('emote');
        this.network.sendEmote(btn.dataset.emote);
      });
    });

    qsa('.format-btn[data-format]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.network.slot !== 'host') return;
        sound.play('click');
        const fmt = btn.dataset.format;
        const patch = { matchFormat: fmt };
        if (fmt === 'medley' && (!this.network.room?.settings?.medleyGames?.length)) {
          patch.medleyGames = this._pickRandomMedley(3);
        }
        this.network.updateSettings(patch);
      });
    });

    qsa('[data-medley-rand]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.network.slot !== 'host') return;
        sound.play('click');
        const count = Number(btn.dataset.medleyRand);
        this.network.updateSettings({
          matchFormat: 'medley',
          medleyGames: this._pickRandomMedley(count)
        });
      });
    });

    qsa('.format-btn[data-omok-timeout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.network.slot !== 'host') return;
        sound.play('click');
        this.network.updateSettings({ omokTimeoutMode: btn.dataset.omokTimeout });
      });
    });

    qs('#btn-open-picker')?.addEventListener('click', () => this.openPicker('single'));
    qs('#btn-medley-pick')?.addEventListener('click', () => this.openPicker('medley'));
    qs('#btn-close-picker')?.addEventListener('click', () => this.pickerModal?.classList.add('hidden'));
    this.pickerSearch?.addEventListener('input', () => this._renderPickerList());
    this.confirmMedleyBtn?.addEventListener('click', () => {
      if (this.tempMedley.length < 3 || this.tempMedley.length > 7) {
        showToast('종합 대결은 3~7개 게임을 선택해야 합니다.', 'error');
        return;
      }
      this.network.updateSettings({ matchFormat: 'medley', medleyGames: [...this.tempMedley] });
      this.pickerModal?.classList.add('hidden');
    });

    this.readyBtn?.addEventListener('click', async () => {
      const me = this.network.room?.players?.[this.network.slot];
      if (!me) return;
      sound.play('click');
      await this.network.setReady(!me.ready);
    });

    this.startBtn?.addEventListener('click', async () => {
      if (this.network.slot !== 'host') return;
      const room = this.network.room;
      if (!room) return;
      const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
      const missing = slots.some((s) => !room.players[s]);
      if (missing) {
        showToast(`${room.maxPlayers}명이 모두 입장해야 시작할 수 있습니다.`, 'error');
        return;
      }
      const unready = slots.some((s) => s !== 'host' && !room.players[s]?.ready);
      if (unready) {
        showToast('모든 참가자가 준비 완료 상태여야 합니다.', 'error');
        return;
      }
      sound.play('start');
      const startAt = this.network.getServerNow() + 3100;
      const seed = `${room.code}_${Date.now()}`;
      await this.network.sendEvent('start_match', {
        startAt,
        seed,
        settings: room.settings
      });
    });
  }

  _pickRandomMedley(count) {
    const maxP = this.network.room?.maxPlayers || 2;
    const pool = GAME_CATALOG.filter((g) => g.players === maxP);
    return shuffle(pool).slice(0, count).map((g) => g.id);
  }

  openPicker(mode) {
    if (this.network.slot !== 'host') return;
    this.pickerMode = mode;
    this.tempMedley = [...(this.network.room?.settings?.medleyGames || [])];
    if (this.pickerTitle) {
      this.pickerTitle.textContent = mode === 'medley' ? '종합 대결 종목 선택 (3~7개)' : '게임 변경';
    }
    this.confirmMedleyBtn?.classList.toggle('hidden', mode !== 'medley');
    if (this.pickerSearch) this.pickerSearch.value = '';
    this._renderPickerList();
    this.pickerModal?.classList.remove('hidden');
  }

  _renderPickerList() {
    if (!this.pickerList) return;
    const maxP = this.network.room?.maxPlayers || 2;
    const disabled = new Set(this.network.systemConfig?.disabledGames || []);
    const q = (this.pickerSearch?.value || '').trim().toLowerCase();
    const list = GAME_CATALOG
      .filter((g) => g.players === maxP && !disabled.has(g.id) && (!q || g.name.toLowerCase().includes(q)))
      .slice(0, 60);
    this.pickerList.innerHTML = '';
    for (const g of list) {
      const selected = this.pickerMode === 'medley'
        ? this.tempMedley.includes(g.id)
        : this.network.room?.settings?.gameId === g.id;
      const btn = el('button', {
        type: 'button',
        className: `picker-item ${selected ? 'selected' : ''}`,
        onClick: () => {
          sound.play('click');
          if (this.pickerMode === 'single') {
            this.network.updateSettings({ gameId: g.id });
            this.pickerModal?.classList.add('hidden');
          } else {
            const idx = this.tempMedley.indexOf(g.id);
            if (idx >= 0) this.tempMedley.splice(idx, 1);
            else if (this.tempMedley.length < 7) this.tempMedley.push(g.id);
            else showToast('최대 7개까지 선택할 수 있습니다.', 'error');
            this._renderPickerList();
          }
        }
      }, [
        el('span', { textContent: g.icon }),
        el('span', { textContent: g.name })
      ]);
      this.pickerList.appendChild(btn);
    }
  }

  renderRoom(room) {
    if (!room) return;
    const isHost = this.network.slot === 'host';
    if (this.codeEl) this.codeEl.textContent = room.code;
    if (this.capEl) this.capEl.textContent = `${room.maxPlayers}인 방`;

    // Render exact slots for room.maxPlayers (2, 3, or 4)
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    if (this.slotsEl) {
      this.slotsEl.innerHTML = '';
      slots.forEach((slotKey, i) => {
        const p = room.players?.[slotKey];
        const score = room.seriesScores?.[slotKey] || 0;
        const hasStreak = room.streak?.slot === slotKey && room.streak?.count >= 2;
        const card = el('div', {
          className: `slot-card ${p ? (p.ready ? 'is-ready' : '') : 'is-empty'}`,
          dataset: { slot: slotKey }
        });
        if (p) {
          const left = el('div', {}, [
            el('div', { className: 'slot-name', textContent: `${p.nickname}${slotKey === this.network.slot ? ' (나)' : ''}` }),
            el('div', {
              className: 'slot-role',
              textContent: `${slotKey === 'host' ? '방장' : `참가자 ${i}`}${score > 0 ? ` · 누적 ${score}승` : ''}${hasStreak ? ` · ${room.streak.count}연승` : ''}`
            })
          ]);
          const right = el('div', {
            className: 'slot-status',
            textContent: slotKey === 'host' ? '방장' : (p.ready ? '준비 완료' : '대기 중')
          });
          card.appendChild(left);
          card.appendChild(right);
        } else {
          card.appendChild(el('div', { className: 'slot-role', textContent: `빈 자리 (${i + 1}/${room.maxPlayers})` }));
          card.appendChild(el('div', { className: 'slot-status', textContent: '입장 대기' }));
        }
        this.slotsEl.appendChild(card);
      });
    }

    // Settings reflection
    const settings = room.settings || {};
    const gameMeta = GAME_BY_ID.get(settings.gameId) || GAME_CATALOG.find((g) => g.players === room.maxPlayers);
    if (this.gameNameEl && gameMeta) this.gameNameEl.textContent = `${gameMeta.icon} ${gameMeta.name}`;
    if (this.gameMetaEl && gameMeta) this.gameMetaEl.textContent = `${CAT_LABELS[gameMeta.category] || ''} · ${gameMeta.duration}`;

    qsa('.format-btn[data-format]').forEach((b) => {
      b.classList.toggle('active', b.dataset.format === settings.matchFormat);
      b.disabled = !isHost;
    });
    qsa('[data-medley-rand]').forEach((b) => { b.disabled = !isHost; });
    const pickBtn = qs('#btn-open-picker');
    if (pickBtn) pickBtn.disabled = !isHost;
    const medPickBtn = qs('#btn-medley-pick');
    if (medPickBtn) medPickBtn.disabled = !isHost;

    const isMedley = settings.matchFormat === 'medley';
    this.medleyGroup?.classList.toggle('hidden', !isMedley);
    if (isMedley) {
      const mList = settings.medleyGames || [];
      if (this.medleyCountEl) this.medleyCountEl.textContent = String(mList.length);
      if (this.medleyPreviewEl) {
        this.medleyPreviewEl.textContent = mList.length
          ? mList.map((id, idx) => `${idx + 1}. ${GAME_BY_ID.get(id)?.name || id}`).join(' · ')
          : '3~7개 게임을 선택하세요.';
      }
    }

    const isOmok = settings.gameId === 'omok' && !isMedley;
    this.omokGroup?.classList.toggle('hidden', !isOmok);
    qsa('.format-btn[data-omok-timeout]').forEach((b) => {
      b.classList.toggle('active', b.dataset.omokTimeout === (settings.omokTimeoutMode || 'random'));
      b.disabled = !isHost;
    });

    // Connection & test mode helper banner
    if (this.netTextEl) {
      this.netTextEl.textContent = this.network.isLocalMode
        ? '로컬 멀티탭 모드 · 같은 브라우저 다른 탭에서 방 코드로 참가 가능 (다른 기기 대전은 설정에서 GAS URL 입력)'
        : '온라인 GAS 서버 연결됨 · 초대 링크로 다른 기기 친구와 실시간 대전 가능';
    }
    this.openGuestTabBtn?.classList.toggle('hidden', !this.network.isLocalMode);

    // Ready, AI fill & Start button states
    const me = room.players?.[this.network.slot];
    const joinedCount = slots.filter((s) => Boolean(room.players?.[s])).length;
    const full = joinedCount === slots.length;
    const allReady = slots.every((s) => s === 'host' || Boolean(room.players?.[s]?.ready));

    if (this.readyBtn) {
      this.readyBtn.classList.toggle('hidden', isHost);
      this.readyBtn.textContent = me?.ready ? '준비 취소' : '준비하기';
    }
    if (this.fillAiBtn) {
      this.fillAiBtn.classList.toggle('hidden', !isHost || full);
    }
    if (this.startBtn) {
      this.startBtn.classList.toggle('hidden', !isHost);
      this.startBtn.disabled = false;
      this.startBtn.classList.toggle('btn-primary', full && allReady);
      this.startBtn.classList.toggle('btn-secondary', !(full && allReady));
    }
    if (this.startHintEl) {
      if (!full) {
        this.startHintEl.textContent = `${joinedCount}/${room.maxPlayers}명 입장 · 친구가 방 코드(${room.code})로 입장할 때까지 대기 중입니다.`;
      } else if (!allReady) {
        this.startHintEl.textContent = `${room.maxPlayers}/${room.maxPlayers}명 입장 완료 · 모든 참가자가 [준비하기]를 누르면 시작할 수 있습니다.`;
      } else {
        this.startHintEl.textContent = isHost
          ? '모든 참가자 준비 완료! [게임 시작]을 눌러 바로 시작하세요.'
          : '준비 완료! 방장이 [게임 시작]을 누르면 곧 시작됩니다.';
      }
    }
  }

  handleRoomEvent(evt) {
    if (!evt) return;
    if (evt.type === 'chat') {
      if (!this.chatLogEl) return;
      const row = document.createElement('div');
      row.className = 'chat-msg';
      row.innerHTML = `<strong>${escapeHtml(evt.payload?.nickname || evt.fromSlot)}</strong><span>${escapeHtml(evt.payload?.text || '')}</span>`;
      this.chatLogEl.appendChild(row);
      this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight;
    } else if (evt.type === 'emote') {
      sound.play('emote');
      const slotCard = this.slotsEl?.querySelector(`[data-slot="${evt.fromSlot}"]`);
      if (slotCard) {
        const bubble = el('div', { className: 'emote-bubble', textContent: evt.payload?.emoji || '🔥' });
        slotCard.appendChild(bubble);
        setTimeout(() => bubble.remove(), 1500);
      }
    } else if (evt.type === 'start_match') {
      this.onStartMatch(evt.payload);
    }
  }

  clearChat() {
    if (this.chatLogEl) this.chatLogEl.innerHTML = '';
  }
}
