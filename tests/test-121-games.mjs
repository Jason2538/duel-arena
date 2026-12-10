/**
 * 3,000종 전 게임 카탈로그 & 수명주기 스트레스 테스트
 * - 2인 1,000종 + 3인 1,000종 + 4인 1,000종 = 총 3,000종, 중복 ID/이름 0건 검증
 * - 3,000종 전체 인스턴스 생성 성공 검증
 * - 대표 121종 + 2/3/4인 변형 샘플 120종 = 총 241종 init -> start -> render -> onRemoteEvent -> INPUT 포커스 중 keydown 가드 -> destroy 실행 (누수 0건)
 */

import assert from 'node:assert/strict';
import { GAME_CATALOG, CORE_GAME_IDS } from '../js/games/catalog.js';
import { createGameInstance } from '../js/games/registry.js';

function createMockEnvironment() {
  const activeIntervals = new Set();
  const activeTimeouts = new Set();
  const activeRafs = new Set();
  const windowListeners = [];
  const docListeners = [];

  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;

  let nextId = 1;
  globalThis.setInterval = (fn, ms) => {
    const id = origSetInterval(fn, Math.max(ms || 16, 1000));
    activeIntervals.add(id);
    return id;
  };
  globalThis.clearInterval = (id) => {
    activeIntervals.delete(id);
    return origClearInterval(id);
  };
  globalThis.setTimeout = (fn, ms) => {
    const id = origSetTimeout(fn, Math.max(ms || 16, 1000));
    activeTimeouts.add(id);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    activeTimeouts.delete(id);
    return origClearTimeout(id);
  };
  globalThis.requestAnimationFrame = () => {
    const id = nextId++;
    activeRafs.add(id);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    activeRafs.delete(id);
  };

  function makeMockCtx2d() {
    const grad = { addColorStop() {} };
    return {
      fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
      globalAlpha: 1, shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
      fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {},
      moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, fillText() {},
      drawImage() {}, setLineDash() {}, save() {}, restore() {},
      createLinearGradient() { return grad; },
      createRadialGradient() { return grad; }
    };
  }

  function makeNode(tag) {
    const listeners = [];
    const node = {
      tagName: String(tag || 'DIV').toUpperCase(),
      className: '',
      style: {},
      dataset: {},
      children: [],
      textContent: '',
      value: '',
      disabled: false,
      width: 500,
      height: 400,
      _innerHTML: '',
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = v; this.children = []; },
      appendChild(c) { this.children.push(c); return c; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; },
      getContext() { return makeMockCtx2d(); },
      setPointerCapture() {},
      addEventListener(evt, fn) { listeners.push({ evt, fn }); },
      removeEventListener(evt, fn) {
        const idx = listeners.findIndex((l) => l.evt === evt && l.fn === fn);
        if (idx >= 0) listeners.splice(idx, 1);
      },
      _listeners: listeners
    };
    return node;
  }

  globalThis.window = {
    addEventListener(evt, fn) { windowListeners.push({ evt, fn }); },
    removeEventListener(evt, fn) {
      const idx = windowListeners.findIndex((l) => l.evt === evt && l.fn === fn);
      if (idx >= 0) windowListeners.splice(idx, 1);
    },
    dispatchKeydownOnInput() {
      const inputTarget = { tagName: 'INPUT', isContentEditable: false };
      for (const l of [...windowListeners]) {
        if (l.evt === 'keydown') {
          l.fn({ key: ' ', code: 'Space', target: inputTarget, preventDefault() { throw new Error('INPUT 포커스 중 preventDefault 호출 금지'); } });
        }
      }
    }
  };

  globalThis.document = {
    hidden: false,
    createElement: (tag) => makeNode(tag),
    addEventListener(evt, fn) { docListeners.push({ evt, fn }); },
    removeEventListener(evt, fn) {
      const idx = docListeners.findIndex((l) => l.evt === evt && l.fn === fn);
      if (idx >= 0) docListeners.splice(idx, 1);
    }
  };

  return {
    makeNode,
    getLeaks: () => ({
      intervals: activeIntervals.size,
      timeouts: activeTimeouts.size,
      rafs: activeRafs.size,
      winListeners: windowListeners.length,
      docListeners: docListeners.length
    }),
    restore() {
      globalThis.setInterval = origSetInterval;
      globalThis.clearInterval = origClearInterval;
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  };
}

