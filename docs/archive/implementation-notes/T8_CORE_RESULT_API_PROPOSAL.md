# T8 Core 결과 보고 API 설계 제안

- 상태: **사용자 승인 대기 — 구현 금지**
- 대상: T-016A Core 시간 진행 계약 및 T-016B Runtime
- 기준 브랜치: `feat/T-016B-runtime-time-controls`
- 범위: 20x 배속 중 행군 도착으로 전투가 실제 해결되었을 때 Runtime이 자동 일시정지하고 알림을 표시할 수 있도록 Core 결과 전달 계약을 정의한다.
- 비범위: 전투 규칙/밸런스 변경, 전투 자체의 일시정지, 1x·5x 알림 정책 변경, UI 알림 디자인, Phase 5 지도·건설·훈련·행군 구현.

## 1. 현재 구조와 문제

- `GameStore.dispatch(command)`는 동기식 `CommandResult`를 반환한다.
- 현재 성공 결과는 `{ ok: true }`이며, `AdvanceTick` 내부에서는 여러 최대 60게임초 시뮬레이션 하위 스텝을 처리한 뒤 Store 상태를 한 번 커밋하고 구독자에게 한 번 알린다.
- `tickSimulation`은 이미 `resolvedBattles`를 반환하지만, `store.ts`가 이를 버리고 있어 Runtime은 전투 발생 여부를 알 수 없다.
- Core는 브라우저 시계/Runtime 상태를 알지 못하며, 이 경계를 유지해야 한다.

## 2. 제안 API

성공 결과에만 선택적 `report`를 추가한다. 기존 무사건 성공 결과 `{ ok: true }`와 모든 실패 결과는 그대로 유지한다.

```ts
export interface BattleResolvedEvent {
  readonly type: "battle_resolved";
  readonly marchId: string;
  readonly territoryId: string;
  readonly attackerFactionId: string;
  readonly defenderFactionId: string;
  readonly winner: "attacker" | "defender";
  readonly captured: boolean;
}

export type CoreEvent = BattleResolvedEvent;

export interface CommandReport {
  /** Events are ordered by simulation substep, then by march processing order. */
  readonly events: readonly CoreEvent[];
}

export type CommandResult =
  | { readonly ok: true; readonly report?: CommandReport }
  | {
      readonly ok: false;
      readonly reason: "invalid_command" | "invalid_state" | "rejected";
      readonly detail?: string;
    };
```

### 보고 생성 규칙

1. `AdvanceTick` 성공 시 각 하위 스텝의 `SimulationTickResult.resolvedBattles`를 순서대로 모은다.
2. 각 전투 결과를 `battle_resolved` 이벤트로 변환한다. `defenderFactionId`는 전투 해결 직전 대상 영토의 소유 세력 ID를 기록한다. 중립 마을/유적 수호군 전투처럼 방어 세력이 게임 세력 ID로 표현되지 않는 경우에는 현재 모델에서 별도 식별자를 제공하지 않으므로 **이벤트에 null을 허용**한다.
3. 이벤트가 하나 이상일 때만 `report`를 반환한다. 이벤트가 없으면 성공 결과는 기존과 같이 `{ ok: true }`다.
4. 다른 명령(`Coronate`, `EstablishVassalage`, `RequestJointAttack`)은 현재 계약대로 `{ ok: true }`만 반환한다.
5. 실패 결과에는 보고를 붙이지 않는다. Store 검증 실패 등으로 상태 커밋이 일어나지 않은 명령은 이벤트도 전달하지 않는다.
6. Core 이벤트는 전달용 불변 데이터이며 알림 표시/일시정지 동작을 실행하지 않는다.

> 타입 예시의 `defenderFactionId`는 위 규칙에 따라 `string | null`로 구현하는 것이 정확하다. 실제 구현 시 해당 nullable 타입을 적용한다.

## 3. Runtime 처리 계약

