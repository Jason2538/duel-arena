/**
 * DUEL ARENA AI 학습 대전 엔진 & 종목별 학습 가이드
 * - 2·3·4인 모든 3,000종 게임에서 AI(입문/보통/고수)와 연습하며 규칙과 전략을 학습할 수 있습니다.
 */

import { TrackedLifecycle } from '../utils/lifecycle.js';
import { EMPTY, BLACK, WHITE, checkWin as checkOmokWin, isForbiddenMove } from './omok-rules.js';

const GUIDES_BY_ENGINE = {
  'omok': {
    goal: '가로·세로·대각선으로 돌 5개를 먼저 연결하면 승리합니다.',
    controls: '바둑판 교차점을 클릭해 흑돌을 놓으세요 (제한시간 30초).',
    tip: '흑은 양쪽이 열린 3-3(쌍삼)이 금수(빨간 ✕)지만 막힌 3-3과 5목 완성 수는 허용됩니다. 백(AI)은 3-3이 자유 허용됩니다!'
  },
  'air-hockey': {
    goal: '초저마찰 테이블에서 퍽을 상대 골대에 5번 먼저 넣으세요.',
    controls: '내 진영 안에서 화면을 누른 채 드래그해 패들을 조작하세요 (단순 클릭 순간이동 불가).',
    tip: '벽면 각도를 이용한 뱅크샷과 퍽이 다가올 때 빠르게 앞으로 치고 나가는 카운터가 핵심입니다.'
  },
  'pong': {
    goal: '네온 패들로 공을 받아쳐 5점을 먼저 얻으면 승리합니다.',
    controls: '마우스/터치 위아래 이동 또는 방향키(↑/↓)·W/S 키를 사용하세요.',
    tip: '득점 후 1.6초 서브 대기 시간 동안 공의 출발 방향을 미리 대비하고 패들 끝부분으로 각도를 크게 꺾어보세요.'
  },
  'quad-air-hockey': {
    goal: '4방향 골대를 지키며 상대 골문에 퍽을 넣어 살아남으세요.',
    controls: '내 진영에서 드래그 전용으로 패들을 움직이세요.',
    tip: '중앙선을 비우지 말고, 퍽이 내 쪽으로 올 때 옆 골대 빈틈으로 튕겨 보내는 것이 유리합니다.'
  },
  'connect4': {
    goal: '아래에서부터 디스크를 떨어뜨려 4목을 먼저 완성하세요.',
    controls: '원하는 열(세로 줄)을 클릭하세요.',
    tip: '중앙 열(4번째 줄)을 선점하면 가로와 양 대각선 4목을 만들 확률이 크게 높아집니다.'
  },
  'othello': {
    goal: '상대 돌을 양쪽에서 감싸 뒤집어 최종 돌 개수를 더 많이 확보하세요.',
    controls: '반투명 원으로 표시된 착수 가능 칸을 클릭하세요.',
    tip: '초반에 많이 뒤집기보다 네 모서리(코너)를 차지하는 것이 가장 강력한 필승 전략입니다.'
  },
  'mini-quoridor': {
    goal: '상대보다 먼저 반대편 끝줄(맨 위)에 도달하세요.',
    controls: '말 이동 또는 가로/세로 벽 설치 버튼을 선택한 뒤 보드를 클릭하세요.',
    tip: '상대 진로를 완전히 막는 벽은 세울 수 없으므로, 우회 경로를 길게 만드는 위치에 벽을 두세요.'
  },
  'number-baseball': {
    goal: '상대의 서로 다른 3자리 비밀 숫자를 스트라이크·볼 힌트로 먼저 추리하세요.',
    controls: '내 비밀 숫자를 정한 뒤 3자리 추리 숫자를 입력하세요.',
    tip: '초반에는 겹치지 않는 숫자 3개씩 두 번 시도해 후보 숫자를 빠르게 좁히세요.'
  }
};

export function getLearningGuide(meta) {
  const engineId = meta?.engineId || meta?.id;
  if (GUIDES_BY_ENGINE[engineId]) {
    return GUIDES_BY_ENGINE[engineId];
  }
  if (meta?.category === 'turn') {
    return {
      goal: meta.desc || '턴을 주고받으며 상대보다 높은 점수나 승리 조건을 달성하세요.',
      controls: '내 차례에 보드나 선택지 버튼을 클릭해 수를 둡니다.',
      tip: '상대의 다음 수를 예측하고 보너스 턴이나 고득점 조합을 우선 노려보세요.'
    };
  }
  if (meta?.category === 'arcade') {
    return {
      goal: meta.desc || '실시간 아레나에서 상대를 제압하고 끝까지 생존하거나 목표 점수를 채우세요.',
      controls: '방향키 / WASD 또는 마우스·터치 드래그와 스페이스바를 활용하세요.',
      tip: '중앙 구역을 확보하고 상대의 움직임 반동(관성)을 역이용하면 유리합니다.'
    };
  }
  return {
    goal: meta.desc || '누구보다 빠른 반응속도와 정확한 타이밍으로 최고 기록을 세우세요.',
    controls: '화면 버튼 클릭 또는 스페이스바·키보드로 즉시 입력합니다.',
    tip: '오답이나 성급한 입력 페널티를 피하면서 리듬감 있게 집중하는 것이 포인트입니다.'
  };
}

