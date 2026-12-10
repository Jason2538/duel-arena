/**
 * 듀얼 테마 전환기 (애플 스튜디오 <-> 리제로 월광 테마)
 * - localStorage 저장 및 쇼케이스 이미지 부드러운 교체
 */

import { qs } from '../utils/dom.js';

const THEME_KEY = 'duel_arena_theme';

export function getTheme() {
  return document.documentElement.dataset.theme === 'rezero' ? 'rezero' : 'apple';
}

export function applyTheme(theme) {
  const next = theme === 'rezero' ? 'rezero' : 'apple';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {}

  const iconEl = qs('#theme-icon');
  const labelEl = qs('#theme-label');
  const img2p = qs('#showcase-img-2p');
  const img4p = qs('#showcase-img-4p');

  if (next === 'rezero') {
    if (iconEl) iconEl.textContent = '☀️';
    if (labelEl) labelEl.textContent = '스튜디오 테마';
    if (img2p) img2p.src = './assets/images/rezero-showcase-2p.png';
    if (img4p) img4p.src = './assets/images/rezero-showcase-4p.png';
  } else {
    if (iconEl) iconEl.textContent = '🌙';
    if (labelEl) labelEl.textContent = '월광 테마';
    if (img2p) img2p.src = './assets/images/apple-showcase-2p.png';
    if (img4p) img4p.src = './assets/images/apple-showcase-4p.png';
  }
}

export function toggleTheme() {
  const next = getTheme() === 'apple' ? 'rezero' : 'apple';
  applyTheme(next);
  return next;
}