- Runtime은 자신이 발행한 `AdvanceTick`의 반환값을 즉시 검사한다.
- 현재 선택 배속이 **20x**이고 성공 결과의 `report.events`에 `battle_resolved`가 하나 이상 있으면:
  1. 자동 시간 진행을 즉시 pause 상태로 전환한다.
  2. 해당 보고의 모든 전투 이벤트를 전투 알림/연대기 입력으로 전달한다.
  3. 동일 `AdvanceTick`에서 전투가 여러 건 발생해도 일시정지는 한 번만 수행하고 모든 이벤트를 누락 없이 알린다.
- 1x/5x에서는 이 T8 자동 일시정지 정책을 적용하지 않는다.
- 사용자가 직접 호출한 다른 Core 명령이나 이미 pause 상태인 Runtime의 명령 실행에는 영향을 주지 않는다.
- Core가 이벤트를 보관하거나 재전송하지 않는다. Runtime은 반환값을 해당 dispatch 시점에 소비한다.

## 4. 순서·중복·원자성

- 이벤트 순서는 `AdvanceTick`의 시뮬레이션 하위 스텝 순서, 각 하위 스텝 내 행군 처리 순서를 따른다.
- 한 번 해결된 전투는 해당 명령의 보고에 정확히 한 번만 포함한다.
- Store는 모든 하위 스텝을 처리하고 최종 GameState 검증에 성공한 뒤 기존과 동일하게 한 번 커밋한다. 보고 생성은 커밋 결과와 함께 반환하며 별도의 Store 구독 이벤트를 추가하지 않는다.
- 보고는 저장 대상이 아니다. 저장 파일/스키마 버전은 변경하지 않는다.

## 5. 호환성 및 대안

- **권장: 선택적 `CommandResult.report` 반환 방식.** 기존 성공/실패 판별 코드와 Store 구독 계약을 유지하고, Runtime에서 동기적으로 결과를 소비할 수 있다.
- 별도 이벤트 버스/Store subscribe payload 방식은 구독 생명주기, 재진입, 중복 구독 및 이벤트 유실 정책을 추가로 정의해야 하므로 이번 범위에서는 채택하지 않는다.
- 모든 성공 결과에 빈 `report`를 강제하는 방식은 기존 `{ ok: true }` 결과와의 동등성 테스트/호출부 가정을 불필요하게 흔들 수 있어 채택하지 않는다.

## 6. 승인 요청 사항

아래 제안의 승인 여부를 결정해 주세요.

1. 성공 결과에 선택적 `report?: { events: readonly CoreEvent[] }`를 추가하는가?
2. 보고 이벤트는 실제 전투 해결만 포함하고, 중립 점령/정찰 등 비전투 도착은 포함하지 않는가?
3. 자동 일시정지는 기존 T8 결정대로 **20x에서만** 발동하고 5x에서는 발동하지 않는가?
4. 한 번의 `AdvanceTick`에서 다수 전투가 발생하면 첫 전투에서 pause하고 해당 명령의 전체 전투 이벤트를 한 번에 알리는가?
5. 중립 마을/유적의 수호군 전투에서 `defenderFactionId`는 `null`을 허용하는가?

**승인 전에는 `CommandResult`, `src/core/store.ts`, Runtime/UI 코드를 수정하지 않는다.** 승인 후 별도 구현 작업/PR에서 타입·Store·Runtime 연결과 테스트를 수행한다.

## 7. 승인 후 검증 기준

- 전투가 없는 `AdvanceTick` 결과는 정확히 `{ ok: true }`를 유지한다.
- 전투가 해결된 `AdvanceTick`은 모든 이벤트를 정확한 순서로 한 번씩 반환한다.
- 한 명령에서 여러 하위 스텝/여러 전투가 발생해도 이벤트가 누락/중복되지 않는다.
- 실패한 명령과 최종 상태 검증 실패는 보고를 반환하지 않고 상태를 커밋하지 않는다.
- 20x 전투 도착 시 Runtime이 자동 정지하고 전투 보고를 표시한다.
- 1x/5x에서는 T8 자동 정지가 발생하지 않는다.
- 기존 저장/불러오기, Store 구독 1회 커밋, pause 중 명령 허용 동작이 유지된다.
