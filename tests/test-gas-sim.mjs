/**
 * Google Apps Script (gas/Code.gs) VM 시뮬레이션 통합 테스트 (23개 시나리오)
 * - 2/3/4인 방 인원수, 정원 초과 거절, 방 코드 프로브, 설정/준비/재대결/빠른매칭/WebRTC/승계
 * - Google Drive DB(DUEL_ARENA_DB), 회원가입(첫 가입자 관리자), 로그인, 전적/랭킹, 관리자 API
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadGasHarness() {
  const code = fs.readFileSync(path.resolve('gas/Code.gs'), 'utf8');
  const store = new Map();
  const cacheMap = new Map();
  const driveFolders = new Map();

  function makeFolderObj(name, id) {
    const files = new Map();
    return {
      getId: () => id,
      getName: () => name,
      isTrashed: () => false,
      getFilesByName: (fname) => {
        const f = files.get(fname);
        let used = false;
        return {
          hasNext: () => Boolean(f && !used),
          next: () => { used = true; return f; }
        };
      },
      createFile: (fname, content) => {
        let data = String(content);
        const fObj = {
          getBlob: () => ({ getDataAsString: () => data }),
          setContent: (next) => { data = String(next); }
        };
        files.set(fname, fObj);
        return fObj;
      }
    };
  }

  const sandbox = {
    Math,
    Date,
    JSON,
    String,
    Number,
    Boolean,
    Array,
    Object,
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, text) => Array.from(crypto.createHash('sha256').update(String(text)).digest())
    },
    DriveApp: {
      getFolderById: (id) => {
        for (const f of driveFolders.values()) if (f.getId() === id) return f;
        throw new Error('Folder not found');
      },
      getFoldersByName: (name) => {
        const f = driveFolders.get(name);
        let used = false;
        return {
          hasNext: () => Boolean(f && !used),
          next: () => { used = true; return f; }
        };
      },
      createFolder: (name) => {
        const f = makeFolderObj(name, 'fld_' + (driveFolders.size + 1));
        driveFolders.set(name, f);
        return f;
      }
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cacheMap.get(k) ?? null,
        put: (k, v) => cacheMap.set(k, v),
        remove: (k) => cacheMap.delete(k)
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => store.get(k) ?? null,
        setProperty: (k, v) => store.set(k, v),
        deleteProperty: (k) => store.delete(k)
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt) => ({
        _txt: txt,
        setMimeType() { return this; },
        getContent() { return this._txt; }
      })
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  const callPost = (payload) => {
    const out = sandbox.doPost({ postData: { contents: JSON.stringify(payload) } });
    return JSON.parse(out.getContent());
  };
  const callGet = () => JSON.parse(sandbox.doGet({}).getContent());

  return { callPost, callGet, driveFolders };
}

export function runGasSimTests() {
  const { callPost, callGet, driveFolders } = loadGasHarness();
  let passed = 0;

  // 1. doGet 헬스체크
  {
    const g = callGet();
    assert.equal(g.ok, true);
    assert.equal(g.service, 'DUEL_ARENA_GAS');
    passed++;
  }

  // 2. 2인 방 생성 및 엄격한 2인 제한 (3번째 유저 거절)
  let code2p;
  {
    const r1 = callPost({ action: 'create_room', maxPlayers: 2, clientId: 'c1', nickname: '호스트' });
    assert.equal(r1.ok, true);
    assert.equal(r1.room.maxPlayers, 2);
    assert.equal(r1.slot, 'host');
    code2p = r1.room.code;
    assert.equal(code2p.length, 5);

    const r2 = callPost({ action: 'join_room', code: code2p, clientId: 'c2', nickname: '게스트1' });
    assert.equal(r2.ok, true);
    assert.equal(r2.slot, 'guest');

    const r3 = callPost({ action: 'join_room', code: code2p, clientId: 'c3', nickname: '침입자' });
    assert.equal(r3.ok, false);
    assert.equal(r3.error, 'ROOM_FULL');
    passed++;
  }

  // 3. 3인 방 생성 및 3명 전원 정상 입장 (4번째 거절)
  let code3p;
  {
    const r1 = callPost({ action: 'create_room', maxPlayers: 3, clientId: 'a1', nickname: 'H3' });
    code3p = r1.room.code;
    const r2 = callPost({ action: 'join_room', code: code3p, clientId: 'a2', nickname: 'G1' });
    const r3 = callPost({ action: 'join_room', code: code3p, clientId: 'a3', nickname: 'G2' });
    const r4 = callPost({ action: 'join_room', code: code3p, clientId: 'a4', nickname: 'G3' });
    assert.equal(r1.slot, 'host');
    assert.equal(r2.slot, 'guest');
    assert.equal(r3.slot, 'guest2');
    assert.equal(r4.ok, false);
    assert.equal(r4.error, 'ROOM_FULL');
    passed++;
  }

  // 4. 4인 방 생성 및 4명 전원 정상 입장 (5번째 거절)
  {
    const r1 = callPost({ action: 'create_room', maxPlayers: 4, clientId: 'b1', nickname: 'H4' });
    const code4p = r1.room.code;
    const r2 = callPost({ action: 'join_room', code: code4p, clientId: 'b2', nickname: 'P2' });
    const r3 = callPost({ action: 'join_room', code: code4p, clientId: 'b3', nickname: 'P3' });
    const r4 = callPost({ action: 'join_room', code: code4p, clientId: 'b4', nickname: 'P4' });
    const r5 = callPost({ action: 'join_room', code: code4p, clientId: 'b5', nickname: 'P5' });
    assert.equal(r2.slot, 'guest');
    assert.equal(r3.slot, 'guest2');
    assert.equal(r4.slot, 'guest3');
    assert.equal(r5.ok, false);
    assert.equal(r5.error, 'ROOM_FULL');
    passed++;
  }

  // 5. probe_room으로 게스트가 maxPlayers 자동 인식
  {
    const p3 = callPost({ action: 'probe_room', code: code3p });
    assert.equal(p3.ok, true);
    assert.equal(p3.room.maxPlayers, 3);
    passed++;
  }

  // 6. 호스트 설정 변경 및 비호스트 거절
  {
    const bad = callPost({ action: 'update_settings', code: code2p, slot: 'guest', settings: { gameId: 'pong' } });
    assert.equal(bad.ok, false);
    const ok = callPost({
      action: 'update_settings',
      code: code2p,
      slot: 'host',
      settings: { gameId: 'air-hockey', matchFormat: 'bo3' }
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.room.settings.gameId, 'air-hockey');
    assert.equal(ok.room.settings.matchFormat, 'bo3');
    passed++;
  }

  // 7. 준비 토글 & 시퀀스 폴링
  {
    const readyRes = callPost({ action: 'set_ready', code: code2p, slot: 'guest', ready: true });
    assert.equal(readyRes.ok, true);
    assert.equal(readyRes.room.players.guest.ready, true);
    const poll = callPost({ action: 'poll_events', code: code2p, slot: 'host', lastSeq: 0, lastSignalId: 0 });
    assert.equal(poll.ok, true);
    assert.ok(poll.events.some((e) => e.type === 'ready_changed'));
    passed++;
  }

  // 8. 라운드 승패 누적 점수 + 조기 재대결 투표 보존 및 전원 동의 시 rematch_approved
  {
    const res1 = callPost({
      action: 'push_event',
      code: code2p,
      slot: 'host',
      type: 'round_result',
      payload: { winnerSlot: 'host', phase: 'result' }
    });
    assert.equal(res1.room.seriesScores.host, 1);
    assert.equal(res1.room.streak.count, 1);
    const v1 = callPost({ action: 'push_event', code: code2p, slot: 'guest', type: 'rematch_vote', payload: {} });
    assert.equal(v1.room.rematchVotes.guest, true);
    const v2 = callPost({ action: 'push_event', code: code2p, slot: 'host', type: 'rematch_vote', payload: {} });
    assert.equal(v2.room.seriesScores.host, 1);
    const poll = callPost({ action: 'poll_events', code: code2p, slot: 'guest', lastSeq: res1.seq, lastSignalId: 0 });
    assert.ok(poll.events.some((e) => e.type === 'rematch_approved'));
    passed++;
  }

  // 9. 1:1 빠른 매칭 자동 페어링
  {
    const q1 = callPost({ action: 'quick_match', clientId: 'qm1', nickname: '유저1' });
    assert.equal(q1.ok, true);
    assert.equal(q1.matched, false);
    const q2 = callPost({ action: 'quick_match', clientId: 'qm2', nickname: '유저2' });
    assert.equal(q2.ok, true);
    assert.equal(q2.matched, true);
    const q1Again = callPost({ action: 'quick_match', clientId: 'qm1', nickname: '유저1' });
    assert.equal(q1Again.matched, true);
    assert.equal(q1Again.room.code, q2.room.code);
    passed++;
  }

  // 10. WebRTC SDP/ICE 시그널 릴레이
  {
    const sigRes = callPost({
      action: 'rtc_signal',
      code: code2p,
      slot: 'host',
      toSlot: 'guest',
      signal: { kind: 'offer', sdp: { type: 'offer', sdp: 'v=0...' } }
    });
    assert.equal(sigRes.ok, true);
    const poll = callPost({ action: 'poll_events', code: code2p, slot: 'guest', lastSeq: 999, lastSignalId: 0 });
    assert.equal(poll.rtcSignals.length, 1);
    assert.equal(poll.rtcSignals[0].signal.kind, 'offer');
    passed++;
  }

  // 11. 호스트 퇴장 시 자동 방장 승계
  {
    const leaveRes = callPost({ action: 'leave_room', code: code2p, slot: 'host' });
    assert.equal(leaveRes.ok, true);
    assert.equal(leaveRes.room.players.host.clientId, 'c2');
    passed++;
  }

  // 12. 재접속 동일 clientId 복원
  {
    const rej = callPost({ action: 'join_room', code: code3p, clientId: 'a2', nickname: 'G1재접속' });
    assert.equal(rej.ok, true);
    assert.equal(rej.reconnected, true);
    assert.equal(rej.slot, 'guest');
    passed++;
  }

  // =========================================================================
  // Drive DB · Auth · Ranking · Admin Scenarios
  // =========================================================================
  let user1Token, user1Id, userToken, userId, adminToken;

  // 13. 회원가입 (일반 회원 생성 + 비회원도 방 이용 가능, Drive 폴더 생성 확인)
  {
    const reg1 = callPost({ action: 'auth_register', username: 'user1', password: 'pw1234', nickname: '유저1' });
    assert.equal(reg1.ok, true);
    assert.equal(reg1.user.role, 'user');
    user1Token = reg1.token;
    user1Id = reg1.user.id;
    assert.ok(driveFolders.has('DUEL_ARENA_DB'), 'Google Drive DUEL_ARENA_DB 폴더가 생성되어야 함');

    const reg2 = callPost({ action: 'auth_register', username: 'player2', password: 'pw1234', nickname: '도전자2' });
    assert.equal(reg2.ok, true);
    assert.equal(reg2.user.role, 'user');
    userToken = reg2.token;
    userId = reg2.user.id;
    passed++;
  }

  // 14. 중복 아이디 거절
  {
    const dup = callPost({ action: 'auth_register', username: 'USER1', password: 'pw1234', nickname: '중복' });
    assert.equal(dup.ok, false);
    assert.equal(dup.error, 'USERNAME_TAKEN');
    passed++;
  }

  // 15. 로그인 & 세션 검증(auth_me) & 오답 비밀번호 거절
  {
    const badPw = callPost({ action: 'auth_login', username: 'player2', password: 'wrong' });
    assert.equal(badPw.ok, false);
    assert.equal(badPw.error, 'INVALID_CREDENTIALS');

    const okLogin = callPost({ action: 'auth_login', username: 'player2', password: 'pw1234' });
    assert.equal(okLogin.ok, true);
    userToken = okLogin.token;

    const me = callPost({ action: 'auth_me', token: userToken });
    assert.equal(me.ok, true);
    assert.equal(me.user.username, 'player2');
    passed++;
  }

  // 16. 실제 경기 결과(round_result) -> 회원 전적·레이팅·랭킹 자동 반영
  let rankedRoomCode;
  {
    const rm = callPost({ action: 'create_room', maxPlayers: 2, clientId: 'rc1', userId: user1Id, nickname: '유저1' });
    rankedRoomCode = rm.room.code;
    callPost({ action: 'join_room', code: rankedRoomCode, clientId: 'rc2', userId: userId, nickname: '도전자2' });
    callPost({ action: 'push_event', code: rankedRoomCode, slot: 'host', type: 'round_result', payload: { winnerSlot: 'host', reason: '5목' } });

    const rk = callPost({ action: 'get_rankings', filter: 'all', sortBy: 'rating', token: user1Token });
    assert.equal(rk.ok, true);
    assert.equal(rk.rankings[0].id, user1Id);
    assert.equal(rk.rankings[0].rating, 1025);
    assert.equal(rk.rankings[0].wins, 1);
    assert.equal(rk.rankings[1].rating, 985);
    assert.equal(rk.myRank, 1);
    assert.equal(rk.recentMatches.length, 1);
    passed++;
  }

  // 17. 관리자 비밀번호(113050) 인증 검증 (토큰 없음/오답 거절, 113050 허용)
  {
    const denied = callPost({ action: 'admin_overview', token: userToken });
    assert.equal(denied.ok, false);
    assert.equal(denied.error, 'ADMIN_AUTH_REQUIRED');

    const wrongAdm = callPost({ action: 'admin_auth', password: '000000' });
    assert.equal(wrongAdm.ok, false);
    assert.equal(wrongAdm.error, 'INVALID_ADMIN_PASSWORD');

    const okAdm = callPost({ action: 'admin_auth', password: '113050' });
    assert.equal(okAdm.ok, true);
    adminToken = okAdm.adminToken;

    const ov = callPost({ action: 'admin_overview', adminToken });
    assert.equal(ov.ok, true);
    assert.equal(ov.stats.totalUsers, 2);
    assert.equal(ov.dbFolderName, 'DUEL_ARENA_DB');
    assert.ok(ov.activeRooms.some((r) => r.code === rankedRoomCode));
    passed++;
  }

  // 18. 관리자 회원 정지(로그인 차단) & 해제
  {
    const ban = callPost({ action: 'admin_update_user', adminToken, userId: userId, patch: { banned: true } });
    assert.equal(ban.ok, true);
    assert.equal(ban.user.banned, true);

    const blocked = callPost({ action: 'auth_login', username: 'player2', password: 'pw1234' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error, 'USER_BANNED');

    callPost({ action: 'admin_update_user', adminToken, userId: userId, patch: { banned: false } });
    const unblocked = callPost({ action: 'auth_login', username: 'player2', password: 'pw1234' });
    assert.equal(unblocked.ok, true);
    passed++;
  }

  // 19. 관리자 활성 방 강제 종료
  {
    const cl = callPost({ action: 'admin_close_room', adminToken, code: rankedRoomCode });
    assert.equal(cl.ok, true);
    const pr = callPost({ action: 'probe_room', code: rankedRoomCode });
    assert.equal(pr.ok, false);
    passed++;
  }

  // 20. 관리자 시스템 공지, 회원가입 중단, 게임 비활성화
  {
    const sysRes = callPost({
      action: 'admin_update_system',
      adminToken,
      patch: { announcement: '공지 테스트', allowSignup: false, toggleDisabledGame: 'omok' }
    });
    assert.equal(sysRes.ok, true);
    assert.equal(sysRes.system.announcement, '공지 테스트');
    assert.equal(sysRes.system.allowSignup, false);
    assert.ok(sysRes.system.disabledGames.includes('omok'));

    const blockedReg = callPost({ action: 'auth_register', username: 'newcomer', password: 'pw1234', nickname: '신규' });
    assert.equal(blockedReg.ok, false);
    assert.equal(blockedReg.error, 'SIGNUP_DISABLED');
    passed++;
  }

  // 21. 관리자 회원 직접 생성, 일괄 방 종료, DB 백업, 비밀번호 변경, AI 학습 전적 및 인원별 랭킹 필터
  {
    const cu = callPost({ action: 'admin_create_user', adminToken, username: 'created9', password: 'pw1234', nickname: '생성유저', rating: 1200 });
    assert.equal(cu.ok, true);
    assert.equal(cu.user.rating, 1200);

    const exp = callPost({ action: 'admin_export_db', adminToken });
    assert.equal(exp.ok, true);
    assert.equal(exp.users.length, 3);

    // AI 학습 대전 기록 -> 3인 랭킹 필터 정확히 반영 확인
    const aiRes = callPost({ action: 'record_ai_match', token: user1Token, gameId: 'sumo-3p', maxPlayers: 3, won: true, reason: 'AI 학습' });
    assert.equal(aiRes.ok, true);
    assert.equal(aiRes.user.byPlayers['3'].wins, 1);

    const rk3 = callPost({ action: 'get_rankings', filter: '3', sortBy: 'rating', token: user1Token });
    assert.equal(rk3.ok, true);
    assert.equal(rk3.rankings[0].id, user1Id);
    assert.equal(rk3.rankings[0].filterWins, 1);
    assert.equal(rk3.rankings[0].filterWinRate, 100);

    const closeAll = callPost({ action: 'admin_close_all_rooms', adminToken });
    assert.equal(closeAll.ok, true);

    const chPw = callPost({ action: 'admin_change_password', adminToken, newPassword: 'newpw99' });
    assert.equal(chPw.ok, true);
    const oldFail = callPost({ action: 'admin_auth', password: '113050' });
    assert.equal(oldFail.ok, false);
    const newOk = callPost({ action: 'admin_auth', password: 'newpw99' });
    assert.equal(newOk.ok, true);
    adminToken = newOk.adminToken;
    passed++;
  }

  // 22. 관리자 시즌 랭킹 전체 초기화 & 관리자 잠금(로그아웃)
  {
    const rst = callPost({ action: 'admin_reset_rankings', adminToken });
    assert.equal(rst.ok, true);
    const rk = callPost({ action: 'get_rankings', filter: 'all', token: user1Token });
    assert.equal(rk.rankings[0].rating, 1000);
    assert.equal(rk.rankings[0].wins, 0);
    assert.equal(rk.recentMatches.length, 0);

    callPost({ action: 'admin_logout', adminToken });
    const afterLock = callPost({ action: 'admin_overview', adminToken });
    assert.equal(afterLock.ok, false);
    assert.equal(afterLock.error, 'ADMIN_AUTH_REQUIRED');
    passed++;
  }

  console.log(`[PASS] GAS + Drive DB + Auth + Ranking + Admin tests (${passed} scenarios)`);
  return passed;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-gas-sim.mjs')) {
  runGasSimTests();
}
