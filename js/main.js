/**
 * DUEL ARENA 메인 부트스트랩
 * - 회원 인증/로그인 게이트, 랭킹, 관리자 대시보드, 3,000종 카탈로그, 대기실, 게임 셸 통합
 */

import { NetworkManager } from './net/network-manager.js';
import { AuthController } from './ui/auth.js';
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

  const lobbyCtrl = new LobbyController({
    network,
    onEnteredRoom: () => {
      switchView('#view-room');
      roomCtrl.renderRoom(network.room);
    }
  });

  const rankingCtrl = new RankingController({ network });

  const adminCtrl = new AdminController({
    network,
    onSystemUpdated: () => {
      renderAnnouncement(network.systemConfig);
      lobbyCtrl.renderCatalog();
    },
    onLocked: () => {
      switchView('#view-lobby');
      qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === 'lobby'));
    }
  });

  const gameShell = new GameShellController({
    network,
    onBackToRoom: () => {
      switchView('#view-room');
      if (network.room) roomCtrl.renderRoom(network.room);
    }
  });

  const roomCtrl = new RoomController({
    network,
    onLeave: () => {
      gameShell.cleanup();
      roomCtrl.clearChat();
      switchView('#view-lobby');
    },
    onStartMatch: (payload) => {
      switchView('#view-game');
      gameShell.startMatch(payload);
    }
  });

  const authCtrl = new AuthController({
    network,
    onAuthChanged: () => {
      renderAnnouncement(network.systemConfig);
      lobbyCtrl.renderCatalog();
    }
  });

  network.addEventListener('system', (e) => {
    renderAnnouncement(e.detail?.system);
    lobbyCtrl.renderCatalog();
  });

  network.addEventListener('auth', () => {
    authCtrl.syncUserUi();
  });

  network.addEventListener('room', (e) => {
    const room = e.detail?.room;
    if (!room) return;
    if (!qs('#view-room')?.classList.contains('hidden')) {
      roomCtrl.renderRoom(room);
    }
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
      if (network.room && (target === 'ranking' || target === 'admin' || target === 'lobby')) {
        showToast('대기실이나 게임 중에는 먼저 나가기 버튼을 눌러 이동해 주세요.');
        return;
      }
      if (target === 'ranking') {
        qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b === btn));
        switchView('#view-ranking');
        rankingCtrl.refresh();
      } else if (target === 'admin') {
        adminCtrl.requestAccess(() => {
          qsa('.nav-link[data-nav]').forEach((b) => b.classList.toggle('active', b === btn));
          switchView('#view-admin');
          adminCtrl.refreshAll();
        });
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
  });

  qs('#btn-sound-toggle')?.addEventListener('click', () => {
    sound.toggleMute();
    updateSoundButton();
    if (!sound.muted) sound.play('click');
  });

  await authCtrl.restoreSession();
  renderAnnouncement(network.systemConfig);
  lobbyCtrl.renderCatalog();

  // Handle ?room=CODE invite link for both guests and logged-in users
  const params = new URLSearchParams(window.location.search);
  const inviteCode = params.get('room');
  if (inviteCode) {
    if (qs('#input-room-code')) qs('#input-room-code').value = inviteCode.toUpperCase();
    const res = await network.probeRoom(inviteCode);
    if (res.ok) {
      await lobbyCtrl.joinByCode(inviteCode);
    } else {
      showToast('초대 링크의 방을 찾을 수 없습니다.', 'error');
    }
  }
}

boot();
