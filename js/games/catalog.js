/**
 * DUEL ARENA 전체 게임 카탈로그 (총 3,000종: 2인 1,000종 + 3인 1,000종 + 4인 1,000종)
 * 대표 오리지널 121종 + 확장 변형 2,879종 모두 즉시 플레이 가능합니다.
 */

import { CORE_121_GAMES } from './catalog-core.js';
import { build3000Catalog } from './catalog-3000.js';

export const CORE_GAME_IDS = new Set(CORE_121_GAMES.map((g) => g.id));
export const GAME_CATALOG = build3000Catalog(CORE_121_GAMES);
export const GAME_BY_ID = new Map(GAME_CATALOG.map((g) => [g.id, g]));
