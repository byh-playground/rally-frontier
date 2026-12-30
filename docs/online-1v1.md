# 온라인 1대1

대전 메뉴의 **온라인 1대1**은 친구에게 4자리 방 코드를 주고받는 단계만 자동화한다. 선택해 저장한 대전 덱을 쓰며, 사용 가능한 저장 덱이 없으면 기본 추천 덱으로 출전한다. 캠페인 강화나 랭크는 적용하지 않는다.

- GameKit 매처가 `ssalkongpang / PRODUCT_VERSION / default` 대기열에서 두 명에게 같은 방 코드와 매치 전용 네임스페이스, 각각의 방장·참가자 역할을 보낸 뒤 소켓을 닫는다. 매칭 서버에는 닉네임·게스트 ID, 덱, 게임 입력, 상태, 승패를 보내지 않는다.
- 방 발견, 연결과 복구는 기존 Nostr/WebRTC 방 및 세션을 그대로 쓴다. 친구 대전의 기존 네임스페이스·화면은 그대로다. 자동 대전의 시작 화면은 실제 연결과 게임 초기 동기화에 맞춰 진행하며, 상대를 기다리며 카운트다운한 시간은 게임 틱으로 누적되지 않는다.
- 대전 메뉴의 **내 닉네임**을 펼쳐 이름을 바꿀 수 있다. GameKit이 4자리 표시 태그와 첫 랜덤 이름을 브라우저에 보관한다. 예전 6자리 값은 처음 열 때 끝 4자리로 바뀌고, 기존 닉네임은 유지된다. 태그는 고유 ID나 초대 코드가 아니며, 표시가 완전히 같다면 카운트다운에서 나와 상대를 구분한다. 빈 이름을 저장하면 처음 받은 이름으로 되돌린다. 연결이 열린 뒤 P2P 앱 채널로만 교환한다. 자동 대전은 카운트다운에 쌍방 이름을 표시하고, 친구 대전에서도 경기 메뉴에서 상대 이름을 볼 수 있다. 상대가 지원하지 않거나 이름 교환에 실패해도 닉네임 없이 시작할 수 있다.
- 대전 메뉴를 열어둔 동안만 같은 게임·버전·모드의 공개 대기 여부를 10초 간격으로 조회한다. 상대 대기 중 / 아직 없음 / 조회 불가를 구분하며, 숫자나 예상 시간은 표시하지 않는다. 표시가 입장이나 예약을 보장하지 않고, 대기자가 없어도 검색할 수 있다. 서버 상태를 읽는 요청은 대기열에 들어가지 않는다.
- 상대를 찾은 지 15초가 지나면 **계속 기다리기**와 **AI 대전으로 전환**을 보여 준다. 계속 기다리기는 기존 검색을 유지하고, AI 전환은 검색을 취소하고 일반 AI 대전을 시작한다. AI로 자동 전환하지 않는다.
- 한 번의 검색 의도당 상대 이탈이 확인되면 덱을 유지한 채 한 번만 자동 재검색한다. 방 배정 중에는 매처의 `peer-left`, 배정 후 경기 시작 전에는 기존 P2P 앱 채널의 명시적 취소를 근거로 한다. 이전 시도와 세션을 먼저 끝내며, 두 번째 이탈에는 수동 재검색과 AI 대전 선택을 제공한다. 채널이 열리기 전에 끊겼거나 퇴장 신호가 전달되지 않으면 이탈로 단정하지 않고 기존 연결 실패를 표시한다. 내 취소 및 경기 시작 후 연결 끊김은 자동 재검색 대상이 아니다.
- 연결 실패 시 다시 찾거나 나갈 수 있다. 경기 결과의 **다시 대전**은 같은 상대 재대전이 아니라 새 상대 찾기다. 경기 도중 복구 시간이 끝나면 승패 대신 연결 종료를 표시한다.

## GameKit 진입점

