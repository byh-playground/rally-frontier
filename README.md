# 쌀콩팡! · Rice, Beans & Boom!

곡식과 씨앗 병력을 대포로 투입해 거점을 건설하고 점령하는 실시간 전략 게임입니다. 병종의 특성과 지형, 자원 운영을 조합해 상대 본진을 공략합니다.

**[바로 플레이](https://byh-playground.github.io/rally-frontier/)** · [BLOOM PLAYGROUND](https://byh-playground.github.io/bloom-world/playground/)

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
