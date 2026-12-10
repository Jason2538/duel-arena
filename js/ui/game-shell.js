/**
 * 경기 진행 셸:
 * - 온라인 멀티플레이(3-2-1 카운트다운, WebRTC/GAS 하이브리드, 단판/3선/5선/종합, 재대결 누적)
 * - AI 학습 대전 모드 (종목별 목표·조작·전략 가이드 + AI 봇 대전 + 전적 기록)
 */

import { GAME_BY_ID } from '../games/catalog.js';
import { createGameInstance } from '../games/registry.js';
import { AiBotRunner, getLearningGuide } from '../games/ai-bot.js';
import { qs, el, showToast } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

const SLOTS_BY_MAX = {
  2: ['host', 'guest'],
  3: ['host', 'guest', 'guest2'],
  4: ['host', 'guest', 'guest2', 'guest3']
};

export class GameShellController {
  constructor({ network, onBackToRoom, onExitAi }) {
    this.network = network;
    this.onBackToRoom = onBackToRoom;
    this.onExitAi = onExitAi;

    this.activeGame = null;
    this.aiRunner = null;
    this.aiSession = null; // { gameId, difficulty, wins, losses }
    this.countdownTimer = null;
    this.matchState = null;

    this.hudNameEl = qs('#hud-game-name');
    this.hudSeriesEl = qs('#hud-series-info');
    this.hudScoresEl = qs('#hud-scores');
    this.bannerEl = qs('#game-stage-banner');
    this.stageEl = qs('#game-stage');
    this.guideBoxEl = qs('#learning-guide-box');
    this.countdownOverlay = qs('#countdown-overlay');
    this.countdownNumEl = qs('#countdown-num');
    this.exitBtn = qs('#btn-exit-game');

    this.resultModal = qs('#result-modal');
    this.resultTitleEl = qs('#result-title');
    this.resultReasonEl = qs('#result-reason');
    this.resultScoresEl = qs('#result-scores');
    this.resultRematchEl = qs('#result-rematch-status');
    this.rematchBtn = qs('#btn-rematch');
    this.backToRoomBtn = qs('#btn-back-to-room');

    this._bindEvents();
  }

  _bindEvents() {
    this.exitBtn?.addEventListener('click', () => {
      const wasAi = Boolean(this.aiSession);
      this.cleanup();
      if (wasAi) {
        this.aiSession = null;
        if (this.onExitAi) this.onExitAi();
        return;
      }
      if (this.network.slot === 'host') {
        this.network.sendEvent('phase_change', { phase: 'lobby' });
      }
      this.onBackToRoom();
    });

    this.backToRoomBtn?.addEventListener('click', () => {
      this.resultModal?.classList.add('hidden');
      const wasAi = Boolean(this.aiSession);
      this.cleanup();
      if (wasAi) {
        this.aiSession = null;
        if (this.onExitAi) this.onExitAi();
        return;
      }
      if (this.network.slot === 'host') {
        this.network.sendEvent('phase_change', { phase: 'lobby' });
      }
      this.onBackToRoom();
    });

    this.rematchBtn?.addEventListener('click', async () => {
      sound.play('click');
      if (this.aiSession) {
        this.resultModal?.classList.add('hidden');
        this._launchAiRound();
        return;
      }
      this.rematchBtn.disabled = true;
      await this.network.voteRematch();
    });
  }

  // =========================================================================
  // AI 학습 대전 모드
  // =========================================================================
  startAiPractice({ gameId = 'omok', difficulty = 'normal' }) {
    this.aiSession = { gameId, difficulty, wins: 0, losses: 0 };
    this.matchState = null;
    this.resultModal?.classList.add('hidden');
    this._launchAiRound();
  }

  _launchAiRound() {
    this.cleanup();
    const s = this.aiSession;
    if (!s) return;
    const meta = GAME_BY_ID.get(s.gameId);
    if (!meta) return;

    const slots = SLOTS_BY_MAX[meta.players] || ['host', 'guest'];
    const myNick = this.network.currentUser?.nickname || this.network.nickname || '나';
    const fakeRoom = {
      code: 'AI-LAB',
      maxPlayers: meta.players,
      settings: { gameId: meta.id, omokTimeoutMode: 'random' },
      players: Object.fromEntries(slots.map((k, idx) => [
        k,
        { slot: k, nickname: k === 'host' ? myNick : `AI 코치${meta.players > 2 ? ` ${idx}` : ''}`, ready: true }
      ]))
    };

    if (this.exitBtn) this.exitBtn.textContent = '로비로';
    if (this.backToRoomBtn) this.backToRoomBtn.textContent = '로비로 돌아가기';

    const diffLabel = s.difficulty === 'easy' ? '입문' : s.difficulty === 'hard' ? '고수' : '보통';
    if (this.hudNameEl) this.hudNameEl.textContent = `${meta.icon} ${meta.name}`;
    if (this.hudSeriesEl) this.hudSeriesEl.textContent = `AI 학습 대전 · ${diffLabel}`;

    this._renderGuide(meta);
    this._renderFakeHudScores(fakeRoom, {});

    const game = createGameInstance(meta.id, {
      stage: this.stageEl,
      bannerEl: this.bannerEl,
      network: null,
      room: fakeRoom,
      mySlot: 'host',
      players: slots,
      seed: `AI_${meta.id}_${Date.now()}`,
      onScoresUpdate: (scores) => this._renderFakeHudScores(fakeRoom, scores),
      sendGameEvent: () => {},
      sendRealtime: () => {},
      onFinish: (res) => this._handleAiFinish(fakeRoom, meta, res)
    });

    this.activeGame = game;
    game.init();
    this.aiRunner = new AiBotRunner({ game, meta, players: slots, difficulty: s.difficulty });

    this._runCountdown(this.network.getServerNow() + 1800, () => {
      if (this.activeGame === game && !game.finished) {
        sound.play('start');
        game.start();
        this.aiRunner?.start();
      }
    });
  }