const WORD_DICT = [
  '과일', '일기', '기차', '차표', '표범', '범인', '인사', '사과', '나비', '비행기',
  '기억', '억지', '지구', '구름', '름달', '달빛', '빛깔', '야구', '구두', '두부',
  '부모', '모자', '자전거', '거울', '울음', '음식', '식당', '당근', '근육', '육지',
  '주말', '말투', '투수', '수박', '박수', '수영', '영웅', '웅덩이', '이불', '불꽃',
  '꽃잎', '잎새', '새벽', '벽지', '지우개', '개구리', '리본', '본능', '능력', '역사',
  '사자', '자동차', '차고', '고양이', '이름', '마음', '컴퓨터', '터널', '널뛰기',
  '나무', '무지개', '나라', '라면', '면도', '도시', '시계', '계단', '단풍', '풍선', '선물', '물고기', '기린', '린스',
  '아기', '이사', '가방', '방학', '학교', '교실', '실내', '내일', '일요일', '리더', '더위', '위로', '로봇', '봇짐',
  '짐승', '승리', '이야기', '자연', '연필', '필통', '통신', '신발', '발목', '목소리', '리듬', '주인', '인형', '형제',
  '제자', '전화', '화분', '분수', '수건', '건물', '물감', '감자', '자석', '석탄', '탄산', '산책', '책상', '상자',
  '우산', '산소', '소금', '금요일', '장미', '미소', '소나기', '기름', '다리', '리모컨', '게임', '임금', '금고',
  '고래', '래퍼', '퍼즐', '지도', '도둑', '둑길', '길거리', '리어카', '카드', '드라마', '마늘', '늘보', '보석',
  '석류', '류머티즘', '장난감', '감기', '기타', '타조', '조개', '개미', '미로', '로마', '마을', '을지로', '하마',
  '마차', '표정', '정원', '원숭이', '부엌', '어부', '화가', '가위', '위성', '성공', '공기', '문제', '제비', '비누',
  '누나', '치마', '토끼', '끼니', '니트', '트럭', '럭비', '호수', '수저', '저녁'
];

export class AiBotRunner {
  constructor({ game, meta, players, difficulty = 'normal' }) {
    this.game = game;
    this.meta = meta;
    this.engineId = meta?.engineId || meta?.id;
    this.players = players || ['host', 'guest'];
    this.aiSlots = this.players.filter((s) => s !== 'host');
    this.difficulty = difficulty;
    this.lc = new TrackedLifecycle();
    this._busy = false;
    this.mem = {}; // 게임마다 AI가 기억해 두는 것
  }

  /** 사람이 한 행동을 전달받는다. (상대의 대답이 있어야 진행되는 게임: 숫자야구·해전) */
  onPlayerEvent(evt) {
    const g = this.game;
    if (!g || g.finished) return;
    const reply = (payload) => this.lc.setTimeout(() => this._send('guest', payload), 350);
    if (this.engineId === 'number-baseball') {
      const bb = this._baseball();
      if (evt.actionType === 'guess') {
        reply({ actionType: 'result', guess: evt.guess, ...g._judge(bb.secret, evt.guess), targetSlot: 'host' });
      } else if (evt.actionType === 'result' && evt.targetSlot === 'guest') {
        // 힌트와 맞지 않는 숫자를 후보에서 지운다.
        bb.pool = bb.pool.filter((n) => {
          const r = g._judge(n, evt.guess);
          return r.strike === evt.strike && r.ball === evt.ball;
        });
      }
    } else if (this.engineId === 'battleship' && evt.actionType === 'fire') {
      const hit = this._fleet()[evt.r]?.[evt.c] === 1;
      reply({ actionType: 'fire_res', r: evt.r, c: evt.c, hit, attacker: 'host' });
    }
  }

  _baseball() {
    if (!this.mem.bb) {
      const pool = [];
      for (let n = 12; n < 1000; n++) {
        const s = String(n).padStart(3, '0');
        if (new Set(s).size === 3) pool.push(s);
      }
      this.mem.bb = { secret: pool[Math.floor(Math.random() * pool.length)], all: pool, pool };
    }
    return this.mem.bb;
  }

  /** AI의 함대: 3칸 1척, 2칸 2척을 겹치지 않게 무작위로 놓는다. */
  _fleet() {
    if (this.mem.fleet) return this.mem.fleet;
    const grid = Array.from({ length: 6 }, () => new Array(6).fill(0));
    for (const len of [3, 2, 2]) {
      for (;;) {
        const across = Math.random() < 0.5;
        const r = Math.floor(Math.random() * (across ? 6 : 7 - len));
        const c = Math.floor(Math.random() * (across ? 7 - len : 6));
        const cells = Array.from({ length: len }, (_, i) => (across ? [r, c + i] : [r + i, c]));
        if (cells.some(([y, x]) => grid[y][x])) continue;
        for (const [y, x] of cells) grid[y][x] = 1;
        break;
      }
    }
    this.mem.fleet = grid;
    return grid;
  }

  /** 난이도에 따라 값을 고른다 */
  _by(easy, normal, hard) {
    return this.difficulty === 'easy' ? easy : this.difficulty === 'hard' ? hard : normal;
  }

  _speedFactor() {
    if (this.difficulty === 'easy') return 1.45;
    if (this.difficulty === 'hard') return 0.65;
    return 1.0;
  }

  start() {
    const sf = this._speedFactor();
    // Turn / Puzzle / Mind loop
    this.lc.setInterval(() => {
      if (!this.game || this.game.finished || !this.game.started || this._busy) return;
      this._busy = true;
      try {
        this._stepTurnAndSpeed();
      } catch (_) {
      } finally {
        this._busy = false;
      }
    }, Math.round(520 * sf));

    // Realtime physics / movement loop
    this.lc.setInterval(() => {
      if (!this.game || this.game.finished || !this.game.started) return;
      try {
        this._stepRealtime();
      } catch (_) {}
    }, 65);
  }

  stop() {
    this.lc.dispose();
  }

  _send(slot, payload) {
    if (!this.game || this.game.finished) return;
    this.game.onRemoteEvent({ ...payload, fromSlot: slot });
  }

  _sendRt(slot, msg) {
    if (!this.game || this.game.finished) return;
    this.game.onRealtimeData(slot, { ...msg, fromSlot: slot });
  }

