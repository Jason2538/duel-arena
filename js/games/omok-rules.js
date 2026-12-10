/**
 * 오목 (15×15) 순수 규칙 엔진
 * - 흑돌: 양쪽이 모두 열린 3-3(쌍삼) 금수 차단 (막힌 3-3은 허용, 5목 완성이면 금수보다 승리 우선)
 * - 백돌: 뚫린 3-3 · 막힌 3-3 모두 자유 허용 (금수 X 표시 없음)
 */

export const BOARD_SIZE = 15;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

const DIRS = [
  [0, 1],  // 가로
  [1, 0],  // 세로
  [1, 1],  // 대각선 ↘
  [1, -1]  // 대각선 ↙
];

export function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(EMPTY));
}

export function inBounds(r, c) {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

/**
 * (r, c)에 color 돌이 놓였을 때 5목 이상 완성 여부 검사
 * @returns {Array<[number, number]> | null} 승리 좌표 5개 이상 또는 null
 */
export function checkWin(board, r, c, color) {
  if (!inBounds(r, c) || board[r][c] !== color) return null;
  for (const [dr, dc] of DIRS) {
    const cells = [[r, c]];
    for (let s = 1; s < BOARD_SIZE; s++) {
      const nr = r + dr * s;
      const nc = c + dc * s;
      if (!inBounds(nr, nc) || board[nr][nc] !== color) break;
      cells.push([nr, nc]);
    }
    for (let s = 1; s < BOARD_SIZE; s++) {
      const nr = r - dr * s;
      const nc = c - dc * s;
      if (!inBounds(nr, nc) || board[nr][nc] !== color) break;
      cells.unshift([nr, nc]);
    }
    if (cells.length >= 5) {
      return cells;
    }
  }
  return null;
}

/**
 * 한 방향(dr, dc)에서 (r, c)에 color를 두었을 때 양쪽이 열린 3(활삼)을 형성하는지 판정
 * (board[r][c]는 임시로 color가 놓여 있다고 가정하거나 함수 내부에서 가상 배치)
 */
export function isOpenThreeInDirection(board, r, c, dr, dc, color) {
  const opp = color === BLACK ? WHITE : BLACK;
  // 중심(index = 5) 기준 -5 ~ +5까지 11칸 추출 (보드 밖/상대 돌 = -1)
  const line = new Array(11);
  for (let k = -5; k <= 5; k++) {
    const nr = r + dr * k;
    const nc = c + dc * k;
    if (k === 0) {
      line[k + 5] = color;
    } else if (!inBounds(nr, nc)) {
      line[k + 5] = -1;
    } else {
      const v = board[nr][nc];
      line[k + 5] = v === opp ? -1 : v;
    }
  }

  // 6칸 활삼 패턴: 양 끝이 비어 있고 4목(열린 4)으로 확장 가능한 패턴만 활삼으로 인정
  // 1) [0, 0, C, C, C, 0]
  // 2) [0, C, C, C, 0, 0]
  // 3) [0, C, 0, C, C, 0]
  // 4) [0, C, C, 0, C, 0]
  const patterns = [
    [0, 0, color, color, color, 0],
    [0, color, color, color, 0, 0],
    [0, color, 0, color, color, 0],
    [0, color, color, 0, color, 0]
  ];

  for (let start = 0; start <= 11 - 6; start++) {
    const end = start + 5;
    // 방금 둔 돌(index 5)이 패턴 내부에 포함되어야 함
    if (5 < start || 5 > end) continue;
    // 방금 둔 돌이 패턴의 돌 위치에 해당해야 함
    for (const pat of patterns) {
      if (pat[5 - start] !== color) continue;
      let match = true;
      for (let i = 0; i < 6; i++) {
        if (line[start + i] !== pat[i]) {
          match = false;
          break;
        }
      }
      if (!match) continue;

      // 패턴 바깥 인접 칸이 같은 색 돌이면 이미 4목 이상이거나 장목이므로 활삼 아님
      const leftOut = start - 1 >= 0 ? line[start - 1] : -1;
      const rightOut = end + 1 < 11 ? line[end + 1] : -1;
      if (pat[1] === color && leftOut === color) continue;
      if (pat[4] === color && rightOut === color) continue;

      return true;
    }
  }

  return false;
}

/**
 * (r, c) 착수가 금수인지 판정
 * - 빈 칸이 아니면 false 반환 (착수 가능 여부는 별도 체크)
 * - 백돌(WHITE)은 3-3 금수 없음 -> 항상 false
 * - 흑돌(BLACK)은 5목이 완성되면 금수보다 승리가 우선 -> false
 * - 흑돌이 두 방향 이상에서 동시에 열린 3(활삼)을 만들면 -> true (쌍삼 금수)
 */
export function isForbiddenMove(board, r, c, color) {
  if (!inBounds(r, c) || board[r][c] !== EMPTY) return false;
  if (color !== BLACK) return false;

  const prev = board[r][c];
  board[r][c] = BLACK;
  try {
    // 5목 완성 우선 허용
    if (checkWin(board, r, c, BLACK)) {
      return false;
    }
    let openThreeCount = 0;
    for (const [dr, dc] of DIRS) {
      if (isOpenThreeInDirection(board, r, c, dr, dc, BLACK)) {
        openThreeCount++;
        if (openThreeCount >= 2) return true;
      }
    }
    return false;
  } finally {
    board[r][c] = prev;
  }
}

/**
 * 현재 차례(color)의 모든 금수 좌표 목록 반환 (백돌 차례에는 항상 [])
 */
export function getForbiddenMoves(board, color) {
  if (color !== BLACK) return [];
  const list = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === EMPTY && isForbiddenMove(board, r, c, BLACK)) {
        list.push([r, c]);
      }
    }
  }
  return list;
}
