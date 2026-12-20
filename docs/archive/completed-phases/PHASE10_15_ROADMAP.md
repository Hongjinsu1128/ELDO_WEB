# Phase 10–15 Development Plan

> 기준: main의 Phase 9 완료 상태. 각 Phase는 독립 PR과 검증을 거쳐 순서대로 진행한다.
> 원칙: 승인되지 않은 세계 구조·전투/경제 수치·세이브 파괴 변경은 하지 않는다. 안전한 독립 작업이 막히면 해당 작업만 보류하고 다음 작업을 진행한다.

## Phase 10 — Portable Save Management (저장 파일 백업·복원)
**목표:** IndexedDB 자동 저장 외에 사용자가 저장 파일을 직접 내보내고 가져올 수 있게 한다.
- 10.1 Core의 기존 JSON 저장 포맷을 공개 API로 연결한다.
- 10.2 Runtime에서 파일 내보내기/가져오기를 제공하고, 가져오기 전에 전체 상태·버전을 검증한다.
- 10.3 유효한 파일을 영속 저장한 뒤에만 현재 세션에 적용한다. 실패 시 현재 게임과 기존 저장본을 유지한다.
- 10.4 가져온 게임은 일시정지 상태로 열어 사용자가 확인할 수 있게 한다.
- 10.5 왕복·진행 상태·손상 파일·미지원 버전 회귀 테스트와 CI를 추가한다.
완료 기준: 파일 내보내기/가져오기와 손상 파일 거부가 검증되고, GameState schema v3 및 기존 IndexedDB 저장 포맷을 유지한다.

**완료 기록:** PR #40 병합, main SHA `7658a2e976facfb63c2c69741ea94f2abfc33005`. 필수 CI 8개 통과.

## Phase 11 — Accessibility & Responsive UX (접근성·반응형 UX)
상세 설계: `docs/PHASE11_ACCESSIBILITY_RESPONSIVE.md`
**목표:** 데스크톱/태블릿/모바일에서 주요 HUD를 안정적으로 사용할 수 있도록 한다.
- 키보드 포커스·탭 순서·명확한 포커스 표시와 의미 있는 ARIA 레이블 정리
- 작은 화면에서 지도와 관리 패널 전환/스크롤이 겹치지 않도록 레이아웃 개선
- 색상만으로 상태를 구분하지 않도록 텍스트/아이콘 설명 보강
- 브라우저 스모크에 주요 뷰포트와 키보드 상호작용 검사 추가
완료 기준: 주요 게임 조작이 키보드로 가능하고, 주요 HUD가 좁은 화면에서 잘리지 않으며 브라우저 검증 통과.

**완료 기록:** PR #42 병합, main SHA `0a1403b7fd7dd58f552bef29d51b48305e43f051`. 필수 CI 8개 통과.

## Phase 12 — Battle Orders & Tactical Combat (전투 명령·전술 전투)
상세 호환성 분석: `docs/PHASE12_BATTLE_ORDERS.md`
**목표:** 현재 단일 출정 명령 중심 UI/코어 경로를 CORE SPEC의 raid/skirmish/assault/reinforce/vassal_strike 명령 체계와 일치시킨다.
- 명령 타입, 입력 검증, 전투 처리, 점령/약탈/지원 결과를 Core 소유로 통합
- CORE SPEC 수식과 코드의 차이를 추적하고, 이미 채택된 규칙만 적용
- 미결정 수치 또는 기존 저장 데이터와 충돌하는 부분은 변경하지 않고 별도 보류 기록
- 각 명령별 결정론·경계·세이브 호환성 회귀 테스트 추가
완료 기준: 승인된 명령 동작만 일관되게 실행되고, 보류 규칙이 구현된 것으로 오인되지 않는다.

**안전 범위 완료:** PR #44 병합, main SHA `dccc006358875ca2170de975295cc7903446c48d`. 전투 손실 보고·연대기 일관성 CI 통과. 다섯 출병 명령과 규칙/데이터 모델 변경은 Phase 15 이후 논의 대상으로 보류.

