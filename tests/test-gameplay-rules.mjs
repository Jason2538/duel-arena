/**
 * 에어하키 드래그 전용 & 초저마찰, 퐁 서브 대기 텀, LocalTransport 2/3/4인 및 누적 재대결 검증
 */

import assert from 'node:assert/strict';
import { AirHockeyGame, PongGame } from '../js/games/engines/two-player-arcade.js';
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

export async function runGameplayRuleTests() {
  let passed = 0;

  // 1. 에어하키: 클릭(pointerdown)만으로 순간이동하지 않고, 드래그(pointermove)로만 내 진영 내 이동 + 초저마찰 0.997
  {
    const { ctx, listeners } = createMinimalCtx({ id: 'air-hockey', name: '에어하키', category: 'arcade' });
    const game = new AirHockeyGame(ctx);
    game.init();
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
    await lt.request('push_event', { code, slot: 'host', type: 'round_result', payload: { winnerSlot: 'guest2' } });
    await lt.request('push_event', { code, slot: 'guest', type: 'rematch_vote', payload: {} });
    await lt.request('push_event', { code, slot: 'guest2', type: 'rematch_vote', payload: {} });
    const fin = await lt.request('push_event', { code, slot: 'host', type: 'rematch_vote', payload: {} });
    assert.equal(fin.room.seriesScores.guest2, 1, '재대결 이후에도 누적 승수가 유지되어야 함');
    lt.close();
    passed++;
  }

  console.log(`[PASS] Gameplay & LocalTransport rule tests (${passed} scenarios)`);
  return passed;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-gameplay-rules.mjs')) {
  await runGameplayRuleTests();
}