export function run121GamesStressTests() {
  // 1. 카탈로그 3,000종 수량 및 중복 검사
  assert.equal(GAME_CATALOG.length, 3000, '전체 게임은 정확히 3,000종이어야 함');
  const p2 = GAME_CATALOG.filter((g) => g.players === 2);
  const p3 = GAME_CATALOG.filter((g) => g.players === 3);
  const p4 = GAME_CATALOG.filter((g) => g.players === 4);
  assert.equal(p2.length, 1000, '2인 게임은 1,000종이어야 함');
  assert.equal(p3.length, 1000, '3인 게임은 1,000종이어야 함');
  assert.equal(p4.length, 1000, '4인 게임은 1,000종이어야 함');
  assert.equal(CORE_GAME_IDS.size, 121, '대표 코어 게임은 121종이어야 함');
  assert.equal(new Set(GAME_CATALOG.map((g) => g.id)).size, 3000, '중복 ID는 0건이어야 함');
  assert.equal(new Set(GAME_CATALOG.map((g) => `${g.players}:${g.name}`)).size, 3000, '인원수별 중복 게임 이름은 0건이어야 함');

  const env = createMockEnvironment();
  let testedLifecycle = 0;

  try {
    // 2. 3,000종 전수 인스턴스화 가능 확인 + 대표 121종 + 샘플 변형 120종 수명주기 스트레스
    const sampleVariants = [
      ...p2.filter((g) => !g.isCore).slice(0, 40),
      ...p3.filter((g) => !g.isCore).slice(0, 40),
      ...p4.filter((g) => !g.isCore).slice(0, 40)
    ];
    const stressSet = new Set([
      ...GAME_CATALOG.filter((g) => g.isCore).map((g) => g.id),
      ...sampleVariants.map((g) => g.id)
    ]);

    for (const meta of GAME_CATALOG) {
      const players = meta.players === 2
        ? ['host', 'guest']
        : meta.players === 3
          ? ['host', 'guest', 'guest2']
          : ['host', 'guest', 'guest2', 'guest3'];

      const stage = env.makeNode('div');
      const bannerEl = env.makeNode('div');
      const room = {
        code: 'TEST5',
        maxPlayers: meta.players,
        settings: { gameId: meta.id, omokTimeoutMode: 'random' },
        players: Object.fromEntries(players.map((s, i) => [s, { slot: s, nickname: `P${i + 1}`, ready: true }]))
      };

      const game = createGameInstance(meta.id, {
        stage,
        bannerEl,
        network: null,
        room,
        mySlot: 'host',
        players,
        seed: `STRESS_${meta.id}`,
        onScoresUpdate: () => {},
        sendGameEvent: () => {},
        sendRealtime: () => {},
        onFinish: () => {}
      });

      if (stressSet.has(meta.id)) {
        game.init();
        game.start();
        game.render();
        game.onRemoteEvent({ actionType: '__stress_noop__' });
        game.onRealtimeData('guest', { kind: '__stress_noop__' });
        globalThis.window.dispatchKeydownOnInput();
        testedLifecycle++;
      }

      game.destroy();

      if (stressSet.has(meta.id)) {
        const leaks = env.getLeaks();
        assert.equal(leaks.intervals, 0, `${meta.id} interval 누수: ${leaks.intervals}`);
        assert.equal(leaks.timeouts, 0, `${meta.id} timeout 누수: ${leaks.timeouts}`);
        assert.equal(leaks.rafs, 0, `${meta.id} raf 누수: ${leaks.rafs}`);
        assert.equal(leaks.winListeners, 0, `${meta.id} window 리스너 누수: ${leaks.winListeners}`);
        assert.equal(leaks.docListeners, 0, `${meta.id} document 리스너 누수: ${leaks.docListeners}`);
        assert.equal(game.lc.listeners.length, 0, `${meta.id} DOM 리스너 누수: ${game.lc.listeners.length}`);
      }
    }
  } finally {
    env.restore();
  }

  console.log(`[PASS] 3,000-game catalog & lifecycle tests (3,000/3,000 instantiated, ${testedLifecycle} full stress checks, 0 leaks)`);
  return testedLifecycle;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-121-games.mjs')) {
  run121GamesStressTests();
}