  _stepRealtime() {
    const g = this.game;
    const id = this.engineId;
    const reactGain = this.difficulty === 'hard' ? 0.24 : this.difficulty === 'easy' ? 0.08 : 0.14;

    if (id === 'pong' && g.paddles && g.ball) {
      const targetY = g.ball.y;
      const nextY = g.paddles.guest + (targetY - g.paddles.guest) * reactGain;
      this._sendRt('guest', { kind: 'pad', y: Math.max(g.padH / 2, Math.min(g.h - g.padH / 2, nextY)) });
      return;
    }

    if (id === 'air-hockey' && g.pads && g.puck) {
      const pad = g.pads.guest;
      const targetX = g.puck.x > g.w * 0.45 ? Math.max(g.w / 2 + g.padR + 6, Math.min(g.w - g.padR - 8, g.puck.x)) : g.w - 85;
      const targetY = Math.max(g.padR + 6, Math.min(g.h - g.padR - 6, g.puck.y));
      const nx = pad.x + (targetX - pad.x) * reactGain;
      const ny = pad.y + (targetY - pad.y) * reactGain;
      this._sendRt('guest', { kind: 'pad', x: nx, y: ny, vx: (nx - pad.x) * 0.4, vy: (ny - pad.y) * 0.4 });
      return;
    }

    if (id === 'quad-air-hockey' && g.pads && g.puck) {
      for (const s of this.aiSlots) {
        const p = g.pads[s];
        if (!p) continue;
        let tx = p.x, ty = p.y;
        if (s === 'guest') { tx = Math.max(120, Math.min(340, g.puck.x)); ty = 48; }
        else if (s === 'guest2') { tx = 48; ty = Math.max(120, Math.min(340, g.puck.y)); }
        else if (s === 'guest3') { tx = 412; ty = Math.max(120, Math.min(340, g.puck.y)); }
        this._sendRt(s, { kind: 'pad', x: p.x + (tx - p.x) * reactGain, y: p.y + (ty - p.y) * reactGain });
      }
      return;
    }

    if ((id === 'sumo-2p' || id === 'sumo-3p' || id === 'sumo-4p') && g.state) {
      for (const s of this.aiSlots) {
        const p = g.state[s];
        const target = g.state.host.alive === false
          ? this.aiSlots.filter((o) => o !== s).map((o) => g.state[o]).find((o) => o?.alive !== false) : g.state.host;
        if (!p || (p.alive === false) || !target) continue;
        const cx = (g.w || 460) / 2, cy = (g.h || 460) / 2;
        const distCenter = Math.hypot(p.x - cx, p.y - cy);
        const goal = distCenter > (g.ringR || 190) * 0.8 ? { x: cx, y: cy } : target;
        const ang = Math.atan2(goal.y - p.y, goal.x - p.x);
        const power = this._by(0.55, 0.8, 1);
        this._sendRt(s, { kind: 'in', dx: Math.cos(ang) * power, dy: Math.sin(ang) * power });
      }
      return;
    }

    if ((id === 'meteor-2p' || id === 'meteor-3p' || id === 'meteor-4p') && g.pos && g.meteors) {
      for (const s of this.aiSlots) {
        if (!g.alive?.[s]) continue;
        const p = g.pos[s];
        let move = 0;
        for (const m of g.meteors) {
          if (m.y > p.y - 130 && m.y < p.y + 10 && Math.abs(m.x - p.x) < 36) {
            move = m.x >= p.x ? -1 : 1;
            break;
          }
        }
        if (move === 0) move = Math.sin(Date.now() / 500 + s.length) * 0.4;
        const nx = Math.max(20, Math.min((g.w || 500) - 20, p.x + move * 7));
        this._sendRt(s, { kind: 'pos', x: nx });
      }
      return;
    }

    if ((id === 'coin-grab-3p' || id === 'coin-grab-4p') && g.pos && g.coins) {
      for (const s of this.aiSlots) {
        const p = g.pos[s];
        const c = g.coins[0];
        if (!p || !c) continue;
        const ang = Math.atan2(c.y - p.y, c.x - p.x);
        const step = this.difficulty === 'hard' ? 7 : 4.5;
        this._sendRt(s, { kind: 'pos', x: p.x + Math.cos(ang) * step, y: p.y + Math.sin(ang) * step });
      }
      return;
    }

    if ((id === 'koth-3p' || id === 'koth-4p') && g.pos && g.zone) {
      for (const s of this.aiSlots) {
        const p = g.pos[s];
        if (!p) continue;
        const ang = Math.atan2(g.zone.y - p.y, g.zone.x - p.x);
        const step = this.difficulty === 'hard' ? 6 : 4;
        this._sendRt(s, { kind: 'pos', x: p.x + Math.cos(ang) * step, y: p.y + Math.sin(ang) * step });
      }
      return;
    }

    if ((id === 'bomb-tag-3p' || id === 'bomb-tag-4p') && g.pos) {
      for (const s of this.aiSlots) {
        const p = g.pos[s];
        if (!p) continue;
        if (!g.alive[s]) continue;
        const near = this.players
          .filter((o) => o !== s && g.alive[o])
          .sort((a, b) => Math.hypot(g.pos[a].x - p.x, g.pos[a].y - p.y) - Math.hypot(g.pos[b].x - p.x, g.pos[b].y - p.y))[0];
        const target = g.bomber === s ? g.pos[near] : g.pos[g.bomber];
        if (!target) continue;
        const dir = g.bomber === s ? 1 : -1;
        const step = this._by(6, 9, 12);
        const ang = Math.atan2(target.y - p.y, target.x - p.x);
        const nx = Math.max(20, Math.min(g.w - 20, p.x + dir * Math.cos(ang) * step));
        const ny = Math.max(20, Math.min(g.h - 20, p.y + dir * Math.sin(ang) * step));
        this._sendRt(s, { kind: 'pos', x: nx, y: ny });
      }
      return;
    }

    if ((id === 'laser-3p' || id === 'laser-4p') && g.pos) {
      for (const s of this.aiSlots) {
        if (!g.alive?.[s]) continue;
        const p = g.pos[s];
        const mine = Math.atan2(p.y - 230, p.x - 230);
        let off = (g.angle + Math.PI / 2 - mine) % Math.PI; // 가장 가까운 '빔 사이'까지의 각도
        if (off > Math.PI / 2) off -= Math.PI;
        if (off < -Math.PI / 2) off += Math.PI;
        const tx = 230 + Math.cos(mine + off) * 75;
        const ty = 230 + Math.sin(mine + off) * 75;
        const dist = Math.hypot(tx - p.x, ty - p.y);
        const step = Math.min(dist, this._by(9, 12, 15));
        const ang = Math.atan2(ty - p.y, tx - p.x);
        this._sendRt(s, { kind: 'pos', x: p.x + Math.cos(ang) * step, y: p.y + Math.sin(ang) * step });
      }
      return;
    }

    if (id === 'star-catch-3p' && g.px && g.items) {
      for (const s of this.aiSlots) {
        const good = g.items.find((it) => !it.bad);
        const cur = g.px[s] || 240;
        const tx = good ? good.x : cur;
        this._sendRt(s, { kind: 'px', x: cur + Math.sign(tx - cur) * 6 });
      }
      return;
    }

    if (id === 'neon-maze' && g.maze) {
      const now = performance.now();
      if (now - (this.mem.mazeAt || 0) < this._by(420, 290, 200)) return;
      this.mem.mazeAt = now;
      const next = this._mazeStep(g);
      if (next) this._send('guest', { actionType: 'pos', slot: 'guest', r: next[0], c: next[1] });
      return;
    }

    if (id === 'tank-duel' && g.tanks) {
      const me = g.tanks.guest;
      const opp = g.tanks.host;
      if (!me || !opp) return;
      const ang = Math.atan2(opp.y - me.y, opp.x - me.x);
      const ny = Math.max(30, Math.min(g.h - 30, me.y + Math.sin(Date.now() / 600) * 3));
      this._sendRt('guest', { kind: 'tank', x: me.x, y: ny, angle: ang });
    }
  }

