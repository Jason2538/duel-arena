/**
 * 에어하키 드래그 전용 & 초저마찰, 퐁 서브 대기 텀, LocalTransport 2/3/4인 및 누적 재대결 검증
 */

import assert from 'node:assert/strict';
import { AirHockeyGame, PongGame } from '../js/games/engines/two-player-arcade.js';
import { createGameInstance } from '../js/games/registry.js';
import { GAME_BY_ID } from '../js/games/catalog.js';
import { AiBotRunner } from '../js/games/ai-bot.js';
import { LocalTransport } from '../js/net/transport-local.js';

function createMinimalCtx(meta) {
  const listeners = [];
  const makeNode = (tag) => {
    const node = {
      tagName: String(tag || 'DIV').toUpperCase(),
      style: {},
      _innerHTML: '',
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = v; },
      appendChild() {},
      getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 380 }; },
      getContext() {
        return {
          fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
          fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {},
          setLineDash() {}, strokeRect() {}, fillText() {}
        };
      },
      addEventListener(evt, fn) { listeners.push({ evt, fn }); },
      removeEventListener() {}
    };
    return node;
  };
  globalThis.document = {
    hidden: false,
    createElement: (t) => makeNode(t),
    addEventListener() {},
    removeEventListener() {}
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };

  return {
    ctx: {
      meta,
      stage: makeNode('div'),
      bannerEl: makeNode('div'),
      network: null,
      room: { code: 'TEST1', maxPlayers: 2, players: { host: { nickname: 'H' }, guest: { nickname: 'G' } } },
      mySlot: 'host',
      players: ['host', 'guest'],
      seed: 'GAMEPLAY_TEST',
      onScoresUpdate: () => {},
      sendGameEvent: () => {},
      sendRealtime: () => {},
      onFinish: () => {}
    },
    listeners
  };
}

/** 같은 게임을 하는 여러 사람을 만들고, 한 명의 행동을 나머지에게 전달한다. */
function makeTable(id, count = 2) {
  const players = ['host', 'guest', 'guest2', 'guest3'].slice(0, count);
  const games = {};
  const results = {};
  const queue = [];
  for (const slot of players) {
    const { ctx } = createMinimalCtx(GAME_BY_ID.get(id));
    games[slot] = createGameInstance(id, {
      ...ctx,
      mySlot: slot,
      players,
      seed: 'TABLE',
      room: { code: 'T', maxPlayers: count, players: Object.fromEntries(players.map((s) => [s, { nickname: s }])) },
      sendGameEvent: (p) => queue.push([slot, JSON.parse(JSON.stringify(p))]),
      onFinish: (r) => { results[slot] = r; }
    });
  }
  for (const s of players) {
    games[s].init();
    games[s].started = true;
    games[s].render = () => {};
  }
  return {
    games, results, players, queue,
    async deliver() {
      while (queue.length) {
        const [from, p] = queue.shift();
        for (const s of players) if (s !== from) games[s].onRemoteEvent({ ...p, fromSlot: from });
      }
      await Promise.resolve();
      await Promise.resolve();
    },
    close() { for (const s of players) games[s].destroy(); }
  };
}