## Phase 13 — Diplomacy & Vassal Operations (외교·봉신 운영)
상세 설계: `docs/PHASE13_DIPLOMACY_VISIBILITY.md`
**목표:** 현재 구현된 위계·공납·불만도·독립/반란 기능을 플레이어가 이해하고 관리할 수 있도록 개선한다.
- 봉신 관계/권한/수락 가능성/공납 정책/불만도 원인을 명확히 표시
- 관계 수립·정책 변경·합동 공격·독립·반란의 결과 피드백 개선
- CORE SPEC에 없는 외교 행위나 수치, 새 조약 메커닉은 승인 없이 추가하지 않음
- 정치 상태 전이와 연대기 기록의 일관성 검증
완료 기준: 기존 정치 규칙의 조작·피드백·저장/로드가 일관되고 회귀 테스트 통과.

**완료 기록:** PR #46 병합, main SHA `905af440a3c70895f66a9c14c76c825d2a3777a4`. 필수 CI 10개 통과.

## Phase 14 — Strategic AI & Simulation Reliability (전략 AI·시뮬레이션 신뢰성)
상세 설계: `docs/PHASE14_AI_RELIABILITY.md`
**목표:** AI가 장기 게임에서 예측 가능하고 결정론적으로 행동하며 성능 병목을 일으키지 않도록 한다.
- AI 의사결정 우선순위 및 현재 구현 범위 문서화
- 동일 시드/동일 명령/동일 틱 입력의 재현성 회귀 강화
- AI 확장·교전·경제·봉신 상호작용의 통합 시나리오 테스트
- 대규모 틱/경로/연대기 데이터의 성능 측정 및 안전한 최적화
완료 기준: 전략 시나리오 회귀와 성능 기준이 CI에서 확인되고 기존 결과가 의도치 않게 바뀌지 않는다.

**완료 기록:** PR #48 병합, main SHA `906201c1401b06097f0508e8d2f22b5db7f633e7`. 필수 CI 11개 통과.

## Phase 15 — Release Readiness & Final Validation (출시 준비·최종 검증)
상세 산출물: `docs/PLAYER_GUIDE.md`, `docs/RELEASE_READINESS.md`
**목표:** 프로젝트를 일관된 빌드·테스트·문서·사용자 안내 상태로 마무리한다.
- 새 게임부터 패권 승리까지 주요 사용자 여정의 브라우저 E2E 검증
- 세이브 마이그레이션/백업 복원/손상 파일 보호 최종 점검
- 오류·로딩·저장 상태·승리 화면의 안내와 접근성 점검
- CI 안정성, 의존성/빌드 산출물, 성능 기준 및 알려진 제한 문서화
- Phase 10–15 결과와 모든 보류 항목을 한 곳에 정리
완료 기준: 필수 CI 통과, 운영 문서와 실제 main 일치, 알려진 문제/미결정 규칙 목록 제공.

## 순차 진행 정책
- 각 Phase는 구현 가능한 세부 작업부터 진행하며, 작업 단위 PR로 검증한다.
- 필수 CI 실패가 코드 결함이면 수정 후 재검증한다. 외부 환경/미결정 규칙/위험한 마이그레이션으로 막히면 해당 부분을 보류하고 나머지 독립 작업으로 이동한다.
- 사용자 승인 없이 기존 PR #1/#22, Godot 원본, 확정되지 않은 밸런스/세계 구조를 변경하지 않는다.
- Phase 15 종료 후 모든 보류 항목을 사용자와 함께 검토한다.


## Phase 10–15 완료 기록
- Phase 10: PR #40 — portable save export/import.
- Phase 11: PR #42 — keyboard accessibility and responsive HUD.
- Phase 12: PR #44 — battle casualty reports; five command modes deferred due to model/ruleset mismatch.
- Phase 13: PR #46 — diplomacy/vassal status and persistent history.
- Phase 14: PR #48 — AI status visibility and deterministic 60-tick long-run simulation.
- Phase 15: PR #50 — hegemony/victory/save release regression, player guide, release checklist.
- Phase 15 main SHA: `4a7da3086fc1ec8c8d423c0bd0e8f8352469c557`.
- PR #50 CI: 12/12 checks passed, including Phase 15 Release Readiness, TypeScript, production build, browser smoke, and T8 battle E2E.
- Manual release checklist remains unexecuted; automated CI is not a production deployment certification.