  _renderGuide(meta) {
    if (!this.guideBoxEl) return;
    const guide = getLearningGuide(meta);
    this.guideBoxEl.classList.remove('hidden');
    this.guideBoxEl.innerHTML = '';
    [
      ['🎯 목표', guide.goal],
      ['🎮 조작법', guide.controls],
      ['💡 학습 팁', guide.tip]
    ].forEach(([title, body]) => {
      this.guideBoxEl.appendChild(el('div', { className: 'learning-guide-col' }, [
        el('strong', { textContent: title }),
        el('span', { textContent: body })
      ]));
    });
  }

  _renderFakeHudScores(fakeRoom, roundScores) {
    if (!this.hudScoresEl) return;
    const slots = SLOTS_BY_MAX[fakeRoom.maxPlayers] || ['host', 'guest'];
    const colors = { host: '#0071E3', guest: '#FF3B30', guest2: '#34C759', guest3: '#FF9500' };
    this.hudScoresEl.innerHTML = '';
    slots.forEach((s) => {
      const p = fakeRoom.players[s];
      if (!p) return;
      this.hudScoresEl.appendChild(el('span', { className: 'hud-player' }, [
        el('span', { className: 'hud-dot', style: `background:${colors[s]}` }),
        el('span', { textContent: `${p.nickname}: ${roundScores?.[s] ?? 0}` })
      ]));
    });
  }

  async _handleAiFinish(fakeRoom, meta, { winnerSlot, reason }) {
    if (this.aiRunner) {
      this.aiRunner.stop();
      this.aiRunner = null;
    }
    const won = winnerSlot === 'host';
    const draw = !winnerSlot;
    if (won) {
      this.aiSession.wins++;
      sound.play('win');
    } else {
      if (!draw) this.aiSession.losses++;
      sound.play('lose');
    }

    await this.network.recordAiMatch({
      gameId: meta.id,
      maxPlayers: meta.players,
      won,
      draw,
      reason: `AI 학습 (${this.aiSession.difficulty}) · ${reason || '종료'}`
    }).catch(() => {});

    if (this.resultTitleEl) {
      this.resultTitleEl.textContent = won ? 'AI 학습 승리!' : draw ? '무승부!' : 'AI 승리 — 다시 도전해 보세요!';
    }
    if (this.resultReasonEl) {
      this.resultReasonEl.textContent = reason || '학습 대전이 종료되었습니다.';
    }
    if (this.resultScoresEl) {
      this.resultScoresEl.innerHTML = '';
      this.resultScoresEl.appendChild(el('div', { className: 'result-row' }, [
        el('strong', { textContent: `${fakeRoom.players.host.nickname}` }),
        el('span', { textContent: `학습 전적 ${this.aiSession.wins}승 ${this.aiSession.losses}패` })
      ]));
    }
    if (this.resultRematchEl) {
      this.resultRematchEl.textContent = !this.network.isLocalMode
        ? 'AI 연습 경기는 랭킹에 반영되지 않습니다. 회원끼리 대결하면 점수가 올라갑니다.'
        : this.network.currentUser
        ? '로그인 계정 랭킹에 학습 경기 기록이 반영되었습니다!'
        : '재도전하거나 로그인해 내 랭킹에 전적을 쌓아보세요.';
    }
    if (this.rematchBtn) {
      this.rematchBtn.disabled = false;
      this.rematchBtn.textContent = 'AI와 한 판 더';
    }
    this.resultModal?.classList.remove('hidden');
  }

  // =========================================================================
  // 온라인 멀티플레이 모드
  // =========================================================================
  startMatch({ startAt, seed, settings }) {
    this.aiSession = null;
    const room = this.network.room;
    if (!room) return;
    if (this.exitBtn) this.exitBtn.textContent = '대기실로';
    if (this.backToRoomBtn) this.backToRoomBtn.textContent = '대기실로 복귀';
    if (this.rematchBtn) this.rematchBtn.textContent = '재대결 (누적 점수 유지)';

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

    if (meta) this._renderGuide(meta);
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
    if (!evt || this.aiSession) return;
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
      if (this.rematchBtn) this.rematchBtn.disabled = false;
      const room = this.network.room;
      if (room) {
        this.startMatch({
          startAt: this.network.getServerNow() + 2900,
          seed: `${room.code}_${evt.payload?.roundToken || Date.now()}`,
          settings: room.settings
        });
      }
    } else if (evt.type === 'round_result') {
      if (this.network.room) {
        if (this.resultModal?.classList.contains('hidden')) {
          if (this.activeGame) this.activeGame.finished = true;
          if (evt.payload?.winnerSlot === this.network.slot) sound.play('win');
          else sound.play('lose');
          this._showResultModal(evt.payload?.winnerSlot, evt.payload?.reason);
        } else {
          this._renderResultScores(this.network.room, evt.payload?.winnerSlot);
        }
      }
    } else if (evt.type === 'phase_change' && evt.payload?.phase === 'lobby') {
      this.resultModal?.classList.add('hidden');
      this.cleanup();
      this.onBackToRoom();
    }
  }

  cleanup() {
    if (this.aiRunner) {
      this.aiRunner.stop();
      this.aiRunner = null;
    }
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
