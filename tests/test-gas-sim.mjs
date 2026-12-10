/**
 * Google Apps Script (gas/Code.gs) VM 시뮬레이션 통합 테스트 (방·회원·랭킹·관리자 + 보안 시나리오)
 * - 2/3/4인 방 인원수, 정원 초과 거절, 방 코드 프로브, 설정/준비/재대결/빠른매칭/WebRTC/승계
 * - Google Drive DB(DUEL_ARENA_DB), 회원가입, 로그인, 전적/랭킹, 관리자 API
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
  const driveFiles = new Map();
  const faults = { read: false };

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
        const fileId = 'file_' + (driveFiles.size + 1);
        const fObj = {
          getId: () => fileId,
          isTrashed: () => false,
          getBlob: () => {
            if (faults.read) throw new Error('Drive 일시 오류');
            return { getDataAsString: () => data };
          },
          setContent: (next) => { data = String(next); }
        };
        files.set(fname, fObj);
        driveFiles.set(fileId, fObj);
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
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg, text) => Array.from(crypto.createHash('sha256').update(String(text)).digest())
    },
    DriveApp: {
      getFolderById: (id) => {
        for (const f of driveFolders.values()) if (f.getId() === id) return f;
        throw new Error('Folder not found');
      },
      getFileById: (id) => {
        if (!driveFiles.has(id)) throw new Error('File not found');
        return driveFiles.get(id);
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
        put: (k, v) => {
          if (Buffer.byteLength(v) > 100 * 1024) throw new Error('Argument too large: value');
          cacheMap.set(k, v);
        },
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

  return { callPost, callGet, driveFolders, store, cacheMap, faults };
}

const ADMIN_PW = 'test-admin-pw';

/** 서버 시계를 잠시 앞으로 돌려 fn을 실행 */
function atLater(ms, fn) {
  const real = Date.now;
  const base = real();
  Date.now = () => base + ms;
  try { return fn(); } finally { Date.now = real; }
}

