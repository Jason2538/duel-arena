/**
 * DUEL ARENA 메인 부트스트랩
 * - 비회원 즉시 플레이, 회원 인증, 실시간 랭킹, 비밀번호 보호 관리자 대시보드,
 *   환경 설정 모달, AI 학습 대전, 3,000종 카탈로그 통합
 */

import { NetworkManager } from './net/network-manager.js';
import { AuthController } from './ui/auth.js';
import { SettingsController } from './ui/settings.js';
import { LobbyController } from './ui/lobby.js';
import { RankingController } from './ui/ranking.js';
import { AdminController } from './ui/admin.js';
import { RoomController } from './ui/room.js';
import { GameShellController } from './ui/game-shell.js';
import { applyTheme, getTheme, toggleTheme } from './ui/theme.js';
import { qs, qsa, installAntiDragGuards, showToast } from './utils/dom.js';
import { sound } from './utils/sound.js';

const ALL_VIEWS = ['#view-lobby', '#view-ranking', '#view-admin', '#view-room', '#view-game'];

function switchView(viewId) {
  ALL_VIEWS.forEach((id) => {
    const el = qs(id);
    if (!el) return;
    const active = id === viewId;
    el.classList.toggle('hidden', !active);
    el.classList.toggle('view-active', active);
  });
}

function updateSoundButton() {
  const icon = qs('#sound-icon');
  const label = qs('#sound-label');
  if (icon) icon.textContent = sound.muted ? '🔇' : '🔊';
  if (label) label.textContent = sound.muted ? '음소거' : '사운드';
}

