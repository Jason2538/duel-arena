/**
 * 경기 진행 셸: 3-2-1 Wall-clock 카운트다운, WebRTC/GAS 하이브리드 실행,
 * 단판 / 3판 2선승 / 5판 3선승 / 종합 대결(3~7종 + 서든데스), 재대결 누적 점수 유지
 */

import { GAME_BY_ID } from '../games/catalog.js';
import { createGameInstance } from '../games/registry.js';
import { qs, el, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

const SLOTS_BY_MAX = {
  2: ['host', 'guest'],
  3: ['host', 'guest', 'guest2'],
  4: ['host', 'guest', 'guest2', 'guest3']
};

export class GameShellController {
  constructor({ network, onBackToRoom }) {
    this.network = network;
    this.onBackToRoom = onBackToRoom;

    this.activeGame = null;
    this.countdownTimer = null;
    this.matchState = null;

    this.hudNameEl = qs('#hud-game-name');
    this.hudSeriesEl = qs('#hud-series-info');
    this.hudScoresEl = qs('#hud-scores');
    this.bannerEl = qs('#game-stage-banner');
    this.stageEl = qs('#game-stage');
    this.countdownOverlay = qs('#countdown-overlay');
    this.countdownNumEl = qs('#countdown-num');

    this.resultModal = qs('#result-modal');
    this.resultTitleEl = qs('#result-title');
    this.resultReasonEl = qs('#result-reason');
    this.resultScoresEl = qs('#result-scores');
    this.resultRematchEl = qs('#result-rematch-status');
    this.rematchBtn = qs('#btn-rematch');

    this._bindEvents();
  }

  _bindEvents() {
    qs('#btn-exit-game')?.addEventListener('click', () => {
      this.cleanup();
      if (this.network.slot === 'host') {
        this.network.sendEvent('phase_change', { phase: 'lobby' });
      }
      this.onBackToRoom();
    });

    qs('#btn-back-to-room')?.addEventListener('click', () => {
      this.resultModal?.classList.add('hidden');
      this.cleanup();
      if (this.network.slot === 'host') {
        this.network.sendEvent('phase_change', { phase: 'lobby' });
      }
      this.onBackToRoom();
    });

    this.rematchBtn?.addEventListener('click', async () => {
      sound.play('click');
      this.rematchBtn.disabled = true;
      await this.network.voteRematch();
    });
  }

  startMatch({ startAt, seed, settings }) {
    const room = this.network.room;
    if (!room) return;
    const fmt = settings?.matchFormat || 'single';
    const medleyGames = fmt === 'medley' && settings?.medleyGames?.length
      ? settings.medleyGames
      : [settings?.gameId || 'omok'];

    this.matchState = {
      format: fmt,
      targetWins: fmt === 'bo3' ? 2 : fmt === 'bo5' ? 3 : 1,
      medleyGames,
      roundIdx: 0,
      matchWins: {},
      baseSeed: seed || `${room.code}_${Date.now()}`,
      suddenDeath: false
    };
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    for (const s of slots) this.matchState.matchWins[s] = 0;

    this.resultModal?.classList.add('hidden');
    this._launchRound(startAt);
  }

  _launchRound(startAt) {
    this.cleanup();
    const room = this.network.room;
    if (!room || !this.matchState) return;
    const ms = this.matchState;
    const gameId = ms.format === 'medley'
      ? ms.medleyGames[ms.roundIdx % ms.medleyGames.length]
      : (room.settings?.gameId || 'omok');
    const meta = GAME_BY_ID.get(gameId);
    const slots = (SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest']).filter((s) => room.players?.[s]);

    if (this.hudNameEl) this.hudNameEl.textContent = meta ? `${meta.icon} ${meta.name}` : gameId;
    if (this.hudSeriesEl) {
      if (ms.suddenDeath) this.hudSeriesEl.textContent = '서든데스 연장전';
      else if (ms.format === 'medley') this.hudSeriesEl.textContent = `종합 ${ms.roundIdx + 1}/${ms.medleyGames.length}`;
      else if (ms.format === 'bo3') this.hudSeriesEl.textContent = '3판 2선승';
      else if (ms.format === 'bo5') this.hudSeriesEl.textContent = '5판 3선승';
      else this.hudSeriesEl.textContent = '단판 승부';
    }

    this._renderHudScores({});

    const game = createGameInstance(gameId, {
      stage: this.stageEl,
      bannerEl: this.bannerEl,
      network: this.network,
      room,
      mySlot: this.network.slot,
      players: slots,
      seed: `${ms.baseSeed}_r${ms.roundIdx}`,
      onScoresUpdate: (scores) => this._renderHudScores(scores),
      sendGameEvent: (payload) => this.network.sendEvent('game_evt', payload),
      sendRealtime: (payload) => this.network.sendRealtime(payload),
      onFinish: (res) => this._handleGameFinish(res)
    });

    this.activeGame = game;
    this.network.setActiveMode(true);
    game.init();

    if (meta?.category === 'arcade') {
      this.network.startRtcSession((fromSlot, msg) => {
        if (this.activeGame && !this.activeGame.finished) {
          this.activeGame.onRealtimeData(fromSlot, msg);
        }
      });
    }

    this._runCountdown(startAt, () => {
      if (this.activeGame === game && !game.finished) {
        if (this.network.slot === 'host') {
          this.network.sendEvent('phase_change', { phase: 'playing' });
        }
        sound.play('start');
        game.start();
      }
    });
  }

  _runCountdown(startAt, onGo) {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    const targetTime = typeof startAt === 'number' ? startAt : (this.network.getServerNow() + 2800);
    this.countdownOverlay?.classList.remove('hidden');

    const update = () => {
      const remMs = targetTime - this.network.getServerNow();
      if (remMs <= 0) {
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        this.countdownOverlay?.classList.add('hidden');
        onGo();
        return;
      }
      const sec = Math.min(3, Math.ceil(remMs / 1000));
      if (this.countdownNumEl && this.countdownNumEl.textContent !== String(sec)) {
        this.countdownNumEl.textContent = String(sec);
        sound.play('tick');
      }
    };
    update();
    this.countdownTimer = setInterval(update, 80);
  }

  _renderHudScores(roundScores) {
    const room = this.network.room;
    if (!this.hudScoresEl || !room) return;
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    this.hudScoresEl.innerHTML = '';
    const colors = { host: '#0071E3', guest: '#FF3B30', guest2: '#34C759', guest3: '#FF9500' };
    slots.forEach((s) => {
      const p = room.players?.[s];
      if (!p) return;
      const winCount = this.matchState?.matchWins?.[s] || 0;
      const curPts = roundScores?.[s] ?? 0;
      const item = el('span', { className: 'hud-player' }, [
        el('span', { className: 'hud-dot', style: `background:${colors[s]}` }),
        el('span', { textContent: `${p.nickname}: ${curPts}${this.matchState?.format !== 'single' ? ` (${winCount}승)` : ''}` })
      ]);
      this.hudScoresEl.appendChild(item);
    });
  }

  _handleGameFinish({ winnerSlot, reason }) {
    const ms = this.matchState;
    const room = this.network.room;
    if (!ms || !room) return;

    if (winnerSlot) {
      ms.matchWins[winnerSlot] = (ms.matchWins[winnerSlot] || 0) + 1;
    }

    // Check series / medley completion
    let matchOver = false;
    let finalWinner = winnerSlot;

    if (ms.format === 'single') {
      matchOver = true;
    } else if (ms.format === 'bo3' || ms.format === 'bo5') {
      if (winnerSlot && ms.matchWins[winnerSlot] >= ms.targetWins) {
        matchOver = true;
        finalWinner = winnerSlot;
      }
    } else if (ms.format === 'medley') {
      if (ms.suddenDeath) {
        if (winnerSlot) {
          matchOver = true;
          finalWinner = winnerSlot;
        }
      } else if (ms.roundIdx + 1 >= ms.medleyGames.length) {
        const entries = Object.entries(ms.matchWins).sort((a, b) => b[1] - a[1]);
        if (entries.length >= 2 && entries[0][1] === entries[1][1]) {
          ms.suddenDeath = true;
          showToast('종합 점수 동점! 서든데스 연장전을 시작합니다!');
        } else {
          matchOver = true;
          finalWinner = entries[0]?.[0] || null;
        }
      }
    }

    if (!matchOver) {
      ms.roundIdx++;
      const nextStartAt = this.network.getServerNow() + 2200;
      showToast(`${winnerSlot ? (room.players?.[winnerSlot]?.nickname + ' 라운드 승리!') : '무승부!'} 다음 라운드를 준비합니다.`);
      setTimeout(() => {
        if (this.matchState === ms) this._launchRound(nextStartAt);
      }, 900);
      return;
    }

    // Entire match finished -> persist cumulative seriesScores on server via host
    if (finalWinner === this.network.slot) sound.play('win');
    else sound.play('lose');

    if (this.network.slot === 'host') {
      this.network.sendEvent('round_result', {
        winnerSlot: finalWinner,
        reason,
        phase: 'result'
      });
    }
    this._showResultModal(finalWinner, reason);
  }

  _showResultModal(winnerSlot, reason) {
    const room = this.network.room;
    if (!room) return;
    const winnerName = winnerSlot ? (room.players?.[winnerSlot]?.nickname || winnerSlot) : '무승부';
    if (this.resultTitleEl) {
      this.resultTitleEl.textContent = winnerSlot ? `${winnerName} 승리!` : '무승부!';
    }
    if (this.resultReasonEl) {
      this.resultReasonEl.textContent = reason || '경기가 종료되었습니다.';
    }
    this._renderResultScores(room, winnerSlot);
    if (this.rematchBtn) this.rematchBtn.disabled = false;
    this.resultModal?.classList.remove('hidden');
  }

  _renderResultScores(room, tentativeWinner = null) {
    if (!this.resultScoresEl || !room) return;
    this.resultScoresEl.innerHTML = '';
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    slots.forEach((s) => {
      const p = room.players?.[s];
      if (!p) return;
      const baseWins = room.seriesScores?.[s] || 0;
      const streakText = room.streak?.slot === s && room.streak?.count >= 2 ? ` · ${room.streak.count}연승` : '';
      const row = el('div', { className: 'result-row' }, [
        el('strong', { textContent: `${p.nickname}${s === tentativeWinner ? ' 🏆' : ''}` }),
        el('span', { textContent: `누적 ${baseWins}승${streakText}` })
      ]);
      this.resultScoresEl.appendChild(row);
    });

    const votes = Object.keys(room.rematchVotes || {}).filter((s) => room.rematchVotes[s]).length;
    const total = slots.filter((s) => room.players?.[s]).length;
    if (this.resultRematchEl) {
      this.resultRematchEl.textContent = votes > 0 ? `재대결 투표: ${votes} / ${total}명 동의` : '재대결을 누르면 직전 누적 승수를 이어서 플레이합니다.';
    }
  }

  handleRemoteEvent(evt) {
    if (!evt) return;
    if (evt.type === 'game_evt' && this.activeGame && !this.activeGame.finished) {
      if (evt.fromSlot !== this.network.slot) {
        this.activeGame.onRemoteEvent(evt.payload);
      }
    } else if (evt.type === 'rt_delta' && this.activeGame && !this.activeGame.finished) {
      if (evt.fromSlot !== this.network.slot) {
        this.activeGame.onRealtimeData(evt.fromSlot, evt.payload);
      }
    } else if (evt.type === 'rematch_vote') {
      if (this.network.room) this._renderResultScores(this.network.room);
    } else if (evt.type === 'rematch_approved') {
      this.resultModal?.classList.add('hidden');
      const room = this.network.room;
      if (room) {
        this.startMatch({
          startAt: this.network.getServerNow() + 2900,
          seed: `${room.code}_${evt.payload?.roundToken || Date.now()}`,
          settings: room.settings
        });
      }
    } else if (evt.type === 'round_result') {
      if (this.network.room && !this.resultModal?.classList.contains('hidden')) {
        this._renderResultScores(this.network.room, evt.payload?.winnerSlot);
      }
    } else if (evt.type === 'phase_change' && evt.payload?.phase === 'lobby') {
      this.resultModal?.classList.add('hidden');
      this.cleanup();
      this.onBackToRoom();
    }
  }

  cleanup() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.countdownOverlay?.classList.add('hidden');
    if (this.activeGame) {
      this.activeGame.destroy();
      this.activeGame = null;
    }
    this.network.closeRtc();
    this.network.setActiveMode(false);
  }
}