export function runGasSimTests() {
  const { callPost, callGet, driveFolders, store } = loadGasHarness();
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
    const bad = callPost({ action: 'update_settings', code: code2p, clientId: 'c2', slot: 'host', settings: { gameId: 'pong' } });
    assert.equal(bad.ok, false);
    const ok = callPost({
      action: 'update_settings',
      code: code2p,
      clientId: 'c1',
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
    const readyRes = callPost({ action: 'set_ready', code: code2p, clientId: 'c2', slot: 'guest', ready: true });
    assert.equal(readyRes.ok, true);
    assert.equal(readyRes.room.players.guest.ready, true);
    const poll = callPost({ action: 'poll_events', code: code2p, clientId: 'c1', slot: 'host', lastSeq: 0, lastSignalId: 0 });
    assert.equal(poll.ok, true);
    assert.ok(poll.events.some((e) => e.type === 'ready_changed'));
    passed++;
  }

  // 8. 라운드 승패 누적 점수 + 조기 재대결 투표 보존 및 전원 동의 시 rematch_approved
  {
    callPost({ action: 'push_event', code: code2p, clientId: 'c1', type: 'start_match', payload: {} });
    const res1 = callPost({
      action: 'push_event',
      code: code2p,
      clientId: 'c1',
      slot: 'host',
      type: 'round_result',
      payload: { winnerSlot: 'host', phase: 'result' }
    });
    assert.equal(res1.room.seriesScores.host, 1);
    assert.equal(res1.room.streak.count, 1);
    const v1 = callPost({ action: 'push_event', code: code2p, clientId: 'c2', slot: 'guest', type: 'rematch_vote', payload: {} });
    assert.equal(v1.room.rematchVotes.guest, true);
    const v2 = callPost({ action: 'push_event', code: code2p, clientId: 'c1', slot: 'host', type: 'rematch_vote', payload: {} });
    assert.equal(v2.room.seriesScores.host, 1);
    const poll = callPost({ action: 'poll_events', code: code2p, clientId: 'c2', slot: 'guest', lastSeq: res1.seq, lastSignalId: 0 });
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
      clientId: 'c1',
      slot: 'host',
      toSlot: 'guest',
      signal: { kind: 'offer', sdp: { type: 'offer', sdp: 'v=0...' } }
    });
    assert.equal(sigRes.ok, true);
    const poll = callPost({ action: 'poll_events', code: code2p, clientId: 'c2', slot: 'guest', lastSeq: 999, lastSignalId: 0 });
    assert.equal(poll.rtcSignals.length, 1);
    assert.equal(poll.rtcSignals[0].signal.kind, 'offer');
    passed++;
  }

  // 11. 호스트 퇴장 시 자동 방장 승계
  {
    const leaveRes = callPost({ action: 'leave_room', code: code2p, clientId: 'c1', slot: 'host' });
    assert.equal(leaveRes.ok, true);
    assert.equal(leaveRes.room.players.host.nickname, '게스트1');
    const after = callPost({ action: 'sync_state', code: code2p, clientId: 'c2' });
    assert.equal(after.mySlot, 'host', '승계된 사람에게 새 자리를 알려 줘야 함');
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
    const rm = callPost({ action: 'create_room', maxPlayers: 2, clientId: 'rc1', token: user1Token, nickname: '유저1' });
    rankedRoomCode = rm.room.code;
    callPost({ action: 'join_room', code: rankedRoomCode, clientId: 'rc2', token: userToken, nickname: '도전자2' });
    callPost({ action: 'set_ready', code: rankedRoomCode, clientId: 'rc2', ready: true });
    const st = callPost({ action: 'push_event', code: rankedRoomCode, clientId: 'rc1', type: 'start_match', payload: {} });
    assert.equal(st.ok, true);
    atLater(20000, () => callPost({ action: 'push_event', code: rankedRoomCode, clientId: 'rc1', type: 'round_result', payload: { winnerSlot: 'host', reason: '5목' } }));

    const rk = callPost({ action: 'get_rankings', filter: 'all', sortBy: 'rating', token: user1Token });
    assert.equal(rk.ok, true);
    assert.equal(rk.rankings[0].nickname, '유저1');
    assert.equal(rk.rankings[0].rating, 1025);
    assert.equal(rk.rankings[0].wins, 1);
    assert.equal(rk.rankings[1].rating, 985);
    assert.equal(rk.myRank, 1);
    assert.equal(rk.recentMatches.length, 1);
    passed++;
  }

  // 17. 관리자 비밀번호 인증 검증 (미설정·토큰 없음·오답 거절, 정답 허용)
  {
    const denied = callPost({ action: 'admin_overview', token: userToken });
    assert.equal(denied.ok, false);
    assert.equal(denied.error, 'ADMIN_AUTH_REQUIRED');

    const notSet = callPost({ action: 'admin_auth', username: 'admin', password: '' });
    assert.equal(notSet.error, 'ADMIN_NOT_CONFIGURED');
    store.set('ADMIN_PASSWORD', ADMIN_PW);

    const wrongAdm = callPost({ action: 'admin_auth', username: 'admin', password: '000000' });
    assert.equal(wrongAdm.ok, false);
    assert.equal(wrongAdm.error, 'INVALID_ADMIN_PASSWORD');

    const okAdm = callPost({ action: 'admin_auth', username: 'admin', password: ADMIN_PW });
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

    // AI 학습 대전은 서버가 확인할 수 없으므로 온라인 랭킹에 반영되지 않아야 함
    const aiRes = callPost({ action: 'record_ai_match', token: user1Token, gameId: 'sumo-3p', maxPlayers: 3, won: true, reason: 'AI 학습' });
    assert.equal(aiRes.ok, true);
    assert.equal(aiRes.ranked, false);

    const rk3 = callPost({ action: 'get_rankings', filter: '3', sortBy: 'rating', token: user1Token });
    assert.equal(rk3.ok, true);
    assert.ok(rk3.rankings.every((r) => r.filterWins === 0));

    const closeAll = callPost({ action: 'admin_close_all_rooms', adminToken });
    assert.equal(closeAll.ok, true);

    const chPw = callPost({ action: 'admin_change_password', adminToken, newPassword: 'newpw9999' });
    assert.equal(chPw.ok, true);
    assert.equal(callPost({ action: 'admin_overview', adminToken }).ok, false, '비번을 바꾸면 옛 토큰은 막혀야 함');
    assert.equal(callPost({ action: 'admin_overview', adminToken: chPw.adminToken }).ok, true);
    const oldFail = callPost({ action: 'admin_auth', username: 'admin', password: ADMIN_PW });
    assert.equal(oldFail.ok, false);
    const newOk = callPost({ action: 'admin_auth', username: 'admin', password: 'newpw9999' });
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

  passed += runGasSecurityTests();

  console.log(`[PASS] GAS + Drive DB + Auth + Ranking + Admin tests (${passed} scenarios)`);
  return passed;
}

