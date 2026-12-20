# Phase 12 — Battle Orders & Tactical Combat

## Compatibility assessment

The project currently has a working single-order march and battle loop:
- Core DispatchMarch moves a selected force along a deterministic path.
- Arrival combat uses the existing provisional combat engine in src/core/combat.ts.
- The engine currently resolves a battle, applies losses, handles plunder, and allows conquest when the attacker wins.
- The chronicle already records total attacker and defender losses.

The CORE SPEC battle-order section describes five distinct orders (raid, skirmish, assault, reinforce, vassal_strike) and a different combat model. The specification's included engine uses five unit kinds (spearman, archer, cavalry, ram, catapult) and four terrain kinds (plains, highland, forest, snow).

Current web Core instead uses four unit kinds (spearman, archer, heavy_cavalry, siege_engine), eight terrain kinds, provisional attack/defense values, and no per-territory loyalty or target-building damage state. Reinforce additionally requires friendly garrison composition and food upkeep attribution that the current territory model does not represent.

These are structural and ruleset mismatches, not merely missing UI controls. Translating the five commands into current structures would silently invent mappings and could change existing battle/save semantics. Therefore the new command engine, loyalty, siege/building damage, and reinforcement mechanics are deferred for joint design review after Phase 15, as authorized.

## Safe Phase 12 implementation

- Expose total attacker/defender casualties in BattleResolvedEvent.
- Carry casualty totals from the actual BattleReport through simulation and Core command results.
- Display casualty totals in immediate battle alerts and the battle history panel.
- Keep chronicle casualty totals consistent with runtime notifications.
- Add deterministic regression coverage and a dedicated CI workflow.

## Explicitly deferred

- The five command modes and their separate resolution rules.
- Mapping legacy CORE SPEC unit/terrain types to the current web game.
- Loyalty, target-building durability, siege damage, and reinforcement garrisons.
- Any combat, movement, upkeep, or balance number changes.

## Completion criteria

Safe battle-report transparency and regression tests pass without altering the current combat formula or GameState schema. Deferred mechanics remain clearly identified as not implemented.


## 완료 기록
- PR #44 병합: https://github.com/Hongjinsu1128/first/pull/44
- main SHA: dccc006358875ca2170de975295cc7903446c48d
- CI 9개 통과: Phase 12 Battle Report Validation 포함 기존 8개 검증 모두 통과.
- 전투 알림/전투 이력에 실제 공격군·방어군 손실 합계를 표시.
- CORE SPEC의 다섯 출병 명령은 현재 Core의 병종/지형/충성도/거점 주둔 모델과 충돌하여 구현 보류. 밸런스 수치 및 GameState schema는 변경하지 않음.
