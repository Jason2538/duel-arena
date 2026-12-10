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
  constructor({ network, onBackToRoom, onExitAi, onEnterGame }) {
    this.network = network;
    this.onBackToRoom = onBackToRoom;
    this.onExitAi = onExitAi;
    this.onEnterGame = onEnterGame;

    this.activeGame = null;
    this.aiRunner = null;
    this.aiSession = null; // { gameId, difficulty, wins, losses }
    this.countdownTimer = null;
    this.matchState = null;
    this.waitTimer = null; // 게스트가 방장의 결과를 기다리는 시간
    this.nextRoundTimer = null;
    this.stashedEvents = []; // 아직 시작하지 않은 라운드로 온 사건
    this._exitArmedAt = 0;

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
      if (this.aiSession) {
        this._exitAi();
        return;
      }
      if (this.matchState && !this.matchState.over) {
        // 경기 도중 나가면 기권이므로 한 번 더 눌러야 나간다.
        if (Date.now() - this._exitArmedAt > 4000) {
          this._exitArmedAt = Date.now();
          showToast(this.network.room?.maxPlayers === 2
            ? '지금 나가면 기권패예요. 나가려면 한 번 더 누르세요.'
            : '지금 나가면 경기가 끝나요. 나가려면 한 번 더 누르세요.');
          return;
        }
        this._exitArmedAt = 0;
        this.network.sendEvent('match_leave', {});
        this._exitMatch(false);
        return;
      }
      this._exitMatch(true);
    });

    this.backToRoomBtn?.addEventListener('click', () => {
      if (this.aiSession) this._exitAi();
      else this._exitMatch(true);
    });

    this.rematchBtn?.addEventListener('click', async () => {
      sound.play('click');
      if (this.aiSession) {
        this.resultModal?.classList.add('hidden');
        this._launchAiRound();
        return;
      }
      this.rematchBtn.disabled = true;
      const res = await this.network.voteRematch();
      if (!res?.ok) this.rematchBtn.disabled = false;
    });
  }

  _exitAi() {
    this.resultModal?.classList.add('hidden');
    this.cleanup();
    this.aiSession = null;
    if (this.onExitAi) this.onExitAi();
  }

  _exitMatch(tellOthers) {
    this.resultModal?.classList.add('hidden');
    this.cleanup();
    this.matchState = null;
    if (tellOthers && this.network.slot === 'host') {
      this.network.sendEvent('phase_change', { phase: 'lobby' });
    }
    this.onBackToRoom();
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
      aiSlots: slots.filter((k) => k !== 'host'),
      seed: `AI_${meta.id}_${Date.now()}`,
      onScoresUpdate: (scores) => this._renderFakeHudScores(fakeRoom, scores),
      // 내가 한 행동을 AI에게도 알려 준다. (해전·숫자야구처럼 상대의 대답이 필요한 게임)
      sendGameEvent: (payload) => this.aiRunner?.onPlayerEvent(payload),
      sendRealtime: () => {},
      onFinish: (res) => {
        if (this.activeGame === game) this._handleAiFinish(fakeRoom, meta, res);
      }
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

  async _handleAiFinish(fakeRoom, meta, { winnerSlots, reason }) {
    if (this.aiRunner) {
      this.aiRunner.stop();
      this.aiRunner = null;
    }
    const game = this.activeGame;
    const won = winnerSlots.includes('host');
    const draw = winnerSlots.length === 0;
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
    if (this.activeGame !== game || !this.aiSession) return; // 그 사이 나갔음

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
    this.cleanup();
    this._exitArmedAt = 0;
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
      suddenDeath: false,
      roundEnded: false,
      over: false
    };
    this.stashedEvents = this.stashedEvents.filter((e) => e.payload?._m === this.matchState.baseSeed);
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    for (const s of slots) this.matchState.matchWins[s] = 0;

    this.resultModal?.classList.add('hidden');
    if (medleyGames.some((id) => GAME_BY_ID.get(id) && GAME_BY_ID.get(id).category !== 'turn')) {
      this.network.startRtcSession(this.matchState.baseSeed, (fromSlot, msg) => this._onRealtime(fromSlot, msg));
    }
    this._launchRound(startAt);
  }

  _launchRound(startAt) {
    this._cleanupGame();
    const room = this.network.room;
    if (!room || !this.matchState) return;
    const ms = this.matchState;
    ms.roundEnded = false;
    const gameId = ms.format === 'medley'
      ? ms.medleyGames[ms.roundIdx % ms.medleyGames.length]
      : ms.medleyGames[0];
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
      aiSlots: [],
      seed: `${ms.baseSeed}_r${ms.roundIdx}`,
      onScoresUpdate: (scores) => this._renderHudScores(scores),
      sendGameEvent: (payload) => this._sendGameEvent(payload),
      sendRealtime: (payload) => this.network.sendRealtime({ ...payload, _r: ms.roundIdx }),
      onFinish: (res) => {
        if (this.activeGame === game) this._handleGameFinish(res);
      }
    });

    this.activeGame = game;
    this.network.setActiveMode(true);
    game.init();

    this._runCountdown(startAt, () => {
      if (this.activeGame === game && !game.finished) {
        if (this.network.slot === 'host') {
          this.network.sendEvent('phase_change', { phase: 'playing' });
        }
        sound.play('start');
        this.network.beginRound();
        game.start();
        // 카운트다운 동안 먼저 도착한 상대의 행동을 이제 적용한다.
        const mine = this.stashedEvents;
        this.stashedEvents = [];
        for (const evt of mine) this._onGameEvent(evt);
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

  /** 게임 사건에 '어느 경기 몇 번째 라운드인지'를 붙여 보낸다. */
  _sendGameEvent(payload) {
    const ms = this.matchState;
    if (!ms) return;
    this.network.sendGameEvent({ ...payload, _m: ms.baseSeed, _r: ms.roundIdx });
  }

  _onRealtime(fromSlot, msg) {
    const game = this.activeGame;
    if (!game || game.finished || !game.started || this.aiSession) return;
    if (msg?._r != null && msg._r !== this.matchState?.roundIdx) return;
    game.onRealtimeData(fromSlot, msg);
  }

  _onGameEvent(evt) {
    const p = evt.payload;
    const ms = this.matchState;
    if (!p) return;
    const sameRound = ms && p._m === ms.baseSeed && p._r === ms.roundIdx;
    if (!sameRound) {
      // 지난 라운드에서 늦게 온 것은 버리고, 앞으로 할 라운드의 것은 보관한다.
      if (ms && p._m === ms.baseSeed && p._r < ms.roundIdx) return;
      this._stash(evt);
      return;
    }
    if (p.actionType === '__end') {
      if (evt.fromSlot === 'host') this._endRound(p);
      return;
    }
    // 남의 이름으로 보낸 행동은 무시한다.
    if (p.slot && p.slot !== evt.fromSlot && evt.fromSlot !== 'host') return;
    const game = this.activeGame;
    if (!game || ms.roundEnded) return;
    if (!game.started) {
      this._stash(evt);
      return;
    }
    if (game.finished) return;
    if (p.actionType === '__claim') {
      // 게스트 쪽에서는 이미 끝났는데 방장 쪽에서는 아직인 경우: 게스트의 결과를 따른다.
      game.finished = true;
      this._handleGameFinish(p);
      return;
    }
    game.onRemoteEvent({ ...p, fromSlot: evt.fromSlot });
  }

  _stash(evt) {
    this.stashedEvents.push(evt);
    if (this.stashedEvents.length > 200) this.stashedEvents.shift();
  }

  /** 내 화면에서 게임이 끝남. 결과는 방장이 정해서 모두에게 알린다. (사람마다 승자가 다르게 보이는 일 방지) */
  _handleGameFinish({ winnerSlots = [], reason = '', scores = {} }) {
    const ms = this.matchState;
    if (!ms || ms.roundEnded) return;
    const result = { winnerSlots, reason, scores };
    if (this.network.slot === 'host') {
      result.nextStartAt = this.network.getServerNow() + 4200;
      this._sendGameEvent({ actionType: '__end', ...result });
      this._endRound(result);
      return;
    }
    if (this.bannerEl) this.bannerEl.textContent = '결과를 확인하고 있어요...';
    clearTimeout(this.waitTimer);
    this.waitTimer = setTimeout(() => {
      this._sendGameEvent({ actionType: '__claim', ...result });
      this.waitTimer = setTimeout(() => this._endRound({ ...result, nextStartAt: this.network.getServerNow() + 4200 }), 8000);
    }, 4000);
  }

  _endRound({ winnerSlots = [], reason = '', scores = null, nextStartAt = 0 }) {
    const ms = this.matchState;
    const room = this.network.room;
    if (!ms || !room || ms.roundEnded) return;
    ms.roundEnded = true;
    clearTimeout(this.waitTimer);
    this.waitTimer = null;
    if (this.activeGame) {
      this.activeGame.finished = true;
      if (scores && this.network.slot !== 'host') {
        Object.assign(this.activeGame.scores, scores);
        this.activeGame.updateHudScores();
      }
    }

    for (const s of winnerSlots) ms.matchWins[s] = (ms.matchWins[s] || 0) + 1;
    const topSlots = () => {
      const best = Math.max(0, ...Object.values(ms.matchWins));
      return Object.keys(ms.matchWins).filter((s) => ms.matchWins[s] === best);
    };

    let matchOver = false;
    let finalWinners = winnerSlots;

    if (ms.format === 'single') {
      matchOver = true;
    } else if (ms.format === 'bo3' || ms.format === 'bo5') {
      finalWinners = Object.keys(ms.matchWins).filter((s) => ms.matchWins[s] >= ms.targetWins);
      matchOver = finalWinners.length > 0;
    } else if (ms.format === 'medley') {
      if (ms.suddenDeath) {
        // 연장전은 공동 1등끼리의 승부
        finalWinners = winnerSlots.filter((s) => ms.suddenDeath.includes(s));
        matchOver = finalWinners.length === 1;
      } else if (ms.roundIdx + 1 >= ms.medleyGames.length) {
        const top = topSlots();
        if (top.length > 1) {
          ms.suddenDeath = top;
          showToast('종합 점수 동점! 연장전을 시작합니다!');
        } else {
          matchOver = true;
          finalWinners = top;
        }
      }
    }

    if (!matchOver) {
      ms.roundIdx++;
      this._renderHudScores(scores || {});
      const names = winnerSlots.map((s) => room.players?.[s]?.nickname || s).join(', ');
      showToast(`${names ? `${names} 라운드 승리!` : '무승부!'} 다음 라운드를 준비합니다.`);
      clearTimeout(this.nextRoundTimer);
      this.nextRoundTimer = setTimeout(() => {
        if (this.matchState === ms) this._launchRound(nextStartAt || this.network.getServerNow() + 3000);
      }, 1200);
      return;
    }

    ms.over = true;
    if (finalWinners.includes(this.network.slot)) sound.play('win');
    else sound.play('lose');

    if (this.network.slot === 'host') {
      this.network.sendEvent('round_result', {
        winnerSlot: finalWinners[0] || null,
        winnerSlots: finalWinners,
        reason,
        phase: 'result'
      });
    }
    this._showResultModal(finalWinners, reason);
  }

  _showResultModal(winners, reason) {
    const room = this.network.room;
    if (!room) return;
    const names = winners.map((s) => room.players?.[s]?.nickname || s);
    if (this.resultTitleEl) {
      this.resultTitleEl.textContent = names.length > 1 ? `${names.join(', ')} 공동 우승!`
        : names.length === 1 ? `${names[0]} 승리!` : '무승부!';
    }
    if (this.resultReasonEl) {
      this.resultReasonEl.textContent = reason || '경기가 종료되었습니다.';
    }
    this._renderResultScores(room, winners);
    if (this.rematchBtn) this.rematchBtn.disabled = false;
    this.resultModal?.classList.remove('hidden');
  }

  _renderResultScores(room, winners = this._lastWinners || []) {
    if (!this.resultScoresEl || !room) return;
    this._lastWinners = winners;
    this.resultScoresEl.innerHTML = '';
    const slots = SLOTS_BY_MAX[room.maxPlayers] || ['host', 'guest'];
    slots.forEach((s) => {
      const p = room.players?.[s];
      if (!p) return;
      const baseWins = room.seriesScores?.[s] || 0;
      const streakText = room.streak?.slot === s && room.streak?.count >= 2 ? ` · ${room.streak.count}연승` : '';
      const row = el('div', { className: 'result-row' }, [
        el('strong', { textContent: `${p.nickname}${winners.includes(s) ? ' 🏆' : ''}` }),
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
    if (evt.type === 'game_evt') {
      if (evt.fromSlot !== this.network.slot) this._onGameEvent(evt);
    } else if (evt.type === 'rt_delta') {
      if (evt.fromSlot !== this.network.slot) this._onRealtime(evt.fromSlot, evt.payload);
    } else if (evt.type === 'match_aborted') {
      this._handleAborted(evt.payload || {});
    } else if (evt.type === 'player_left' || evt.type === 'host_promoted') {
      if (this.matchState?.over && !this.resultModal?.classList.contains('hidden')) {
        if (evt.type === 'player_left' && this.resultReasonEl) {
          this.resultReasonEl.textContent = `${evt.payload?.nickname || '상대'}님이 방을 나갔습니다.`;
        }
        this._renderResultScores(this.network.room);
        if (this.rematchBtn) this.rematchBtn.disabled = true;
      }
    } else if (evt.type === 'rematch_vote') {
      if (this.network.room) this._renderResultScores(this.network.room);
    } else if (evt.type === 'rematch_approved') {
      this.resultModal?.classList.add('hidden');
      if (this.rematchBtn) this.rematchBtn.disabled = false;
      const room = this.network.room;
      if (room) {
        if (this.onEnterGame) this.onEnterGame();
        this.startMatch({
          startAt: evt.ts ? evt.ts + 3600 : this.network.getServerNow() + 2900,
          seed: `${room.code}_${evt.payload?.roundToken || Date.now()}`,
          settings: room.settings
        });
      }
    } else if (evt.type === 'round_result') {
      const winners = evt.payload?.winnerSlots || (evt.payload?.winnerSlot ? [evt.payload.winnerSlot] : []);
      const ms = this.matchState;
      if (!ms || !this.network.room) return;
      if (!ms.over) {
        ms.over = true;
        ms.roundEnded = true;
        clearTimeout(this.waitTimer);
        clearTimeout(this.nextRoundTimer);
        if (this.activeGame) this.activeGame.finished = true;
        if (winners.includes(this.network.slot)) sound.play('win');
        else sound.play('lose');
        this._showResultModal(winners, evt.payload?.reason);
      } else if (!this.resultModal?.classList.contains('hidden')) {
        this._renderResultScores(this.network.room, winners);
      }
    } else if (evt.type === 'phase_change' && evt.payload?.phase === 'lobby') {
      if (evt.fromSlot === this.network.slot) return; // 내가 보낸 것
      this._exitMatch(false);
    }
  }

  /** 상대가 경기 도중 나갔거나 기권함 */
  _handleAborted({ leftSlot, nickname, winnerSlot, gone }) {
    const ms = this.matchState;
    if (!ms || ms.over) return;
    if (!gone && leftSlot === this.network.slot) return; // 내가 기권함
    ms.over = true;
    ms.roundEnded = true;
    clearTimeout(this.waitTimer);
    clearTimeout(this.nextRoundTimer);
    this._cleanupGame();
    const name = nickname || '상대';
    sound.play(winnerSlot ? 'win' : 'lose');
    if (this.resultTitleEl) this.resultTitleEl.textContent = winnerSlot ? '승리!' : '경기 중단';
    if (this.resultReasonEl) {
      this.resultReasonEl.textContent = winnerSlot
        ? `${name}님이 나가서 이겼습니다.`
        : `${name}님이 나가서 경기를 끝냈습니다.`;
    }
    this._renderResultScores(this.network.room, winnerSlot ? [this.network.slot] : []);
    if (this.resultRematchEl) this.resultRematchEl.textContent = '대기실에서 새 경기를 시작할 수 있습니다.';
    if (this.rematchBtn) this.rematchBtn.disabled = true;
    this.resultModal?.classList.remove('hidden');
  }

  _cleanupGame() {
    if (this.aiRunner) {
      this.aiRunner.stop();
      this.aiRunner = null;
    }
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    clearTimeout(this.waitTimer);
    clearTimeout(this.nextRoundTimer);
    this.waitTimer = null;
    this.nextRoundTimer = null;
    this.countdownOverlay?.classList.add('hidden');
    if (this.activeGame) {
      this.activeGame.destroy();
      this.activeGame = null;
    }
  }

  cleanup() {
    this._cleanupGame();
    this.network.closeRtc();
    this.network.setActiveMode(false);
  }
}
