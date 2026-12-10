/**
 * 오목 3-3 금수 · 막힌 3-3 · 5목 우선 · 백돌 3-3 자유 허용 자동 검증
 */

import assert from 'node:assert/strict';
import {
  EMPTY,
  BLACK,
  WHITE,
  createEmptyBoard,
  checkWin,
  isForbiddenMove,
  getForbiddenMoves
} from '../js/games/omok-rules.js';

export function runOmokTests() {
  let passed = 0;

  // 1. 흑돌 뚫린 3-3(쌍삼) 금수 차단 (연속 3 + 연속 3)
  {
    const b = createEmptyBoard();
    b[7][5] = BLACK; b[7][6] = BLACK; // 가로: (7,7)에 두면 3
    b[5][7] = BLACK; b[6][7] = BLACK; // 세로: (7,7)에 두면 3
    assert.equal(isForbiddenMove(b, 7, 7, BLACK), true, '흑돌 뚫린 연속 3-3은 금수여야 함');
    const forbidden = getForbiddenMoves(b, BLACK);
    assert.ok(forbidden.some(([r, c]) => r === 7 && c === 7), '금수 목록에 (7,7)이 포함되어야 함');
    passed++;
  }

  // 2. 흑돌 뚫린 뛰엄 3-3 금수 차단 (.O.OO.)
  {
    const b = createEmptyBoard();
    b[7][5] = BLACK; b[7][8] = BLACK; // (7,7)에 두면 [0, B, 0, B, B, 0] 형태가 되도록 (7,8)과 (7,5) 또는 (7,6)
    // 정확히: (7,5)=B, (7,6)=0, (7,7)=[B], (7,8)=B => 길이 4? 아님, (7,4)=B, (7,6)=B, (7,7)=[B] => [0, B, 0, B, B, 0]
    const b2 = createEmptyBoard();
    b2[7][4] = BLACK; b2[7][6] = BLACK; // (7,7) 착수 시 (4,6,7) -> .B.BB.
    b2[4][7] = BLACK; b2[6][7] = BLACK; // 세로 (4,6,7) -> .B.BB.
    assert.equal(isForbiddenMove(b2, 7, 7, BLACK), true, '흑돌 뚫린 뛰엄 3-3도 금수여야 함');
    passed++;
  }

  // 3. 흑돌 막힌 3-3 허용 (한쪽이 백돌로 막힌 경우)
  {
    const b = createEmptyBoard();
    b[7][5] = BLACK; b[7][6] = BLACK;
    b[7][4] = WHITE; // 가로 왼쪽이 백돌로 막힘 -> 활삼 아님
    b[5][7] = BLACK; b[6][7] = BLACK; // 세로만 활삼
    assert.equal(isForbiddenMove(b, 7, 7, BLACK), false, '한쪽이 백돌로 막힌 3-3은 금수가 아니어야 함');
    passed++;
  }

  // 4. 흑돌 보드 끝으로 막힌 3-3 허용
  {
    const b = createEmptyBoard();
    b[1][0] = BLACK; b[2][0] = BLACK; // 세로 왼쪽 끝
    b[0][1] = BLACK; b[0][2] = BLACK; // 가로 위쪽 끝 (0,0)은 양쪽이 보드 끝이라 활삼 아님
    assert.equal(isForbiddenMove(b, 0, 0, BLACK), false, '보드 끝으로 막힌 3-3은 금수가 아니어야 함');
    passed++;
  }

  // 5. 흑돌 5목 완성 우선 허용 (뚫린 3-3 자리여도 5목이면 승리 우선)
  {
    const b = createEmptyBoard();
    // (7,7)에 두면 가로 5목 완성 + 대각선/세로 활삼 2개 동시 형성
    b[7][3] = BLACK; b[7][4] = BLACK; b[7][5] = BLACK; b[7][6] = BLACK;
    b[5][7] = BLACK; b[6][7] = BLACK;
    b[5][5] = BLACK; b[6][6] = BLACK;
    assert.equal(isForbiddenMove(b, 7, 7, BLACK), false, '5목 완성 수는 3-3보다 우선 허용되어야 함');
    b[7][7] = BLACK;
    assert.ok(checkWin(b, 7, 7, BLACK), '5목 승리가 정상 판정되어야 함');
    passed++;
  }

  // 6. 백돌 뚫린 3-3 자유 허용 & 백돌 차례 금수 X 목록 비어 있음
  {
    const b = createEmptyBoard();
    b[7][5] = WHITE; b[7][6] = WHITE;
    b[5][7] = WHITE; b[6][7] = WHITE;
    assert.equal(isForbiddenMove(b, 7, 7, WHITE), false, '백돌은 뚫린 3-3도 자유 허용이어야 함');
    assert.deepEqual(getForbiddenMoves(b, WHITE), [], '백돌 차례 금수 X 좌표 목록은 항상 비어 있어야 함');
    passed++;
  }

  console.log(`[PASS] Omok rules tests (${passed} scenarios)`);
  return passed;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-omok.mjs')) {
  runOmokTests();
}