function renderAnnouncement(systemConfig) {
  const bar = qs('#global-announcement');
  if (!bar) return;
  const text = (systemConfig?.announcement || '').trim();
  const maint = Boolean(systemConfig?.maintenanceMode);
  if (maint) {
    bar.textContent = `🔧 시스템 점검 중입니다${text ? ` · ${text}` : ''}`;
    bar.classList.remove('hidden');
  } else if (text) {
    bar.textContent = `📢 ${text}`;
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}

async function boot() {
  installAntiDragGuards();
  applyTheme(getTheme());
  updateSoundButton();

  const network = new NetworkManager();
  const pingTextEl = qs('#ping-text');
  if (pingTextEl) pingTextEl.textContent = network.getPingText();

  const gameShell = new GameShellController({
    network,
    onBackToRoom: () => {
      switchView('#view-room');
      if (network.room) roomCtrl.renderRoom(network.room);
    },
    onEnterGame: () => switchView('#view-game'),
    onExitAi: () => {
      switchView('#view-lobby');
      qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === 'lobby'));
    }
  });

  function updateAdminNavVisibility() {
    const isAdmin = network.currentUser?.role === 'admin' || Boolean(network.adminToken);
    const adminBtn = qs('#nav-admin-btn');
    if (adminBtn) adminBtn.classList.toggle('hidden', !isAdmin);
    if (!isAdmin && !qs('#view-admin')?.classList.contains('hidden')) {
      switchView('#view-lobby');
      qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === 'lobby'));
    }
  }

  function openAdminPortal() {
    if (network.room || gameShell.aiSession) {
      showToast('진행 중인 방이나 AI 대전을 먼저 나간 뒤 이동해 주세요.');
      return;
    }
    adminCtrl.requestAccess(() => {
      updateAdminNavVisibility();
      qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === 'admin'));
      switchView('#view-admin');
      adminCtrl.refreshAll();
    });
  }

  const authCtrl = new AuthController({
    network,
    onAuthChanged: () => {
      renderAnnouncement(network.systemConfig);
      lobbyCtrl.renderCatalog();
      updateAdminNavVisibility();
    },
    onAdminLogin: () => {
      updateAdminNavVisibility();
      openAdminPortal();
    }
  });

  const lobbyCtrl = new LobbyController({
    network,
    onEnteredRoom: () => {
      switchView('#view-room');
      roomCtrl.renderRoom(network.room);
    },
    onStartAiPractice: ({ gameId, difficulty }) => {
      switchView('#view-game');
      gameShell.startAiPractice({ gameId, difficulty });
    },
    onRequireAuth: () => authCtrl.openAuthOverlay('login')
  });

  const rankingCtrl = new RankingController({ network });

  const adminCtrl = new AdminController({
    network,
    onSystemUpdated: () => {
      renderAnnouncement(network.systemConfig);
      lobbyCtrl.renderCatalog();
    },
    onUnlocked: () => {
      updateAdminNavVisibility();
    },
    onLocked: () => {
      updateAdminNavVisibility();
      switchView('#view-lobby');
      qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === 'lobby'));
    }
  });

  const settingsCtrl = new SettingsController({
    network,
    onSoundChanged: () => updateSoundButton(),
    onAiDiffChanged: (diff) => lobbyCtrl.setDefaultAiDifficulty(diff),
    onPingChanged: () => {
      if (pingTextEl) pingTextEl.textContent = network.getPingText();
    }
  });

  const roomCtrl = new RoomController({
    network,
    onLeave: () => {
      gameShell.cleanup();
      gameShell.matchState = null;
      roomCtrl.clearChat();
      switchView('#view-lobby');
    },
    onStartMatch: (payload) => {
      switchView('#view-game');
      gameShell.startMatch(payload);
    },
    onStartWithAi: ({ gameId }) => {
      switchView('#view-game');
      gameShell.startAiPractice({ gameId, difficulty: lobbyCtrl.aiDifficulty });
    }
  });

  network.addEventListener('system', (e) => {
    renderAnnouncement(e.detail?.system);
    lobbyCtrl.renderCatalog();
  });

  network.addEventListener('auth', () => {
    authCtrl.syncUserUi();
    updateAdminNavVisibility();
  });

  network.addEventListener('match_recorded', () => {
    if (!qs('#view-ranking')?.classList.contains('hidden')) {
      rankingCtrl.refresh();
    }
  });

  network.addEventListener('room', (e) => {
    const room = e.detail?.room;
    if (!room) return;
    if (!qs('#view-room')?.classList.contains('hidden')) {
      roomCtrl.renderRoom(room);
    }
  });

  // 연결이 오래 끊겨 자리가 비워졌다가 다시 들어온 경우: 하던 경기는 이미 끝났으므로 대기실로
  network.addEventListener('rejoined', () => {
    if (!gameShell.matchState) return;
    gameShell.cleanup();
    gameShell.matchState = null;
    qs('#result-modal')?.classList.add('hidden');
    switchView('#view-room');
    roomCtrl.renderRoom(network.room);
    showToast('연결이 끊겨 경기가 끝났습니다. 대기실로 돌아왔어요.');
  });

  network.addEventListener('kicked', (e) => {
    gameShell.cleanup();
    gameShell.matchState = null;
    qs('#result-modal')?.classList.add('hidden');
    roomCtrl.clearChat();
    switchView('#view-lobby');
    showToast(e.detail?.message || '방에서 나왔습니다.', 'error');
  });

  network.addEventListener('event', (e) => {
    const evt = e.detail;
    roomCtrl.handleRoomEvent(evt);
    gameShell.handleRemoteEvent(evt);
  });

  network.addEventListener('ping', (e) => {
    if (pingTextEl && e.detail?.text) {
      pingTextEl.textContent = e.detail.text;
    }
  });

  // Topbar Navigation
  qsa('.nav-link[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.play('click');
      const target = btn.dataset.nav;
      if (network.room || gameShell.aiSession) {
        showToast('진행 중인 방이나 AI 대전을 먼저 나간 뒤 이동해 주세요.');
        return;
      }

      if (target === 'ranking') {
        qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b === btn));
        switchView('#view-ranking');
        rankingCtrl.refresh();
      } else if (target === 'admin') {
        openAdminPortal();
      } else {
        qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b === btn));
        switchView('#view-lobby');
        if (target === 'catalog') qs('#catalog-section')?.scrollIntoView({ behavior: 'smooth' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  qs('#btn-theme-toggle')?.addEventListener('click', () => {
    sound.play('click');
    toggleTheme();
    settingsCtrl.syncInputs();
  });

  qs('#btn-sound-toggle')?.addEventListener('click', () => {
    sound.toggleMute();
    updateSoundButton();
    settingsCtrl.syncInputs();
    if (!sound.muted) sound.play('click');
  });

  // Owner-only invisible admin entry triggers:
  // 1) Click/tap DUEL ARENA logo 5 times within 2.5s
  let brandTapCount = 0;
  let brandTapResetTimer = null;
  qs('#brand-home')?.addEventListener('click', (e) => {
    brandTapCount++;
    clearTimeout(brandTapResetTimer);
    brandTapResetTimer = setTimeout(() => { brandTapCount = 0; }, 2500);
    if (brandTapCount >= 5) {
      e.preventDefault();
      brandTapCount = 0;
      sound.play('click');
      openAdminPortal();
    }
  });

  // 2) Keyboard shortcut Ctrl+Shift+A (ignored inside inputs)
  document.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === 'A') {
      e.preventDefault();
      openAdminPortal();
    }
  });

  // 초대 링크의 ?gas=서버주소: 링크는 누구나 만들 수 있으므로 저장하지 않고, 이 탭에서 비회원으로만 연결한다.
  const params = new URLSearchParams(window.location.search);
  const gasParam = params.get('gas');
  if (gasParam && /^https:\/\/script\.google\.com\/macros\//i.test(gasParam)) {
    if (network.connectGuestServer(gasParam)) {
      showToast('초대 링크의 서버에 비회원으로 연결했습니다. 여기서는 로그인할 수 없어요.');
    }
    if (pingTextEl) pingTextEl.textContent = network.getPingText();
    settingsCtrl.syncInputs();
  }

  await authCtrl.restoreSession();
  updateAdminNavVisibility();
  renderAnnouncement(network.systemConfig);
  lobbyCtrl.renderCatalog();

  // 3) URL trigger (?admin=1 or #admin) or ?room=CODE invite link
  const inviteCode = params.get('room');
  if (inviteCode) {
    if (qs('#input-room-code')) qs('#input-room-code').value = inviteCode.toUpperCase();
    const res = await network.probeRoom(inviteCode);
    if (res.ok) {
      await lobbyCtrl.joinByCode(inviteCode);
    } else {
      showToast('초대 링크의 방을 찾을 수 없습니다.', 'error');
    }
  } else if (params.get('admin') === '1' || window.location.hash === '#admin') {
    openAdminPortal();
  }
}

boot();