  /** 미로에서 출구로 가는 가장 짧은 길의 다음 칸 */
  _mazeStep(g) {
    const from = g.pos.guest;
    const key = (r, c) => r * g.cols + c;
    const prev = new Map([[key(g.goal.r, g.goal.c), null]]);
    const q = [[g.goal.r, g.goal.c]];
    while (q.length) {
      const [r, c] = q.shift();
      if (r === from.r && c === from.c) return prev.get(key(r, c));
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr, nc = c + dc;
        if (g.maze[nr]?.[nc] === 0 && !prev.has(key(nr, nc))) {
          prev.set(key(nr, nc), [r, c]);
          q.push([nr, nc]);
        }
      }
    }
    return null;
  }

  /** 쿼리도: 그 칸에서 목표 줄까지 몇 칸 남았는지 */
  _quoridorDist(g, r, c) {
    const seen = new Set([`${r},${c}`]);
    let layer = [[r, c]];
    for (let d = 0; layer.length; d++) {
      const next = [];
      for (const [y, x] of layer) {
        if (y === 4) return d;
        for (const [dy, dx] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const k = `${y + dy},${x + dx}`;
          if (seen.has(k) || g._isBlocked(y, x, y + dy, x + dx)) continue;
          seen.add(k);
          next.push([y + dy, x + dx]);
        }
      }
      layer = next;
    }
    return 99;
  }

  _stepTurnAndSpeed() {
    const g = this.game;
    const id = this.engineId;

    // 1. 오목 AI (백돌)
    if (id === 'omok' && g.turnColor === WHITE) {
      const mv = this._pickOmokMove(g.board);
      if (mv) this._send('guest', { actionType: 'move', r: mv[0], c: mv[1], color: WHITE });
      return;
    }

    // 2. 커넥트4
    if (id === 'connect4' && g.turn === 'guest') {
      const cols = [];
      for (let c = 0; c < g.cols; c++) if (g.board[0][c] === 0) cols.push(c);
      if (cols.length) {
        const col = cols.includes(3) && Math.random() < 0.4 ? 3 : cols[Math.floor(Math.random() * cols.length)];
        this._send('guest', { actionType: 'drop', col, slot: 'guest' });
      }
      return;
    }

    // 3. 오델로
    if (id === 'othello' && g.turn === 'guest') {
      let best = null, bestScore = -1;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const flips = g._flipsFor(r, c, 2);
        if (flips.length > 0) {
          const cornerBonus = ((r === 0 || r === 7) && (c === 0 || c === 7)) ? 30 : 0;
          const sc = flips.length + cornerBonus;
          if (sc > bestScore) { bestScore = sc; best = [r, c]; }
        }
      }
      if (best) this._send('guest', { actionType: 'move', r: best[0], c: best[1], slot: 'guest' });
      return;
    }

    // 4. 육목
    if (id === 'connect6' && g.turn === 'guest') {
      const mv = this._pickAdjacentEmpty(g.board, 15, 7, 7);
      if (mv) this._send('guest', { actionType: 'place', r: mv[0], c: mv[1], slot: 'guest' });
      return;
    }

    // 5. 울티메이트 틱택토
    if (id === 'ultimate-ttt' && g.turn === 'guest') {
      const subs = g.activeSub !== -1 ? [g.activeSub] : [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((s) => g.macro[s] === 0);
      for (const s of subs) {
        const idx = g.mini[s].findIndex((v) => v === 0);
        if (idx >= 0) { this._send('guest', { actionType: 'move', sub: s, idx, slot: 'guest' }); break; }
      }
      return;
    }

    // 6. 미니 쿼리도
    if (id === 'mini-quoridor' && g.turn === 'guest') {
      const best = g._pawnTargets('guest')
        .map((t) => ({ ...t, d: this._quoridorDist(g, t.r, t.c) }))
        .sort((a, b) => a.d - b.d)[0];
      if (best) this._send('guest', { actionType: 'move', slot: 'guest', r: best.r, c: best.c });
      return;
    }

    // 7. 헥스
    if (id === 'hex-7x7' && g.turn === 'guest') {
      const mv = this._pickAdjacentEmpty(g.board, 7, 3, 3);
      if (mv) this._send('guest', { actionType: 'place', r: mv[0], c: mv[1], slot: 'guest' });
      return;
    }

    // 8. 체커
    if (id === 'checkers' && g.turn === 'guest') {
      const jumps = [], steps = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const p = g.board[r][c];
        if (p !== 2 && p !== 4) continue;
        for (const dr of p === 4 ? [-1, 1] : [1]) for (const dc of [-1, 1]) {
          const near = g.board[r + dr]?.[c + dc];
          if (near === 0) steps.push([r, c, r + dr, c + dc]);
          else if ((near === 1 || near === 3) && g.board[r + dr * 2]?.[c + dc * 2] === 0) jumps.push([r, c, r + dr * 2, c + dc * 2]);
        }
      }
      const list = jumps.length ? jumps : steps;
      const mv = list[Math.floor(Math.random() * list.length)];
      if (mv) this._send('guest', { actionType: 'move', sr: mv[0], sc: mv[1], r: mv[2], c: mv[3], slot: 'guest' });
      return;
    }

    // 9. 땅따먹기
    if (id === 'dots-boxes' && g.turn === 'guest') {
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
        if (g.h[r][c] === 0) { this._send('guest', { actionType: 'line', kind: 'h', r, c, slot: 'guest' }); return; }
      }
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
        if (g.v[r][c] === 0) { this._send('guest', { actionType: 'line', kind: 'v', r, c, slot: 'guest' }); return; }
      }
      return;
    }

    // 10. 체인 리액션
    if (id === 'chain-reaction' && g.turn === 'guest') {
      for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
        if (g.owner[r][c] === 0 || g.owner[r][c] === 2) {
          this._send('guest', { actionType: 'orb', r, c, slot: 'guest' });
          return;
        }
      }
      return;
    }

    // 11. 숫자야구
    if (id === 'number-baseball') {
      if (!g.oppSecret) {
        this._send('guest', { actionType: 'set_secret' });
        return;
      }
      if (g.mySecret && g.turn === 'guest') {
        const bb = this._baseball();
        // 쉬움은 가끔 엉뚱한 숫자를 부른다.
        const from = !bb.pool.length || Math.random() < this._by(0.5, 0.15, 0) ? bb.all : bb.pool;
        this._send('guest', { actionType: 'guess', guess: from[Math.floor(Math.random() * from.length)], slot: 'guest' });
      }
      return;
    }

    // 12. 해전 게임
    if (id === 'battleship' && g.turn === 'guest') {
      const open = [], near = [];
      for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
        if (g.myDamaged[r][c] !== 0) continue;
        open.push([r, c]);
        if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => g.myDamaged[r + dr]?.[c + dc] === 2)) near.push([r, c]);
      }
      const list = near.length && Math.random() < this._by(0.4, 0.75, 1) ? near : open;
      const t = list[Math.floor(Math.random() * list.length)];
      if (t) this._send('guest', { actionType: 'fire', r: t[0], c: t[1], slot: 'guest' });
      return;
    }

    // 13. 카드 짝 맞추기 (2P/3P/4P)
    if (id === 'memory-2p' || id === 'memory-3p' || id === 'memory-4p') {
      const turnSlot = g.players?.[g.turnIdx];
      if (this.aiSlots.includes(turnSlot) && !g.lock) {
        const closed = g.cards.filter((c) => !c.open && !c.matchedBy);
        if (closed.length) {
          const pick = closed[Math.floor(Math.random() * closed.length)];
          this._send(turnSlot, { actionType: 'flip', idx: pick.i, slot: turnSlot });
        }
      }
      return;
    }

    // 14. 지뢰찾기 깃발 대결
    if (id === 'minesweeper-flag' && g.turn === 'guest') {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        if (!g.revealed[r][c] && !g.flagged[r][c]) {
          this._send('guest', { actionType: 'probe', r, c, slot: 'guest' });
          return;
        }
      }
      return;
    }

    // 15. 컬러 플러드
    if (id === 'color-flood' && g.turn === 'guest') {
      const cH = g.board[0][0], cG = g.board[7][7];
      // 내 땅에 붙어 있는 빈 칸이 가장 많은 색
      const gain = [0, 0, 0, 0, 0];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        if (g.owner[r][c] !== 0) continue;
        if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => g.owner[r + dr]?.[c + dc] === 2)) gain[g.board[r][c]]++;
      }
      const pick = [0, 1, 2, 3, 4].filter((i) => i !== cH && i !== cG).sort((a, b) => gain[b] - gain[a])[0];
      this._send('guest', { actionType: 'color', colorIdx: pick, slot: 'guest' });
      return;
    }

    // 16. 만칼라
    if (id === 'mancala' && g.turn === 'guest') {
      for (let i = 7; i <= 12; i++) {
        if (g.pits[i] > 0) { this._send('guest', { actionType: 'sow', idx: i, slot: 'guest' }); return; }
      }
      return;
    }

    // 17. 님(Nim)
    if (id === 'nim-stones' && g.turn === 'guest') {
      const idx = g.heaps.findIndex((h) => h > 0);
      if (idx >= 0) this._send('guest', { actionType: 'take', heapIdx: idx, count: 1, slot: 'guest' });
      return;
    }

    // 18. 야추
    if (id === 'yahtzee-2p' || id === 'yahtzee-3p' || id === 'yahtzee-4p') {
      const turnSlot = g.players?.[g.turnIdx];
      if (this.aiSlots.includes(turnSlot)) {
        if (g.rollsLeft === 3) {
          this._send(turnSlot, { actionType: 'roll', dice: [1, 2, 3, 4, 5].map(() => 1 + Math.floor(Math.random() * 6)) });
        } else {
          const unused = g.cats.find((c) => g.sheets[turnSlot]?.[c.id] == null);
          if (unused) this._send(turnSlot, { actionType: 'pick', catId: unused.id, slot: turnSlot });
        }
      }
      return;
    }

    // 19. 끝말잇기
    if (id === 'word-chain' && g.turn === 'guest') {
      const ch = g.currentWord.slice(-1);
      const found = WORD_DICT.find((w) => w.startsWith(ch) && !g.used.has(w));
      if (found) this._send('guest', { actionType: 'word', word: found, slot: 'guest' });
      else if (g.timeLeft <= 0) this._send('guest', { actionType: 'timeout' }); // 단어가 떠오르지 않으면 AI가 진다
      return;
    }

    // 20. 블랙잭 21
    if (id === 'blackjack-2p' || id === 'blackjack-3p' || id === 'blackjack-4p') {
      for (const s of this.aiSlots) {
        if (g.stood?.[s]) continue;
        const sum = g._sum(g.hands[s] || []);
        this._send(s, { actionType: sum < 17 ? 'hit' : 'stand', slot: s });
      }
      return;
    }

    // 21. 블러프 하이로우
    if (id === 'bluff-hilo' || id === 'hilo-predict-4p') {
      for (const s of this.aiSlots) {
        if (!g.picks?.[s]) {
          const ch = g.currCard <= 7 ? 'hi' : 'lo';
          this._send(s, { actionType: 'hilo', choice: ch, mult: 1, slot: s });
        }
      }
      return;
    }

    // 22. 가위바위보 / 승부차기 / 바람 활쏘기 / 탱크 사격
    if (id === 'rps-duel' && !g.choices?.guest) {
      const mv = ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)];
      this._send('guest', { actionType: 'rps', move: mv, slot: 'guest' });
      return;
    }
    if (id === 'penalty-kick' && !g.picks?.guest) {
      const dir = ['left', 'center', 'right'][Math.floor(Math.random() * 3)];
      this._send('guest', { actionType: 'pk', dir, slot: 'guest' });
      return;
    }
    if (id === 'wind-archery' && g.turn === 'guest') {
      const err = this.difficulty === 'hard' ? 12 : this.difficulty === 'easy' ? 70 : 35;
      this._send('guest', { actionType: 'shoot', hitX: (Math.random() - 0.5) * err, slot: 'guest' });
      return;
    }
    if (id === 'tank-duel' && g.tanks && Math.random() < 0.45) {
      const me = g.tanks.guest, opp = g.tanks.host;
      this._send('guest', { actionType: 'fire', slot: 'guest', x: me.x, y: me.y, angle: Math.atan2(opp.y - me.y, opp.x - me.x) });
      return;
    }

    // 23. 트론 뱀 대결 (안전한 방향으로 조향)
    if ((id === 'tron-2p' || id === 'tron-3p' || id === 'tron-4p') && g.snakes) {
      for (const s of this.aiSlots) {
        const sn = g.snakes[s];
        if (!sn || !sn.alive) continue;
        const nr = sn.r + sn.dr, nc = sn.c + sn.dc;
        if (nr < 0 || nr >= g.rows || nc < 0 || nc >= g.cols || g.grid[nr][nc]) {
          for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            if (dr === -sn.dr && dc === -sn.dc) continue;
            const tr = sn.r + dr, tc = sn.c + dc;
            if (tr >= 0 && tr < g.rows && tc >= 0 && tc < g.cols && !g.grid[tr][tc]) {
              this._send(s, { actionType: 'dir', slot: s, dr, dc });
              break;
            }
          }
        }
      }
      return;
    }

    // 24. 폭탄 돌리기
    if (id === 'bomb-pass-2p' || id === 'bomb-pass-3p' || id === 'bomb-pass-4p') {
      const holder = g.players?.[g.holderIdx];
      if (this.aiSlots.includes(holder) && g.question && Math.random() < this._by(0.25, 0.4, 0.65)) {
        this._send(holder, { actionType: 'defuse', opt: g.question.ans, slot: holder, qn: g.qn });
      }
      return;
    }

    // 25. 줄다리기 · 두더지 · 반응속도 · 타자 · 암산 · 다트 · 도블 · 슬라이딩퍼즐 · 벽돌깨기
    if (id === 'tug-of-war') {
      this._send('guest', { actionType: 'pull', slot: 'guest' });
      return;
    }
    if (id === 'whack-mole-2p' || id === 'mole-3p' || id === 'mole-4p') {
      const mIdx = g.moles?.findIndex((m) => m > 0);
      if (mIdx >= 0) {
        const ai = this.aiSlots[Math.floor(Math.random() * this.aiSlots.length)];
        this._send(ai, { actionType: 'whack', idx: mIdx, wave: g.wave, slot: ai });
      }
      return;
    }
    if ((id === 'reaction-2p' || id === 'reaction-3p' || id === 'reaction-4p') && g.greenAt > 0) {
      for (const s of this.aiSlots) {
        if (g.results?.[s] == null) {
          const ms = this.difficulty === 'hard' ? 210 : this.difficulty === 'easy' ? 480 : 320;
          this._send(s, { actionType: 'react', ms: ms + Math.floor(Math.random() * 80), slot: s, round: g.round });
        }
      }
      return;
    }
    if (id === 'typing-2p' || id === 'typing-3p' || id === 'typing-4p') {
      for (const s of this.aiSlots) {
        const cur = g.scores[s] || 0;
        const inc = this.difficulty === 'hard' ? 14 : this.difficulty === 'easy' ? 6 : 9;
        const next = Math.min(100, cur + inc);
        if (next >= 100) this._send(s, { actionType: 'done', slot: s });
        else this._send(s, { actionType: 'prog', slot: s, pct: next });
      }
      return;
    }
    if ((id === 'math-2p' || id === 'math-3p' || id === 'math-4p') && Math.random() < 0.45) {
      this._claim(g);
      return;
    }
    if (id === 'dobble-2p' && Math.random() < 0.4) {
      this._claim(g);
      return;
    }
    if (id === 'sliding-puzzle' || id === 'brick-breaker-2p') {
      const maxGoal = id === 'sliding-puzzle' ? 8 : 32;
      const inc = this.difficulty === 'hard' ? 2 : 1;
      const cur = Math.min(maxGoal, (g.scores.guest || 0) + (Math.random() < 0.4 ? inc : 0));
      if (cur >= maxGoal) this._send('guest', { actionType: id === 'sliding-puzzle' ? 'solved' : 'win', slot: 'guest' });
      else this._send('guest', { actionType: 'prog', slot: 'guest', ...(id === 'sliding-puzzle' ? { prog: cur } : { score: cur }) });
      return;
    }
    if (id === 'speed-darts-2p' || id === 'darts-3p' || id === 'darts-4p') {
      for (const s of this.aiSlots) {
        if (!g.done?.[s]) {
          const pts = (g.scores[s] || 0) + (this.difficulty === 'hard' ? 42 : 28) * 5;
          this._send(s, { actionType: 'score', slot: s, score: pts, done: true });
        }
      }
      return;
    }

    // 26. 3/4인 파티 게임들
    if ((id === 'pattern-3p' || id === 'pattern-4p') && !g.showing) {
      this.mem.step = this.mem.step || {};
      for (const s of this.aiSlots) {
        if (Math.random() >= this._by(0.4, 0.55, 0.75)) continue;
        if (Math.random() < this._by(0.14, 0.07, 0.02)) this.mem.step[s] = 0; // 틀려서 처음부터
        else this.mem.step[s] = (this.mem.step[s] || 0) + 1;
        g.scores[s] = Math.min(6, this.mem.step[s]);
        g.updateHudScores();
        if (this.mem.step[s] >= 6) this._send(s, { actionType: 'win', slot: s });
      }
      return;
    }
    if (id === 'bingo-3p' || id === 'bingo-4p') {
      this.mem.bingo = this.mem.bingo || Object.fromEntries(this.aiSlots.map((s) => [s, {
        nums: Array.from({ length: 25 }, (_, i) => i + 1).sort(() => Math.random() - 0.5),
        marked: new Array(25).fill(false)
      }]));
      for (const s of this.aiSlots) {
        const b = this.mem.bingo[s];
        const idx = b.nums.findIndex((n, i) => !b.marked[i] && g.called.has(n));
        if (idx < 0 || Math.random() >= this._by(0.3, 0.5, 0.8)) continue;
        b.marked[idx] = true;
        const lines = g._countLines(b.marked);
        g.scores[s] = lines;
        g.updateHudScores();
        if (lines >= 2) this._send(s, { actionType: 'bingo', slot: s });
      }
      return;
    }
    if ((id === 'flash-num-3p' || id === 'flash-num-4p') && !g.visible) {
      const now = performance.now();
      if (!this.mem.flash) {
        const base = this._by(6500, 4500, 3000);
        this.mem.flash = Object.fromEntries(this.aiSlots.map((s) => [s, now + base + Math.random() * 2500]));
      }
      for (const s of this.aiSlots) if (now >= this.mem.flash[s]) this._send(s, { actionType: 'win', slot: s });
      return;
    }
    if (id === 'dash-100m-3p' || id === 'dash-100m-4p') {
      for (const s of this.aiSlots) {
        const next = Math.min(100, (g.scores[s] || 0) + (this.difficulty === 'hard' ? 9 : 5));
        this._send(s, { actionType: 'run', slot: s, dist: next });
      }
      return;
    }
    if (id === 'rlgl-3p' || id === 'rlgl-4p') {
      if (g.light === 'green') {
        for (const s of this.aiSlots) {
          this._send(s, { actionType: 'prog', slot: s, val: Math.min(100, (g.scores[s] || 0) + 10) });
        }
      }
      return;
    }
    if ((id === 'stroop-3p' || id === 'stroop-4p') && Math.random() < 0.45 && g.ink) {
      this._claim(g);
      return;
    }
    if (id === 'stop-777-3p' || id === 'stop-777-4p') {
      const elapsed = (performance.now() - g.startAt) / 1000;
      if (elapsed >= 7.5) {
        for (const s of this.aiSlots) {
          if (g.stopped?.[s] == null) {
            const diff = this.difficulty === 'hard' ? 0.15 : 0.65;
            const rec = 7.77 + (Math.random() - 0.5) * diff * 2;
            this._send(s, { actionType: 'stop', slot: s, elapsed: rec, diff: Math.abs(7.77 - rec), score: Math.max(0, Math.round(1000 - Math.abs(7.77 - rec) * 100)) });
          }
        }
      }
      return;
    }
    if (id === 'flip-mind-3p' || id === 'minority-4p') {
      for (const s of this.aiSlots) if (!g.picks?.[s]) this._send(s, { actionType: 'pick', side: Math.random() < 0.5 ? 'A' : 'B', slot: s });
      return;
    }
    if (id === 'gem-auction-3p' || id === 'gem-auction-4p') {
      for (const s of this.aiSlots) if (g.bids?.[s] == null) this._send(s, { actionType: 'bid', amt: Math.min(g.coins[s], 6), slot: s });
      return;
    }
    if (id === 'connect4-3p' || id === 'quad-connect') {
      const turnSlot = g.players?.[g.turnIdx];
      if (this.aiSlots.includes(turnSlot)) {
        const cols = [];
        for (let c = 0; c < g.cols; c++) if (!g.board[0][c]) cols.push(c);
        this._send(turnSlot, { actionType: 'drop', col: cols[Math.floor(Math.random() * cols.length)], slot: turnSlot });
      }
      return;
    }
    if (id === 'unique-lowest-3p' || id === 'unique-lowest-4p') {
      for (const s of this.aiSlots) if (g.picks?.[s] == null) this._send(s, { actionType: 'num', num: 1 + Math.floor(Math.random() * 5), slot: s });
      return;
    }
    if ((id === 'color-hunt-3p') && Math.random() < 0.45 && g.target) {
      this._claim(g);
      return;
    }
    if (id === 'dice-3p' || id === 'dice-4p') {
      for (const s of this.aiSlots) if (g.rolls?.[s] == null) this._send(s, { actionType: 'roll', mode: 'safe', val: 4 + Math.floor(Math.random() * 3), slot: s });
      return;
    }
    if (id === 'highcard-3p' || id === 'highcard-4p') {
      this.mem.hands = this.mem.hands || Object.fromEntries(this.aiSlots.map((s) => [s, [2, 5, 7, 9, 12]]));
      for (const s of this.aiSlots) {
        if (g.plays?.[s] != null) continue;
        const hand = this.mem.hands[s];
        const card = hand.splice(Math.floor(Math.random() * hand.length), 1)[0];
        if (card != null) this._send(s, { actionType: 'card', card, slot: s });
      }
      return;
    }
    if (id === 'treasure-3p' || id === 'treasure-4p') {
      const turnSlot = g.players?.[g.turnIdx];
      if (this.aiSlots.includes(turnSlot)) {
        const idx = g.opened.findIndex((o) => !o);
        if (idx >= 0) this._send(turnSlot, { actionType: 'dig', idx, slot: turnSlot });
      }
      return;
    }
    if (id === 'mystery-box-3p' || id === 'mystery-box-4p') {
      for (const s of this.aiSlots) if (g.picks?.[s] == null) this._send(s, { actionType: 'box', idx: Math.floor(Math.random() * 4), slot: s });
      return;
    }
    if (id === 'liar-3p' || id === 'liar-4p') {
      for (const s of this.aiSlots) if (!g.votes?.[s]) this._send(s, { actionType: 'vote', targetSlot: g.players[Math.floor(Math.random() * g.players.length)], slot: s });
      return;
    }
    if (id === 'split-steal-3p' || id === 'split-steal-4p') {
      for (const s of this.aiSlots) if (!g.picks?.[s]) this._send(s, { actionType: 'ss', choice: Math.random() < 0.6 ? 'split' : 'steal', slot: s });
      return;
    }
    if ((id === 'odd-emoji-3p' || id === 'odd-emoji-4p') && Math.random() < 0.4) {
      this._claim(g);
      return;
    }
    if ((id === 'chosung-3p' || id === 'chosung-4p') && Math.random() < 0.3) {
      this._claim(g);
      return;
    }
    if (id === 'rhythm-3p' || id === 'rhythm-4p') {
      for (const s of this.aiSlots) {
        if (!g.doneMap?.[s]) this._send(s, { actionType: 'hit', slot: s, score: (this.difficulty === 'hard' ? 25 : 15) * 8, done: true });
      }
      return;
    }
    if (id === 'tower-3p' || id === 'tower-4p') {
      for (const s of this.aiSlots) {
        if (!g.doneMap?.[s]) this._send(s, { actionType: 'tower', slot: s, score: (this.difficulty === 'hard' ? 18 : 11) * 8, done: true });
      }
      return;
    }
    if (id === 'power-crash-3p' || id === 'power-crash-4p') {
      for (const s of this.aiSlots) {
        if (!g.doneMap?.[s]) this._send(s, { actionType: 'stop', slot: s, pts: this.difficulty === 'hard' ? 92 : 74 });
      }
    }
  }

  /** 먼저 맞히기 게임에서 AI 중 하나가 정답을 맞힌다. */
  _claim(g) {
    const ai = this.aiSlots[Math.floor(Math.random() * this.aiSlots.length)];
    this._send(ai, { actionType: 'claim', q: g.currentQ(), slot: ai });
  }

  _pickOmokMove(board) {
    // 1. 즉시 5목 승리 수 탐색
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
      if (board[r][c] !== EMPTY) continue;
      board[r][c] = WHITE;
      const win = checkOmokWin(board, r, c, WHITE);
      board[r][c] = EMPTY;
      if (win) return [r, c];
    }
    // 2. 상대(흑) 5목 방어 수 탐색
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
      if (board[r][c] !== EMPTY) continue;
      board[r][c] = BLACK;
      const blkWin = checkOmokWin(board, r, c, BLACK);
      board[r][c] = EMPTY;
      if (blkWin) return [r, c];
    }
    // 3. 주변 인접 휴리스틱 점수
    let best = null, bestScore = -1;
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
      if (board[r][c] !== EMPTY) continue;
      let score = 0;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < 15 && nc >= 0 && nc < 15) {
          if (board[nr][nc] === WHITE) score += (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) ? 5 : 2;
          else if (board[nr][nc] === BLACK) score += (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) ? 4 : 1;
        }
      }
      if (this.difficulty !== 'easy' && isForbiddenMove(board, r, c, BLACK)) score += 1;
      score += Math.max(0, 4 - (Math.abs(r - 7) + Math.abs(c - 7)) * 0.2);
      if (score > bestScore) { bestScore = score; best = [r, c]; }
    }
    return best || [7, 7];
  }

  _pickAdjacentEmpty(board, size, cr, cc) {
    let best = null, bestD = Infinity;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (board[r][c] === 0) {
        const d = Math.hypot(r - cr, c - cc) + Math.random() * 1.8;
        if (d < bestD) { bestD = d; best = [r, c]; }
      }
    }
    return best;
  }
}