export async function runGameplayRuleTests() {
  let passed = 0;

  // 1. 에어하키: 클릭(pointerdown)만으로 순간이동하지 않고, 드래그(pointermove)로만 내 진영 내 이동 + 초저마찰 0.997
  {
    const { ctx, listeners } = createMinimalCtx({ id: 'air-hockey', name: '에어하키', category: 'arcade' });
    const game = new AirHockeyGame(ctx);
    game.init();
    game.started = true;
    assert.equal(game.friction, 0.997, '에어하키 초저마찰 계수는 0.997이어야 함');
    const initX = game.pads.host.x;
    const initY = game.pads.host.y;

    const pd = listeners.find((l) => l.evt === 'pointerdown');
    const pm = listeners.find((l) => l.evt === 'pointermove');
    const pu = listeners.find((l) => l.evt === 'pointerup');
    assert.ok(pd && pm && pu);

    // 멀리 떨어진 좌표(250, 50)에 단순 클릭 -> 순간이동 금지
    pd.fn({ clientX: 250, clientY: 50, pointerId: 1 });
    assert.equal(game.pads.host.x, initX, '단순 클릭으로 패들이 순간이동하면 안 됨');
    assert.equal(game.pads.host.y, initY, '단순 클릭으로 패들이 순간이동하면 안 됨');

    // 드래그 이동 (+40, +20)
    pm.fn({ clientX: 290, clientY: 70 });
    assert.equal(game.pads.host.x, initX + 40, '드래그 델타만큼 X 이동해야 함');
    assert.equal(game.pads.host.y, initY + 20, '드래그 델타만큼 Y 이동해야 함');

    // 진영 경계 초과 드래그 차단
    pm.fn({ clientX: 590, clientY: 70 });
    assert.ok(game.pads.host.x <= game.w / 2 - game.padR, '호스트 패들은 중앙선을 넘을 수 없음');
    pu.fn();
    game.destroy();
    passed++;
  }

  // 2. 퐁: 득점 후 다음 라운드 시작 전 서브 대기 텀 적용
  {
    const { ctx } = createMinimalCtx({ id: 'pong', name: '퐁', category: 'arcade' });
    const game = new PongGame(ctx);
    game.init();
    game._resetRound(1, 1600);
    assert.ok(game.servePauseUntil > performance.now() + 1000, '퐁 득점 후 약 1.6초 서브 대기 텀이 설정되어야 함');
    assert.equal(game.ball.vx, 0, '서브 대기 중 공 속도는 0이어야 함');
    game.destroy();
    passed++;
  }

  // 3. LocalTransport (GAS URL 미설정 시) 3인 방 + 재대결 누적 점수 테스트
  {
    const mem = new Map();
    globalThis.localStorage = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k)
    };
    const lt = new LocalTransport();
    const c = await lt.request('create_room', { maxPlayers: 3, clientId: 'h1', nickname: '호스트' });
    assert.equal(c.ok, true);
    assert.equal(c.room.maxPlayers, 3);
    const code = c.room.code;

    const j1 = await lt.request('join_room', { code, clientId: 'g1', nickname: '유저2' });
    const j2 = await lt.request('join_room', { code, clientId: 'g2', nickname: '유저3' });
    const j3 = await lt.request('join_room', { code, clientId: 'g3', nickname: '초과' });
    assert.equal(j1.slot, 'guest');
    assert.equal(j2.slot, 'guest2');
    assert.equal(j3.ok, false);
    assert.equal(j3.error, 'ROOM_FULL');

    // 승패 기록 후 3명 재대결 투표 -> 누적 점수 유지
    await lt.request('push_event', { code, slot: 'host', type: 'start_match', payload: {} });
    await lt.request('push_event', { code, slot: 'host', type: 'round_result', payload: { winnerSlot: 'guest2' } });
    await lt.request('push_event', { code, slot: 'guest', type: 'rematch_vote', payload: {} });
    await lt.request('push_event', { code, slot: 'guest2', type: 'rematch_vote', payload: {} });
    const fin = await lt.request('push_event', { code, slot: 'host', type: 'rematch_vote', payload: {} });
    assert.equal(fin.room.seriesScores.guest2, 1, '재대결 이후에도 누적 승수가 유지되어야 함');
    lt.close();
    passed++;
  }

  // 4. 동점이면 방장이 이기는 것이 아니라 무승부/공동 우승
  {
    const t = makeTable('math-3p', 3);
    const g = t.games.host;
    g.scores = { host: 2, guest: 5, guest2: 5 };
    g.finishByScore('시험');
    await t.deliver();
    assert.deepEqual(t.results.host.winnerSlots, ['guest', 'guest2'], '동점자는 공동 우승이어야 함');
    const g2 = t.games.guest;
    g2.scores = { host: 5, guest: 5, guest2: 5 };
    g2.finishByScore('시험');
    await t.deliver();
    assert.deepEqual(t.results.guest.winnerSlots, [], '모두 동점이면 무승부여야 함');
    t.close();
    passed++;
  }

  // 5. 먼저 맞히기: 두 사람이 거의 동시에 맞혀도 한 사람만 1점, 양쪽 점수판이 같다
  {
    const t = makeTable('math-2p');
    t.games.guest.claimPoint(0);
    t.games.host.claimPoint(0);
    await t.deliver();
    for (const s of t.players) {
      assert.equal(t.games[s].qIdx, 1, '문제는 한 번만 넘어가야 함');
      assert.deepEqual(t.games[s].scores, { host: 1, guest: 0 }, '방장이 정한 한 사람만 점수를 얻어야 함');
    }
    t.close();
    passed++;
  }

  // 6. 해전: 쏘면 양쪽이 같은 결과를 보고 차례가 넘어간다
  {
    const t = makeTable('battleship');
    const { host, guest } = t.games;
    const cell = guest.myShips.flat().indexOf(1);
    const r = Math.floor(cell / 6), c = cell % 6;
    host.waiting = true;
    host.sendGameEvent('fire', { r, c, slot: 'host' });
    await t.deliver();
    assert.equal(host.oppHits[r][c], 2, '쏜 쪽에 명중이 보여야 함');
    assert.equal(guest.myDamaged[r][c], 2, '맞은 쪽에도 명중이 기록되어야 함');
    assert.equal(host.turn, 'guest');
    assert.equal(guest.turn, 'guest');
    t.close();
    passed++;
  }

  // 7. AI 숫자야구: 내 추리에 답하고 게임이 이어진다
  {
    const t = makeTable('number-baseball');
    const g = t.games.host;
    const bot = new AiBotRunner({ game: g, meta: GAME_BY_ID.get('number-baseball'), players: t.players, difficulty: 'normal' });
    bot.lc.setTimeout = (fn) => fn();
    const secret = bot._baseball().secret;
    assert.equal(new Set(secret).size, 3, 'AI의 비밀 숫자는 서로 다른 세 숫자여야 함');
    let answer = null;
    g.onRemoteEvent = (evt) => { answer = evt; };
    bot.onPlayerEvent({ actionType: 'guess', guess: secret, slot: 'host' });
    assert.equal(answer?.strike, 3, 'AI 숫자를 맞히면 3스트라이크라고 답해야 함');
    bot.stop();
    t.close();
    passed++;
  }

  // 8. 경기 중 한 명이 나가면 남은 사람이 이기고 대기실로 돌아간다
  {
    const lt = new LocalTransport();
    const { room } = await lt.request('create_room', { maxPlayers: 2, clientId: 'a1', nickname: '가' });
    const code = room.code;
    await lt.request('join_room', { code, clientId: 'b1', nickname: '나' });
    await lt.request('push_event', { code, slot: 'host', type: 'start_match', payload: {} });
    const out = await lt.request('push_event', { code, slot: 'host', type: 'match_leave', payload: {} });
    assert.equal(out.room.seriesScores.guest, 1, '남은 사람에게 1승이 올라가야 함');
    assert.equal(out.room.phase, 'lobby', '경기가 끝나고 대기실로 돌아가야 함');
    lt.close();
    passed++;
  }

  console.log(`[PASS] Gameplay & LocalTransport rule tests (${passed} scenarios)`);
  return passed;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-gameplay-rules.mjs')) {
  await runGameplayRuleTests();
}
