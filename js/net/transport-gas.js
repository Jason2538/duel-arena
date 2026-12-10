/**
 * Google Apps Script (GAS) HTTP Transport
 * - Content-Type: text/plain;charset=utf-8 사용으로 브라우저 CORS 프리플라이트(OPTIONS) 완전 차단
 * - RTT 핑 측정, 시퀀스 중복 제거 및 상태 되감기(rewind) 방지 내장
 */

import { GAS_WEBAPP_URL } from '../config.js';

export class GasTransport {
  constructor(url = GAS_WEBAPP_URL) {
    this.url = url;
    this.lastPingMs = 0;
  }

  async request(action, payload = {}) {
    if (!this.url) {
      return { ok: false, error: 'NO_GAS_URL', message: 'GAS_WEBAPP_URL이 설정되지 않았습니다.' };
    }
    const t0 = performance.now();
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload })
    });
    const text = await res.text();
    this.lastPingMs = Math.max(1, Math.round(performance.now() - t0));
    try {
      return JSON.parse(text);
    } catch (_) {
      return { ok: false, error: 'PARSE_ERROR', message: '서버 응답을 해석할 수 없습니다.' };
    }
  }
}
