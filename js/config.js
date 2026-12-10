/**
 * DUEL ARENA 네트워크 및 플랫폼 설정
 *
 * GAS_WEBAPP_URL에 Google Apps Script 배포 URL을 1줄로 입력하면 즉시 온라인 멀티플레이가 활성화됩니다.
 * 비워 두면('') 같은 브라우저의 여러 탭(BroadcastChannel + localStorage)에서 즉시 2·3·4인 테스트가 동작합니다.
 */
export const GAS_WEBAPP_URL = '';

export const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
];

export const NET_CONFIG = {
  POLL_ACTIVE_MS: 300,
  POLL_IDLE_MS: 800,
  HEARTBEAT_MS: 8000,
  RTC_TIMEOUT_MS: 4500,
  RTC_TICK_HZ: 20,
  ROOM_CODE_LENGTH: 5
};