/** 실제로 가능했던 공격·사고를 다시 시도해 모두 막히는지 확인 */
function runGasSecurityTests() {
  let passed = 0;

  // S1. Drive 읽기가 잠깐 실패해도 회원이 지워지지 않아야 함
  {
    const h = loadGasHarness();
    for (let i = 0; i < 5; i++) h.callPost({ action: 'auth_register', username: 'keep' + i, password: 'pw1234' });
    h.cacheMap.clear();
    h.faults.read = true;
    assert.equal(h.callPost({ action: 'auth_register', username: 'newbie', password: 'pw1234' }).ok, false);
    h.faults.read = false;
    assert.equal(h.callPost({ action: 'get_rankings' }).totalRanked, 5);
    h.store.set('DUEL_DB_FILE_users', 'gone');
    h.cacheMap.clear();
    assert.equal(h.callPost({ action: 'auth_register', username: 'newbie', password: 'pw1234' }).ok, false, '있던 파일을 못 찾으면 새로 만들지 말아야 함');
    passed++;
  }

  // S2. 회원이 많아 캐시 한도(100KB)를 넘어도 가입이 유실되지 않아야 함
  {
    const h = loadGasHarness();
    for (let i = 0; i < 300; i++) h.callPost({ action: 'auth_register', username: 'm' + String(i).padStart(3, '0'), password: 'pw1234', nickname: '가나다라마바사' });
    h.cacheMap.delete('DUEL_DB_TBL_users');
    assert.equal(h.callPost({ action: 'get_rankings' }).totalRanked, 300);
    passed++;
  }

  // S3. 관리자 비밀번호: 기본·짧은 비번 거절, 연속 오답 차단, 속성에서 직접 바꿔도 옛 토큰 무효
  {
    const h = loadGasHarness();
    assert.equal(h.callPost({ action: 'admin_auth', username: 'admin', password: '113050' }).error, 'ADMIN_NOT_CONFIGURED', '서버 코드에 기본 비밀번호가 없어야 함');
    h.store.set('ADMIN_PASSWORD', '12345');
    assert.equal(h.callPost({ action: 'admin_auth', username: 'admin', password: '12345' }).error, 'ADMIN_NOT_CONFIGURED', '너무 짧은 비밀번호는 거절');
    h.store.set('ADMIN_PASSWORD', ADMIN_PW);
    assert.equal(h.callPost({ action: 'admin_auth', username: 'other', password: ADMIN_PW }).ok, false, '아이디가 틀리면 거절');
    assert.equal(h.callPost({ action: 'auth_register', username: 'Admin', password: 'pw1234' }).error, 'USERNAME_TAKEN', 'admin으로 회원가입 불가');
    const tok = h.callPost({ action: 'admin_auth', username: 'admin', password: ADMIN_PW }).adminToken;
    assert.equal(h.callPost({ action: 'admin_overview', adminToken: tok }).ok, true);
    assert.equal(atLater(13 * 3600e3, () => h.callPost({ action: 'admin_overview', adminToken: tok })).ok, false, '12시간 뒤 만료');
    const tok2 = h.callPost({ action: 'admin_auth', username: 'admin', password: ADMIN_PW }).adminToken;
    h.store.set('ADMIN_PASSWORD', 'changed-password');
    assert.equal(h.callPost({ action: 'admin_overview', adminToken: tok2 }).ok, false);
    for (let i = 0; i < 5; i++) h.callPost({ action: 'admin_auth', username: 'admin', password: 'x' + i });
    assert.equal(h.callPost({ action: 'admin_auth', username: 'admin', password: 'changed-password' }).error, 'TOO_MANY_ATTEMPTS');
    assert.equal(atLater(11 * 60e3, () => h.callPost({ action: 'admin_auth', username: 'admin', password: 'changed-password' })).ok, true);
    passed++;
  }

  // S4. 회원 로그인 연속 오답 차단
  {
    const h = loadGasHarness();
    h.callPost({ action: 'auth_register', username: 'victim', password: 'pw1234' });
    for (let i = 0; i < 10; i++) h.callPost({ action: 'auth_login', username: 'victim', password: 'no' + i });
    assert.equal(h.callPost({ action: 'auth_login', username: 'victim', password: 'pw1234' }).error, 'TOO_MANY_ATTEMPTS');
    assert.equal(atLater(6 * 60e3, () => h.callPost({ action: 'auth_login', username: 'victim', password: 'pw1234' })).ok, true);
    passed++;
  }

  // S5. 남의 열쇠·회원 번호가 새지 않고, 방 코드만 아는 사람은 아무것도 못 함
  {
    const h = loadGasHarness();
    const a = h.callPost({ action: 'auth_register', username: 'alice', password: 'pw1234' });
    const room = h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'SECRET_A', token: a.token });
    const code = room.room.code;
    h.callPost({ action: 'join_room', code, clientId: 'SECRET_B' });
    for (const res of [
      h.callPost({ action: 'probe_room', code }),
      h.callPost({ action: 'poll_events', code, clientId: 'SECRET_B', lastSeq: 0 }),
      h.callPost({ action: 'get_rankings' })
    ]) {
      const txt = JSON.stringify(res);
      assert.equal(res.ok, true);
      assert.ok(!txt.includes('SECRET_') && !txt.includes(a.user.id) && !txt.includes('"username"'), '민감한 값이 응답에 들어 있음');
    }
    for (const body of [
      { action: 'update_settings', settings: { gameId: 'pong' } },
      { action: 'set_ready', ready: true },
      { action: 'heartbeat' },
      { action: 'poll_events' },
      { action: 'rtc_signal' },
      { action: 'push_event', type: 'chat', payload: { text: 'x' } }
    ]) {
      assert.equal(h.callPost({ ...body, code, slot: 'host', clientId: 'attacker' }).ok, false, body.action);
      assert.equal(h.callPost({ ...body, code, slot: 'host' }).ok, false, body.action);
    }
    h.callPost({ action: 'leave_room', code, slot: 'host', clientId: 'attacker' });
    assert.ok(h.callPost({ action: 'probe_room', code }).room.players.host, '남이 방장을 쫓아낼 수 없어야 함');
    for (const type of ['start_match', 'round_result', 'phase_change', 'rematch_approved', 'host_promoted']) {
      assert.equal(h.callPost({ action: 'push_event', code, clientId: 'SECRET_B', slot: 'host', type, payload: { winnerSlot: 'guest' } }).ok, false, type);
    }
    passed++;
  }

  // S6. 랭킹 조작 시도
  {
    const h = loadGasHarness();
    const reg = (u) => h.callPost({ action: 'auth_register', username: u, password: 'pw1234', nickname: u });
    const cheat = reg('cheat');
    const victim = reg('victim');
    const friend = reg('friend');
    const score = (u) => h.callPost({ action: 'get_rankings' }).rankings.find((r) => r.nickname === u);

    for (let i = 0; i < 50; i++) h.callPost({ action: 'record_ai_match', token: cheat.token, won: true, maxPlayers: 2 });
    assert.equal(score('cheat').wins, 0);

    // 남의 회원 번호를 적어 들어온 가짜 참가자
    let code = h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'k1', token: cheat.token }).room.code;
    h.callPost({ action: 'join_room', code, clientId: 'k2', userId: victim.user.id });
    h.callPost({ action: 'set_ready', code, clientId: 'k2', ready: true });
    const play = (c, host, winnerSlot = 'host') => {
      assert.equal(h.callPost({ action: 'push_event', code: c, clientId: host, type: 'start_match', payload: {} }).ok, true);
      return atLater(10000, () => h.callPost({ action: 'push_event', code: c, clientId: host, type: 'round_result', payload: { winnerSlot } }));
    };
    play(code, 'k1');
    assert.equal(score('victim').losses, 0);
    assert.equal(score('victim').rating, 1000);
    assert.equal(score('cheat').wins, 0, '비회원 상대로는 점수가 오르지 않음');

    // 같은 계정 두 개
    code = h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'd1', token: cheat.token }).room.code;
    h.callPost({ action: 'join_room', code, clientId: 'd2', token: cheat.token });
    h.callPost({ action: 'set_ready', code, clientId: 'd2', ready: true });
    play(code, 'd1');
    assert.equal(score('cheat').wins, 0);

    // 진짜 회원끼리: 반영되지만 결과만 반복해서 보내거나 하루 한도를 넘기면 무시
    code = h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'r1', token: cheat.token }).room.code;
    h.callPost({ action: 'join_room', code, clientId: 'r2', token: friend.token });
    assert.equal(h.callPost({ action: 'push_event', code, clientId: 'r1', type: 'start_match', payload: {} }).ok, false, '상대가 준비하기 전에는 시작 불가');
    h.callPost({ action: 'set_ready', code, clientId: 'r2', ready: true });
    for (let i = 0; i < 5; i++) h.callPost({ action: 'push_event', code, clientId: 'r1', type: 'round_result', payload: { winnerSlot: 'host' } });
    assert.equal(score('cheat').wins, 0, '시작하지 않은 경기는 무시');
    play(code, 'r1');
    assert.equal(score('cheat').wins, 1);
    assert.equal(score('cheat').rating, 1025);
    assert.equal(score('friend').rating, 985);
    for (let i = 0; i < 5; i++) atLater(20000, () => h.callPost({ action: 'push_event', code, clientId: 'r1', type: 'round_result', payload: { winnerSlot: 'host' } }));
    assert.equal(score('cheat').wins, 1, '한 경기에 한 번만');
    for (let i = 0; i < 20; i++) play(code, 'r1');
    assert.equal(score('cheat').wins, 10, '같은 상대와는 하루 10판까지만');
    passed++;
  }

  // S7. 재대결도 정식 경기로 기록
  {
    const h = loadGasHarness();
    const a = h.callPost({ action: 'auth_register', username: 'aaa', password: 'pw1234', nickname: 'aaa' });
    const b = h.callPost({ action: 'auth_register', username: 'bbb', password: 'pw1234', nickname: 'bbb' });
    const code = h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'x1', token: a.token }).room.code;
    h.callPost({ action: 'join_room', code, clientId: 'x2', token: b.token });
    h.callPost({ action: 'set_ready', code, clientId: 'x2', ready: true });
    h.callPost({ action: 'push_event', code, clientId: 'x1', type: 'start_match', payload: {} });
    atLater(9000, () => h.callPost({ action: 'push_event', code, clientId: 'x1', type: 'round_result', payload: { winnerSlot: 'guest' } }));
    h.callPost({ action: 'push_event', code, clientId: 'x1', type: 'rematch_vote' });
    h.callPost({ action: 'push_event', code, clientId: 'x2', type: 'rematch_vote' });
    atLater(9000, () => h.callPost({ action: 'push_event', code, clientId: 'x1', type: 'round_result', payload: { winnerSlot: 'guest' } }));
    assert.equal(h.callPost({ action: 'get_rankings' }).rankings[0].wins, 2);
    passed++;
  }

  // S8. 정지 계정·점검 모드·비회원 금지를 서버가 막아야 함
  {
    const h = loadGasHarness();
    h.store.set('ADMIN_PASSWORD', ADMIN_PW);
    const adminToken = h.callPost({ action: 'admin_auth', username: 'admin', password: ADMIN_PW }).adminToken;
    const u = h.callPost({ action: 'auth_register', username: 'bad', password: 'pw1234' });
    h.callPost({ action: 'admin_update_user', adminToken, userId: u.user.id, patch: { banned: true } });
    assert.equal(h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'b', token: u.token }).error, 'USER_BANNED');
    h.callPost({ action: 'admin_update_system', adminToken, patch: { allowGuestPlay: false } });
    assert.equal(h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'b' }).error, 'LOGIN_REQUIRED');
    assert.equal(h.callPost({ action: 'quick_match', clientId: 'b' }).error, 'LOGIN_REQUIRED');
    h.callPost({ action: 'admin_update_system', adminToken, patch: { allowGuestPlay: true, maintenanceMode: true } });
    assert.equal(h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'b' }).error, 'MAINTENANCE');
    assert.equal(h.callPost({ action: 'create_room', maxPlayers: 2, clientId: 'b', adminToken }).ok, true);
    passed++;
  }

  // G1. 경기 중 퇴장·기권·연결 끊김이면 경기가 끝나야 함
  {
    const h = loadGasHarness();
    const a = h.callPost({ action: 'auth_register', username: 'gone1', password: 'pw1234', nickname: 'gone1' });
    const b = h.callPost({ action: 'auth_register', username: 'gone2', password: 'pw1234', nickname: 'gone2' });
    const open = (n) => {
      const code = h.callPost({ action: 'create_room', maxPlayers: n, clientId: 'p0', token: a.token }).room.code;
      for (let i = 1; i < n; i++) {
        h.callPost({ action: 'join_room', code, clientId: 'p' + i, token: i === 1 ? b.token : '' });
        h.callPost({ action: 'set_ready', code, clientId: 'p' + i, ready: true });
      }
      assert.equal(h.callPost({ action: 'push_event', code, clientId: 'p0', type: 'start_match', payload: {} }).ok, true);
      return code;
    };
    const events = (code, who) => h.callPost({ action: 'poll_events', code, clientId: who, lastSeq: 0 }).events;

    // 방장이 나가면 남은 사람이 이기고 새 방장이 된다
    let code = open(2);
    atLater(9000, () => h.callPost({ action: 'leave_room', code, clientId: 'p0' }));
    let st = h.callPost({ action: 'sync_state', code, clientId: 'p1' });
    assert.equal(st.mySlot, 'host');
    assert.equal(st.room.phase, 'lobby');
    assert.equal(st.room.seriesScores.host, 1, '남은 사람의 승리로 기록');
    let ev = events(code, 'p1').find((e) => e.type === 'match_aborted');
    assert.equal(ev.payload.winnerSlot, 'guest');
    const rank = () => Object.fromEntries(h.callPost({ action: 'get_rankings' }).rankings.map((r) => [r.nickname, r.wins]));
    assert.equal(rank().gone2, 1, '나간 쪽이 패배로 기록');

    // 탭을 닫아 소식이 끊기면 상대의 신호(하트비트)로 정리
    code = open(2);
    atLater(20000, () => h.callPost({ action: 'heartbeat', code, clientId: 'p0' }));
    assert.equal(h.callPost({ action: 'sync_state', code, clientId: 'p0' }).room.phase, 'countdown');
    atLater(31000, () => h.callPost({ action: 'heartbeat', code, clientId: 'p0' }));
    st = h.callPost({ action: 'sync_state', code, clientId: 'p0' });
    assert.equal(st.room.phase, 'lobby');
    assert.equal(st.room.players.guest, undefined);

    // 기권(방에는 남음). 방장이 경기 중 대기실로 가도 기권
    code = open(2);
    h.callPost({ action: 'push_event', code, clientId: 'p1', type: 'match_leave', payload: {} });
    assert.equal(h.callPost({ action: 'sync_state', code }).room.seriesScores.host, 1);
    h.callPost({ action: 'set_ready', code, clientId: 'p1', ready: true });
    h.callPost({ action: 'push_event', code, clientId: 'p0', type: 'start_match', payload: {} });
    h.callPost({ action: 'push_event', code, clientId: 'p0', type: 'phase_change', payload: { phase: 'lobby' } });
    assert.equal(h.callPost({ action: 'sync_state', code }).room.seriesScores.guest, 1);
    // 끝난 뒤 늦게 온 알림·결과는 무시
    h.callPost({ action: 'push_event', code, clientId: 'p0', type: 'phase_change', payload: { phase: 'playing' } });
    h.callPost({ action: 'push_event', code, clientId: 'p0', type: 'round_result', payload: { winnerSlot: 'host' } });
    st = h.callPost({ action: 'sync_state', code });
    assert.equal(st.room.phase, 'lobby');
    assert.equal(st.room.seriesScores.host, 1);

    // 3인은 승자 없이 끝나고, 남은 2명의 재대결 투표로는 시작되지 않음
    code = open(3);
    h.callPost({ action: 'leave_room', code, clientId: 'p2' });
    ev = events(code, 'p0').find((e) => e.type === 'match_aborted');
    assert.equal(ev.payload.winnerSlot, null);
    h.callPost({ action: 'push_event', code, clientId: 'p0', type: 'rematch_vote', payload: {} });
    h.callPost({ action: 'push_event', code, clientId: 'p1', type: 'rematch_vote', payload: {} });
    assert.equal(h.callPost({ action: 'sync_state', code }).room.phase, 'lobby');
    passed++;
  }

  // G2. 빠른 매칭: 취소·겹친 요청·자리 비운 사람
  {
    const h = loadGasHarness();
    const q = (id) => h.callPost({ action: 'quick_match', clientId: id });
    q('a');
    h.callPost({ action: 'quick_cancel', clientId: 'a' });
    assert.equal(q('b').matched, false, '취소한 사람과는 매칭되지 않음');
    const m = q('c');
    assert.equal(m.matched, true);
    for (let i = 0; i < 3; i++) {
      assert.equal(q('b').room.code, m.room.code, '겹친 요청에도 같은 방');
      assert.equal(q('c').room.code, m.room.code);
    }
    assert.equal(q('d').matched, false, '이미 매칭된 사람이 다시 줄 서 있지 않음');
    assert.equal(atLater(9000, () => q('e')).matched, false, '자리를 비운 사람은 제외');
    // 매칭된 직후 취소하면 그 방에서도 나간다
    h.callPost({ action: 'quick_cancel', clientId: 'b' });
    const left = h.callPost({ action: 'sync_state', code: m.room.code, clientId: 'c' });
    assert.equal(left.mySlot, 'host');
    assert.equal(Object.keys(left.room.players).length, 1);
    passed++;
  }

  // G3. 실시간 위치는 쌓이지 않고, 묶음 전송·큰 기록에도 저장이 멈추지 않음. 공동 우승 기록
  {
    const h = loadGasHarness();
    const code = h.callPost({ action: 'create_room', maxPlayers: 3, clientId: 'h' }).room.code;
    for (const g of ['g', 'k']) {
      h.callPost({ action: 'join_room', code, clientId: g });
      h.callPost({ action: 'set_ready', code, clientId: g, ready: true });
    }
    const push = (clientId, type, payload) => h.callPost({ action: 'push_event', code, clientId, type, payload });
    push('h', 'start_match', {});
    const seq0 = h.callPost({ action: 'sync_state', code }).room.seq;
    for (let i = 0; i < 200; i++) push('h', 'rt_delta', { i, pad: 'x'.repeat(1500) });
    const rt = h.callPost({ action: 'poll_events', code, clientId: 'g', lastSeq: seq0 });
    assert.equal(rt.events.length, 0);
    assert.equal(rt.rt.host.payload.i, 199);
    push('g', 'game_evt', { batch: [{ n: 1 }, { n: 2 }, { n: 3 }] });
    assert.deepEqual(h.callPost({ action: 'poll_events', code, clientId: 'h', lastSeq: seq0 }).events.map((e) => e.payload.n), [1, 2, 3]);
    let last = 0;
    for (let i = 0; i < 200; i++) last = push('g', 'game_evt', { pad: 'x'.repeat(2000) }).seq;
    assert.equal(h.callPost({ action: 'sync_state', code }).room.seq, last, '기록이 커져도 저장됨');
    const end = push('h', 'round_result', { winnerSlots: ['guest', 'guest2'] });
    assert.deepEqual([end.room.seriesScores.host || 0, end.room.seriesScores.guest, end.room.seriesScores.guest2], [0, 1, 1]);
    assert.equal(push('h', 'round_result', { winnerSlots: ['nobody'] }).ok, false);
    passed++;
  }

  return passed;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-gas-sim.mjs')) {
  runGasSimTests();
}
