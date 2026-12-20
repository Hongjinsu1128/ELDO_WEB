# T8 Core 결과 보고 API 구현

## 승인 및 범위
사용자가 `docs/T8_CORE_RESULT_API_PROPOSAL.md` 설계를 승인하여 구현했습니다. 이 변경은 T8에 필요한 Core 결과 전달과 20x Runtime 자동 일시정지/알림에 한정됩니다.

## 구현 내용
- `src/core/api.ts`: 성공 `CommandResult`에 선택적 `report.events`를 추가하고 `BattleResolvedEvent` 타입을 공개했습니다.
- `src/core/simulation.ts`: 해결된 전투 결과에 공격 세력 ID와 방어 세력 ID를 포함합니다. 중립 마을/유적 수호군은 `defenderFactionId: null`입니다.
- `src/core/store.ts`: 각 `AdvanceTick` 하위 스텝에서 전투 이벤트를 순서대로 수집합니다. 이벤트가 없으면 기존 `{ ok: true }` 응답을 유지합니다. 다른 명령과 실패 응답은 변경하지 않습니다.
- `src/app/runtime/runtime.ts`: 20x 자동 진행 중 전투 보고가 반환되면 즉시 Runtime을 pause 상태로 바꾸고 모든 이벤트를 알림 상태에 전달합니다.
- `src/ui/hud/TopBar.tsx`: 자동 정지 알림과 전투별 영토/승패/점령 결과를 표시하고 알림 닫기를 제공합니다.
- 저장 데이터 및 저장 스키마는 변경하지 않았습니다.

## 검증 범위
- CI의 TypeScript Check 및 Build and Production Validation 결과를 PR에서 확인합니다.
- 기존 Chromium smoke test는 기본 시간 진행/정지/배속/저장 복원을 검증하지만, 전투 보고 이벤트를 유발하는 테스트 시나리오는 아직 포함하지 않습니다. 실제 20x 전투 도착 자동정지의 브라우저 E2E 검증은 후속 보강 대상입니다.

## 계약상 동작
- 실제 전투가 해결된 경우만 이벤트로 보고합니다. 중립 영토 도착 중 전투가 해결된 경우도 포함합니다.
- 한 `AdvanceTick` 안의 이벤트는 시뮬레이션 하위 스텝 및 행군 처리 순서로 반환합니다.
- Runtime 자동 일시정지는 20x에서만 적용합니다. 1x/5x는 보고 API가 이벤트를 반환하더라도 T8 자동 정지 정책을 적용하지 않습니다.
- Core는 알림 UI나 pause 상태를 직접 관리하지 않습니다.
