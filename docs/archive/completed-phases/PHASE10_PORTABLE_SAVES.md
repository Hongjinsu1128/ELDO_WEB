# Phase 10 — Portable Save Management

## 목적
브라우저 IndexedDB 자동 저장을 유지하면서, 사용자가 별도 파일로 저장을 백업하고 다른 브라우저/기기에서 복원할 수 있게 한다.

## 구현
- Core의 기존 exportGameState / importGameState를 공개 진입점으로 노출한다.
- Runtime에 검증된 현재 상태 내보내기와 파일 내용 가져오기를 제공한다.
- 가져오기 순서: 포맷/스키마/교차 참조 검증 → 기존 저장 어댑터에 영속화 → 성공한 경우에만 현재 Runtime 상태 교체.
- 가져오기 실패 시 현재 게임과 저장본을 바꾸지 않는다.
- 가져온 게임은 1x·일시정지 상태로 연다.
- HUD에 JSON 내보내기/가져오기 조작을 추가한다.

## 호환성 및 안전성
- GameState schema v3 유지.
- 기존 IndexedDB 키/포맷/자동 저장 흐름 유지.
- v1/v2 마이그레이션은 기존 Core import 경로를 사용한다.
- 파일을 적용하기 전에 window.confirm으로 현재 세션 교체를 확인한다.
- 파일 검증 또는 저장이 실패하면 현재 게임을 유지한다.

## 검증
- 동일 상태 export/import 왕복
- 진행된 게임 시간과 상태 보존
- 빈 파일, 잘못된 JSON, 잘못된 포맷, 미지원 버전, 무결성 위반 거부
- 전용 GitHub Actions workflow에서 테스트 및 TypeScript/프로덕션 빌드 실행

## 완료 기록
- 구현 브랜치: feat/phase-10-portable-saves
- 완료 여부는 PR CI 및 main 병합 SHA 확인 후 기록.


## 완료 결과
- PR #40 병합: https://github.com/Hongjinsu1128/first/pull/40
- main 병합 SHA: 7658a2e976facfb63c2c69741ea94f2abfc33005
- CI: TypeScript, Build, Phase 9 State Integrity, Phase 10 Portable Save Validation, Phase 8.1 Chronicle, Phase 4.2 AI Regression, Runtime Browser Smoke, T8 Battle Arrival E2E 모두 통과.
- 브라우저 스모크에서 JSON 다운로드 후 동일 파일 가져오기와 일시정지 복원 확인.
