/**
 * AI 학습 대전 봇 & 종목별 학습 가이드 검증 테스트
 */

import assert from 'node:assert/strict';
import { GAME_BY_ID } from '../js/games/catalog.js';
import { createGameInstance } from '../js/games/registry.js';
import { AiBotRunner, getLearningGuide } from '../js/games/ai-bot.js';
import { BLACK, WHITE } from '../js/games/omok-rules.js';

function makeMinimalEnv() {
  const makeNode = (tag) => ({
    tagName: String(tag || 'DIV').toUpperCase(),
    style: {},
    dataset: {},
    children: [],
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 560, height: 560 }; },
    getContext() {
      const grad = { addColorStop() {} };
      return {
        fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
        globalAlpha: 1, shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
        fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
        arc() {}, fill() {}, stroke() {}, fillText() {}, drawImage() {}, setLineDash() {},
        save() {}, restore() {}, createLinearGradient() { return grad; }, createRadialGradient() { return grad; }
      };
    },
    addEventListener() {},
    removeEventListener() {}
  });
  globalThis.document = { hidden: false, createElement: (t) => makeNode(t), addEventListener() {}, removeEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  return makeNode;
}

export function runAiBotTests() {
  const makeNode = makeMinimalEnv();
  let passed = 0;

  // 1. 학습 가이드 반환 확인 (오목, 에어하키, 3인/4인 대표 게임)
  {
    for (const id of ['omok', 'air-hockey', 'pong', 'sumo-3p', 'quad-air-hockey']) {
      const meta = GAME_BY_ID.get(id);
      const guide = getLearningGuide(meta);
      assert.ok(guide.goal && guide.controls && guide.tip, `${id} 학습 가이드가 완전해야 함`);
    }
    passed++;
  }

  // 2. 오목 AI 스마트 착수: 흑 4목 즉시 방어 & 백 5목 즉시 완성
  {
    const meta = GAME_BY_ID.get('omok');
    const game = createGameInstance('omok', {
      stage: makeNode('div'),
      bannerEl: makeNode('div'),
      network: null,
      room: { code: 'AI', maxPlayers: 2, settings: { gameId: 'omok' }, players: { host: { nickname: '나' }, guest: { nickname: 'AI' } } },
      mySlot: 'host',
      players: ['host', 'guest'],
      seed: 'AI_OMOK',
      onScoresUpdate: () => {},
      sendGameEvent: () => {},
      sendRealtime: () => {},
      onFinish: () => {}
    });
    game.init();
    game.started = true;
    // 흑이 (7,3..6) 4목 위협 -> AI(백)가 (7,7) 또는 (7,2)로 방어해야 함
    game.board[7][3] = BLACK; game.board[7][4] = BLACK; game.board[7][5] = BLACK; game.board[7][6] = BLACK;
    game.turnColor = WHITE;
    const bot = new AiBotRunner({ game, meta, players: ['host', 'guest'], difficulty: 'hard' });
    bot._stepTurnAndSpeed();
    assert.ok(game.board[7][2] === WHITE || game.board[7][7] === WHITE, 'AI가 흑 4목 위협을 방어해야 함');
    bot.stop();
    game.destroy();
    passed++;
  }

  // 3. 대표 2P/3P/4P 게임 AI 봇 실행 및 누수 0건 확인
  {
    for (const id of ['connect4', 'othello', 'air-hockey', 'pong', 'sumo-3p', 'quad-air-hockey', 'memory-4p']) {
      const meta = GAME_BY_ID.get(id);
      const players = meta.players === 2 ? ['host', 'guest'] : meta.players === 3 ? ['host', 'guest', 'guest2'] : ['host', 'guest', 'guest2', 'guest3'];
      const game = createGameInstance(id, {
        stage: makeNode('div'),
        bannerEl: makeNode('div'),
        network: null,
        room: { code: 'AI', maxPlayers: meta.players, settings: { gameId: id }, players: Object.fromEntries(players.map((s) => [s, { nickname: s }])) },
        mySlot: 'host',
        players,
        seed: `AI_${id}`,
        onScoresUpdate: () => {},
        sendGameEvent: () => {},
        sendRealtime: () => {},
        onFinish: () => {}
      });
      game.init();
      game.started = true;
      const bot = new AiBotRunner({ game, meta, players, difficulty: 'normal' });
      bot.start();
      bot._stepTurnAndSpeed();
      bot._stepRealtime();
      bot.stop();
      assert.equal(bot.lc.intervals.size, 0, `${id} AI 타이머 누수 0건`);
      assert.equal(bot.lc.timeouts.size, 0);
      game.destroy();
    }
    passed++;
  }

  console.log(`[PASS] AI bot & learning guide tests (${passed} scenarios)`);
  return passed;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-ai-bot.mjs')) {
  runAiBotTests();
}
