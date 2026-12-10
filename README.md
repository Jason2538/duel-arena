# DUEL ARENA — 2·3·4인 온라인 미니게임 3,000종 플랫폼

설치 없이 **회원가입·로그인** 후 **5자리 방 코드 또는 초대 링크(`?room=코드`)**만으로 친구들과 **2인(1,000종)·3인(1,000종)·4인(1,000종) 총 3,000종**의 실시간 멀티플레이 미니게임과 **실시간 랭킹 · 관리자 통합 대시보드**를 즐길 수 있는 정적 웹 앱입니다.

- **프론트엔드**: GitHub Pages 정적 호스팅 (빌드 불필요, `./` 상대 경로 100% 준수)
- **백엔드 & 데이터베이스**: Google Apps Script (`gas/Code.gs`) + **Google Drive 폴더(`DUEL_ARENA_DB`)** 자동 JSON 저장소 (`users.json`, `matches.json`, `system.json`) + WebRTC DataChannel (Host-Star 20Hz)
- **로컬 즉시 테스트**: `GAS_WEBAPP_URL`을 비워두면 같은 브라우저의 여러 탭(`BroadcastChannel` + `localStorage`)에서 인증·랭킹·관리자·멀티플레이가 즉시 동작합니다.

---

## 3분 온라인 배포 가이드

### 1단계: Google Apps Script (GAS) & Google Drive DB 배포 (1분)
1. [Google Apps Script](https://script.google.com/)에 접속해 **새 프로젝트**를 만듭니다.
2. 기본 `Code.gs` 내용을 모두 지우고, 이 저장소의 [`gas/Code.gs`](./gas/Code.gs) 파일 내용을 그대로 붙여넣습니다.
3. 우측 상단 **배포 → 새 배포**를 클릭하고 **웹 앱**을 선택합니다.
   - **다음 사용자 권한으로 실행**: `나 (Me)`
   - **액세스 권한이 있는 사용자**: `모든 사용자 (Anyone)`
4. **배포**를 누르면 Google Drive 권한 승인 창이 표시됩니다. 승인 후 실행 시 내 Google Drive에 **`DUEL_ARENA_DB`** 폴더가 자동 생성되어 회원/랭킹/시스템 설정 DB로 사용됩니다.
5. 발급된 **웹 앱 URL (`https://script.google.com/macros/s/.../exec`)**을 복사합니다.

### 2단계: `js/config.js`에 URL 1줄 입력 (30초)
[`js/config.js`](./js/config.js) 파일을 열어 1줄만 수정합니다.
```js
export const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/여기에_복사한_URL/exec';
```

### 3단계: 관리자 비밀번호 정하기 & GitHub Pages 배포 (1분)
1. 이 폴더 전체를 GitHub 저장소에 Push합니다. (`.nojekyll` 파일이 이미 포함되어 있습니다.)
2. GitHub 저장소 **Settings → Pages**에서 Source를 `Deploy from a branch` (`main` / `root`)로 선택하고 저장합니다.
3. Apps Script 편집기 왼쪽 **톱니바퀴(프로젝트 설정) → 스크립트 속성 → 스크립트 속성 추가**에서 이름 `ADMIN_PASSWORD`, 값에 **6자 이상 비밀번호**를 넣고 저장합니다. 이 저장소는 누구나 볼 수 있으니 비밀번호를 코드에 적지 마세요.
4. 배포된 사이트에서 왼쪽 위 **DUEL ARENA 로고를 빠르게 5번** 누르고 아이디 `admin`과 그 비밀번호를 입력하면 관리자 페이지가 열립니다.

> `gas/Code.gs`를 고친 뒤에는 Apps Script에서 **배포 → 배포 관리 → 수정 → 새 버전**으로 다시 배포해야 적용됩니다.

---

## 자동화 테스트 실행
```bash
node tests/run-all.mjs
```