쌀콩팡의 기본 대전은 **1대1 P2P 락스텝**이다. 경기 시작 시 [GameSession](../src/session/game-session.js)이 합의한 TPS(기본 10)와 `PRODUCT_VERSION`, 게임 코덱의 크기 제한을 [MultiplayerController](https://github.com/byh-playground/bloom-gamekit/tree/main/modules/multiplayer#세-가지-권장-진입점)에 넘긴다. 같은 컨트롤러가 세션과 실행 루프를 만들고 입력 대기·따라잡기 기본값을 결정한다. 대기열과 방 코드는 연결에만 관여한다.

게임 본체와 AI 시뮬레이션 Worker, 매칭 Worker는 같은 [GameKit 고정 정보](../gamekit.lock.json)를 읽는다. [공식 v0.69.3](https://github.com/byh-playground/bloom-gamekit/tree/v0.69.3)의 배포 커밋과 매니페스트 해시를 기준으로 게임 모듈과 매칭 어댑터의 무결성을 확인한다. 브라우저와 배포 도구는 [동일한 잠금 정보 검사](../src/core/gamekit-release.js)를 사용한다. Pages는 검증한 SDK 파일을 배포 커밋이 들어간 경로에 둔다. WebRTC DataChannel·방 발견·프로필 교환은 브라우저에 남고, GameKit 패킷 전송 경계가 경기 Worker의 넷코드에 바이트를 전달한다.

v0.69.2에서 P2P 롤백의 복원점·체크섬 교환 형식이 바뀌었다. 게임 버전을 0.203.0으로 올려 이전 판과 다른 매칭 대기열과 방을 사용한다. 두 플레이어 모두 최신 페이지를 열어야 하며, 기존 버전 전용 리플레이의 재생 조건은 그대로다.

### 싱글과 멀티 시뮬레이션

게임 규칙·입력 검증·확정 프레임·리플레이의 소유자는 싱글과 멀티에서 같은 `GameSession`과 `StrategySim`이다. 싱글은 한 권위 세션에 플레이어와 봇의 진영별 명령을 보내며 방을 만들거나 예전처럼 두 화면 없는 WebRTC 피어를 돌리지 않는다. 멀티는 실제 플레이어마다 한 세션을 실행하고, 상대가 받은 명령과 확정 상태가 일치해야 한다. 싱글은 로컬 확정으로 종료하고 멀티만 상대의 최종 ACK를 기다린다.

GameKit이 교차 출처 격리 가능 시 SAB를, 격리가 없는 Pages에서는 Transferable을, 모듈 Worker 불가 시 같은 실행 팩토리를 사용한 인라인을 선택한다. 인라인은 별도 게임 로직이 아니다. 호스트는 렌더용 포즈와 UI 사본만 전송한다. 확정 타격·효과와 복구 경계는 표시 프레임이 누락되어도 순서대로 받아 한 번만 소비한다. 브라우저는 카메라·보간·HUD·사운드와 입력을 담당한다. 리플레이 저장과 진단 동기화 검사는 실행 세션에 요청한다.

### 선택형 P2P 롤백

방장이 `?netcode=rollback`으로 접속하면 참가자도 롤백 모드를 사용한다. 쌀콩팡은 `profiles.rts`에 `confirmedSnapshotIntervalTicks: 5`를 지정한다. 기본 10 TPS에서 500ms, 20 TPS에서 250ms 간격이다. 체크섬은 20틱마다 계산하므로 해당 경계는 항상 저장된다. 6틱의 예측 한도와 32틱의 상태 이력 범위는 그대로다.

늦은 입력을 받으면 GameKit이 해당 틱 이전의 확정 복원점에서 입력을 다시 적용한다. 예측 상태는 복원점으로 기록하지 않는다. GameKit은 정해진 확정 경계에서 복원점을 기록하고, 피어가 같은 복원점을 보유하지 않으면 공통 복원점을 찾는다. `maintenance`는 이미 표시한 구간의 상태를 재구성하는 작업이다. 이때도 명령과 전투 규칙을 실행하되 AI가 본 영수증과 표시 기록을 다시 발행하지 않는다.

### 병력 표시와 HUD

기본 10 TPS의 1대1 락스텝에서는 새 틱을 처리한 직후 식량·탄약·카드·미니맵을 갱신한다. 한 번에 여러 틱을 따라잡으면 마지막 상태를 한 번만 반영한다. 조작 명령은 병력 표시를 기다리지 않고 세션으로 보낸다. 화면용 병력 사본과 보간 여유가 모두 있을 때만 GameKit의 `PresentationStages`로 병력 보간 표본 게시를 다음 그리기 기회까지 나눈다. 투사체와 효과의 표시 시각은 그대로 유지한다. 다음 틱이 먼저 오거나 표시할 표본이 부족하면 즉시 완료하고, 복구와 시점 재설정 때는 대기 중인 표본을 버린다.

## 운영

공용 매칭 Worker는 게임 코드·호환 버전·모드가 같은 사용자끼리만 배정한다. 다음 두 경로의 허용 출처와 대기열은 분리돼 있다.

- `/matchmaking`은 기존 [1대1 게임 목록](../src/net/matchmaking-config.js)과 `MatchmakingPool`을 쓴다. 두 사람에게 같은 방 코드와 서로 다른 역할을 전달한다.
- `/matchmaking/group`은 별도 `GroupMatchmakingPool`과 [다인 설정](../server/matchmaking/group-config.mjs)을 쓴다. 컴온은 `https://openbaeseongjin.github.io`에서만 요청할 수 있다. 예를 들어 세 명이 모였을 때 가장 먼저 기다린 사람이 빈자리 채우기를 누르면 세 사람에게 같은 초대를 보낸다. 모두 수락하면 매칭이 끝난다. 봇 실행, 직접 연결과 출발 카운트다운은 클라이언트가 맡는다.
- 각 경로 뒤에 `/status`를 붙여 대기 여부를 조회한다. 다인 응답에는 인원과 정원도 포함된다. 조회만으로 대기열에 들어가지는 않는다.

[배포 워크플로](../.github/workflows/pages.yml)는 매칭 코드가 바뀐 PR에서 Wrangler의 로컬 Durable Objects로 두 경로를 검사한다. main에서는 Pages 게시 후 [공통 작업](https://github.com/byh-playground/bloom-reference/blob/212d73f6567e203e78a9d83fd6e366d74000365d/.github/workflows/game-worker.yml)이 매칭 Worker를 배포하거나 재사용하고 공개 주소를 검증한다. 인증은 byh-playground 조직의 Actions 시크릿을 사용한다.

- [매칭 설정](../src/net/matchmaking-config.js)에서 클라이언트의 공개 주소, 게임 코드, 허용 출처와 매처 프로토콜을 읽는다. [Wrangler 설정](../server/matchmaking/wrangler.toml)의 Worker 이름과 클라이언트가 가리키는 주소가 다르면 게시를 중단한다.
- [공개 상태](https://bloom-matchmaking.byh-playground.workers.dev/health)는 매처 프로토콜과 바인딩 가용성, 배포 커밋을 반환한다. 서로 다른 제품 버전의 매칭 분리는 기존 대기열의 `PRODUCT_VERSION` 기준을 유지한다.
- `npm run prepare:matchmaking`은 [게임 고정본](../gamekit.lock.json)에서 1대1 어댑터와 transport를, [다인 고정본](../server/matchmaking/gamekit.lock.json)에서 다인 어댑터와 transport를 가져온다. 각 매니페스트와 파일의 SHA-256을 대조한다. 다인 고정본은 GameKit에서 `node project/gamekit-pin.mjs --lock <버전> game-server-cloudflare transport`로 생성하고 같은 태그의 `manifest.json` 원본 바이트의 SHA-256을 `distManifestSha256`에 기록한다. 매처 파일과 검증 도구는 Pages에 복사하지 않는다.
- `npm run smoke:matchmaking`은 `RELAY_HEALTH_URL`을 기준으로 매 실행마다 별도의 검증용 버전에서 대기 여부, 취소 후 해제, 두 소켓의 동일한 방 배정과 대기열 비우기를 확인한다. [다인 검사](../server/matchmaking/group-smoke.mjs)는 출처 분리, 방장 지정, 빈자리 채우기, 초대 확인과 인계를 검증한다. 검증용 대기열에는 실제 게임 버전이 들어가지 않는다. 매칭 서버를 내리면 새 온라인 매칭만 멈추며 이미 연결된 P2P 경기와 친구 대전은 매처를 사용하지 않는다.

로컬에서는 저장소 루트에서 다음을 실행한다. 마지막 명령은 개발 서버를 실행한 상태로 다른 터미널에서 입력한다.

```sh
npm ci
npm run prepare:matchmaking
npx --yes wrangler@4.171.0 deploy --config server/matchmaking/wrangler.toml --dry-run
npx --yes wrangler@4.171.0 dev --config server/matchmaking/wrangler.toml --local --port 8787
RELAY_HEALTH_URL=http://127.0.0.1:8787/health npm run smoke:matchmaking
```
