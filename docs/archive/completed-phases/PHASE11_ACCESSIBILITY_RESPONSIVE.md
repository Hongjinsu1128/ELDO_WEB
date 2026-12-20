# Phase 11 — Accessibility & Responsive UX

## 목적
마우스와 넓은 데스크톱 화면에 치우친 기존 HUD를 키보드·터치·좁은 화면에서도 사용할 수 있도록 개선한다. 게임 규칙과 저장 데이터는 변경하지 않는다.

## 작업
- [x] 11.1 Pixi 대륙 지도 캔버스를 키보드 포커스 가능하게 하고 방향키/Home/End로 타일을 선택한다.
- [x] 11.2 지도 캔버스에 application 역할, 사용법 레이블, 키보드 단축키 설명을 제공한다.
- [x] 11.3 자원/시간 제어 그룹과 지도 영역에 의미 있는 접근성 레이블을 추가한다.
- [x] 11.4 키보드 포커스 표시, 터치 지도 제스처, reduced-motion 설정을 지원한다.
- [x] 11.5 760px 이하 모바일 HUD를 재배치하고 탭 메뉴를 가로 스크롤 가능하게 한다. 420px 이하에서 자원/시간/버튼을 압축한다.
- [x] 11.6 브라우저 스모크에 지도 키보드 선택과 모바일/태블릿 뷰포트 검사를 추가한다.

## 설계 경계
- Core 게임 규칙, 월드 시드, GameState schema, 저장 데이터는 변경하지 않는다.
- 지도 선택은 기존 UiStore의 selectedId를 사용한다.
- 키보드 지도 조작은 캔버스에 포커스가 있을 때만 처리한다.
- 작은 화면은 기존 HUD 구조를 유지하며, UI를 숨기거나 게임 기능을 제거하지 않는다.

## 검증
- TypeScript 및 프로덕션 빌드
- Phase 9 상태 무결성, Phase 10 portable save, Phase 8.1 Chronicle, Phase 4.2 AI regression
- Runtime Browser Smoke: 새 게임, 지도 키보드 이동, 기존 HUD 조작, JSON 백업/복원, 390×844 모바일 및 768×1024 태블릿 뷰포트
- T8 Battle Arrival E2E

## 완료 기록
PR 및 main 병합 SHA는 검증 완료 후 기록한다.


## 완료 기록
- PR #42 병합: https://github.com/Hongjinsu1128/first/pull/42
- main SHA: 0a1403b7fd7dd58f552bef29d51b48305e43f051
- CI 8개 통과: TypeScript, Build, Phase 9 State Integrity, Phase 10 Portable Save, Phase 8.1 Chronicle, Phase 4.2 AI Regression, Runtime Browser Smoke, T8 Battle Arrival E2E.
- 브라우저에서 키보드 지도 이동과 390×844 모바일 / 768×1024 태블릿 레이아웃 확인.
