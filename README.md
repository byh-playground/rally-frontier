# 쌀콩팡! · Rice, Beans & Boom!

곡식과 씨앗 병력을 대포로 투입해 거점을 건설하고 점령하는 실시간 전략 게임입니다. 병종의 특성과 지형, 자원 운영을 조합해 상대 본진을 공략합니다.

**[바로 플레이](https://byh-playground.github.io/rally-frontier/)** · [BLOOM PLAYGROUND](https://byh-playground.github.io/bloom-world/playground/)

## BLOOM Community 연동

[별빛 광장](https://byh-playground.github.io/bloom-community/)에서 대포가 달린 쌀콩팡 요새를 누르면 입장합니다. 혼자 들어가면 캠페인·AI 대전·온라인 대전 중 하나를 선택합니다. 캠페인은 기존 기기의 진행 기록을 사용하고 온라인 대전은 기존 공개 매칭을 사용합니다.

손잡은 두 명이 함께 들어가면 준비 장판이 나타납니다. 둘 다 준비하면 서로 대전합니다. 광장 서버는 이 두 자리 사이에서만 연결 신호를 전달합니다. 실제 대전은 기존 GameKit WebRTC와 경기 로직을 사용하며 연결 실패 시 공개 대전으로 넘어가지 않습니다. 결과 화면의 **대기방으로**를 누르면 각자 같은 방에 돌아갑니다. 3명 이상은 입장할 수 없습니다.

- **쇼케이스**에서는 기존 타이틀 전투가 반복됩니다. 시연 문서는 계정 저장 기록을 열거나 대전 상대를 찾지 않으며, 패널을 닫으면 시연 화면과 자원을 정리합니다.
- `src/entry.js`는 SDK v3의 `bootCommunityGame`으로 독립 실행과 대기방 입장을 구분합니다. 두 명이 입장할 때는 `connection.duel()`이 지정한 역할과 방, 신호 전달자를 기존 대전 경로에 연결합니다. 건물에 접근하면 `index.html`의 `data-community-entry` 링크로 게임 모듈을 미리 받습니다. 게임 장판을 선택하거나 함께 준비를 마치면 SDK가 같은 링크의 모듈을 실행합니다.
- `community/hd.json`은 인원별 장판을 선언합니다. `node scripts/build-community.mjs`로 건물과 경기장 그래픽을 다시 만듭니다. `npm ci` 후 `npm run build`를 실행하면 `scripts/browser.lock.json`으로 고정한 GameKit 빌드 도구가 `_site`의 진입 모듈과 세션 Worker를 묶고 사전 로딩 주소와 파일 무결성을 검사합니다. 세션 판정은 기존 Worker에서 실행합니다.

## 플레이 화면

![쌀콩팡 실제 플레이](docs/media/gameplay.gif)

## 주요 특징

- 대포를 이용한 병력 투입과 덱 편성
- 식량·기름 거점 건설과 점령
- 병력 투입과 진영 공통 사거리 강화의 전략적 선택
- 캠페인·AI 대전·친구 대전과 경기 리플레이

## 플레이 방법

병종 카드를 선택하고 전장을 눌렀다 떼어 병력을 발사합니다. 거점을 확보해 자원을 모으고 상대 진영을 공략합니다. 조작과 병종 설명은 인게임 도움말에서 확인할 수 있습니다.

PC와 모바일의 웹 브라우저에서 실행합니다. 온라인 대전에는 인터넷 연결이 필요합니다.

## 로컬 실행

저장소 루트에서 다음 명령을 실행합니다.

```sh
python -m http.server 8000
```

브라우저에서 `http://localhost:8000/`을 엽니다. 게임은 별도 번들 없이 원본 HTML과 모듈을 HTTP 서버에서 읽습니다.

## 관련 문서

- [병종 원본](src/units/)
- [GameKit 고정 의존성](gamekit.lock.json)
- [개발 지침](AGENTS.md)
- [이전 README 기록](docs/readme-archive.md)
- [공통 개발 규칙](https://github.com/byh-playground/bloom-reference)

로컬 배포물은 `npm ci && npm run build`로 준비한 `_site/`를 HTTP로 실행한다. 쌀콩팡은 같은 GameKit 런타임에서 싱글·AI·멀티를 처리한다. 일반 Pages에서는 Transferable Worker, 교차 출처 격리가 있는 환경에서는 SAB Worker를 사용한다.
