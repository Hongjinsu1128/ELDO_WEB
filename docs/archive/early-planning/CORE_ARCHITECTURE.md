# ELDORIA Web — Core 아키텍처 (규칙 Core 기준, v1.0)

- 기준 코드: `integration/T-015-rules-core-store` (6fc3d75) + T-016A 변경
- 기준 결정: T-011 A~F, 규칙 Core 정본화(옵션 2)
- 얇은 Core(`GameState = { tick }`, T-014 계보)는 대체되었으며 참조용으로만 보존한다.
- 표기: ✅ 구현됨(코드 확인) / ❓ 미결정 / ⚠ 확인 필요 / 🧪 임시값

## 1. 계층과 책임 경계

| 계층 | 위치 | 책임 |
|---|---|---|
| Core (규칙 + Store + 포트) | `src/core/` | 순수 TypeScript. React/Pixi/DOM/브라우저 API 비의존 |
| Runtime | `src/app/runtime/` | 조립, 시드 생성, 시간 프레임 공급, 일시정지·배속 |
| IndexedDB 어댑터 | `src/infrastructure/persistence/indexeddb/` | Core `SaveAdapter` 포트 구현 |
| UI 표현 상태 | `src/ui-state/` | 선택·패널·일시정지 등 표현/실행 상태 |
| 렌더링 / HUD | `src/rendering/pixi/`, `src/ui/` | `src/core/index.ts`만 통해 Core 접근 |

의존 방향은 `UI/Pixi/Runtime → core/index.ts`다. Core는 상위 계층을 import하지 않는다.

## 2. Core 모듈 지도

| 파일 | 역할 |
|---|---|
| `index.ts` | 유일한 외부 진입점 |
| `api.ts` | Command/Store/저장 포트 계약 타입 |
| `store.ts` | `createGameStore`, 명령 검증·실행·구독 |
| `newGame.ts` | 시드 기반 `createInitialState` |
| `persistence.ts` | `loadGame` / `saveGame`, 저장 봉투는 내부 비공개 |
| `simulation.ts` | 한 시뮬레이션 스텝의 규칙 순서 |
| `timeStep.ts` | AdvanceTick 속도 검증, 최대 진행량, 스텝 분할 |
| `economy.ts`, `queues.ts` | 자원·생산·건설/훈련 |
| `march.ts`, `combat.ts`, `legacy.ts` | 행군·전투·점령·유산 |
| `kingdom.ts`, `aiFactions.ts` | 즉위·AI·봉신·조공·합동 공격 |
| `worldGen.ts`, `storage.ts`, `constants.ts`, `types.ts` | 월드 생성·상태·검증·공통 정의 |

규칙 함수는 Core 상태를 입력받아 새 상태를 반환한다. Store가 결과 상태를 검증하고 스냅샷을 교체한다.

## 3. 공개 API와 명령

공개 진입점은 `src/core/index.ts`다. 주요 타입은 `Command`, `CommandResult`, `GameState`, `GameStore`, `SaveAdapter`, `LoadResult`, `SaveResult`다.

현재 명령:
- `AdvanceTick { dtSeconds, speed? }`
- `Coronate { factionId }`
- `EstablishVassalage { overlordFactionId, vassalFactionId }`
- `RequestJointAttack { overlordFactionId, targetTerritoryId }`

건설·훈련·행군 파견 등은 아직 Store Command로 노출되지 않았다. Phase 5 UI에서 필요해질 때 공개 API 변경으로 추가해야 한다. `GameEvent`와 `revision`은 도입하지 않았다.

## 4. 시간 진행 (T-016A)

- 게임 시간은 `dtSeconds × speed`이며 허용 배속은 1x·5x·20x.
- `AdvanceTick` 입력은 양의 유한수 `dtSeconds`와 허용된 배속이어야 한다.
- 한 명령은 최대 86,400게임초(1게임일)까지 허용한다.
- Core는 계산된 게임 시간을 최대 60게임초 이하의 하위 스텝으로 나누어 `tickSimulation`을 호출한다. 배속은 게임초에 반영한 뒤 각 하위 호출에는 1x를 전달한다.
- Store는 모든 하위 스텝이 끝난 뒤 최종 상태를 한 번 검증·반영하고 구독자에게 최대 한 번 알린다.
- 60초는 고정 격자가 아니라 하위 호출의 **최대 길이**다. 프레임 단위 입력은 더 작은 나머지 스텝이 될 수 있어 호출 단위에 따른 극미한 차이는 남는다.
- Core는 시계·난수를 읽지 않는다. Runtime이 실제 경과 시간, 프레임당 5초 클램프, 일시정지·배속을 공급해야 한다. 이 Runtime 프레임 루프와 UI 컨트롤은 아직 구현되지 않았다.
- T8(20배속 전투 도착 시 자동 정지·알림)은 사용자 의사가 기록되어 있으나 전달 메커니즘(`CommandResult.report`)은 별도 승인 대기다.

## 5. Store 계약과 주의점

- 변경 없는 상태는 같은 snapshot 참조를 유지한다.
- 구독 알림은 새 snapshot 반영 뒤 동기 실행하며 unsubscribe는 중복 호출해도 안전하다.
- listener 내부에서 dispatch하는 것은 금지된다.
- listener 예외가 발생해도 나머지 listener를 호출한 뒤 첫 예외를 다시 던진다. 이때 상태 변경은 이미 커밋된 상태이므로 호출자는 예외를 명령 거부로 오인하면 안 된다.
- snapshot은 얕게 동결한다. 깊은 동결은 미결정이다.
- 초기 상태가 유효하지 않으면 Store 생성이 실패한다.

## 6. 저장과 새 게임

- `SaveAdapter`는 문자열 데이터 read/write/clear 포트이며 저장 봉투 해석은 Core 내부다.
- Load 결과: `loaded`, `not_found`, `corrupt`, `unsupported_version`, `storage_unavailable`.
- Save 결과: `saved`, `failed`.
- 현재 스키마는 v1이며 이전 버전 마이그레이션은 아직 없다.
- `createInitialState({ seed })`는 시드 기반 월드와 초기 세력 상태를 만든다. 시작 자원 500/300/200/300/100은 임시값이다.

## 7. 미결정·미완 사항

1. Runtime 프레임 루프, 5초 클램프, pause/1x·5x·20x UI.
2. T8 전투 report 전달 방식.
3. 봉신 편입 자격 조건.
4. 인접 영토·경유점·보급 경유 모델.
5. 안정적인 Command 거부 코드.
6. 자동 테스트 러너 도입(신규 의존성 승인 필요).
7. 지도 read model과 Phase 5 Command.
8. AI/전투 이벤트를 UI에 전달할지 여부.
9. 세계 생성 옵션 저장 및 snapshot 깊은 동결.

임시 밸런스 값(시작 자원, 조공, 합동 공격 비율, 즉위 점수/비용, 수비대·전투 수치)은 플레이테스트 전 확정값으로 취급하지 않는다.

## 8. 검증 범위

업로드된 T-016 자료에는 T-016A의 `tsc`, `npm run build`, 임시 스크립트 검증 PASS가 기록되어 있다. 이 PM 세션에서는 해당 명령을 재실행하지 않았으며, PR CI 결과로 별도 확인한다. 자동 테스트 러너와 브라우저 Runtime 검증은 아직 없다.
