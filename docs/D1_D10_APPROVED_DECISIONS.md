# D1–D10 Approved Reconciliation Decisions

- Decision date: 2026-12-21
- Implementation branch: `feat/d1-d10-approved-reconciliation`
- Scope: active ELDO_WEB runtime. `src/core` is the sole authority for live web rules; `unity-rule-reference/` is read-only evidence.
- Runtime development is active. On 2026-12-21 the user explicitly authorized immediate Combat V2 activation and confirmed there are no production save files that need preservation. Do not hold runtime integration behind G4/manual-save-preservation gates.

## Approved decisions

| ID | Approved decision | Implementation boundary |
|---|---|---|
| D1 | Runtime/gameplay development is resumed. | Continue implementation on the feature branch. |
| D2 | Market is exchange/transport only, never gold production. Gold income comes from settlement population and lord-castle level. | No gold production from legacy `trading_post`; implement exchange with audited lot prices and per-level cap in versioned balance settings. |
| D3 | Keep ELDO_WEB elapsed-game-seconds clock and 1×/5×/20× speeds. | 1 campaign work hour = 60 real seconds at 1×. No server-time model. |
| D4 | Coronation threshold remains 1,200 prestige, with 150 prestige per successful settlement capture. | Award once after successful ownership change; no reward for failed attacks, raids or repeated recaptures by the same owner. |
| D5 | Adopt the five-unit C1 Combat V2 roster as the live unit roster: spearman, archer, cavalry, ram, catapult. | Remove the old four-unit roster from active gameplay. There are no live saves requiring automatic `heavy_cavalry` or generic `siege_engine` conversion. |
| D6 | Move active runtime persistence to the Combat V2 settlement-local model. | Add the V2 combat world and settlement-local garrisons/buildings/loyalty to the active save model. No v3 live-save migration is required because the user confirmed there are no saves to preserve. |
| D7 | C1 v0.4 / CORE SPEC option B is the live combat model. | Connect V2 resolver, settlement, replay, battle report, chronicle and AI consumers to the real simulation arrival path. Retire V1 battle calculations from active gameplay. |
| D8 | Each settlement has one simultaneous construction slot. | Recruitment remains independent. Construction and recruitment state are settlement-local. |
| D9 | Vassal acceptance includes capped additive war-pressure. | Derive pressure deterministically; cap at 50; preserve 100-point acceptance threshold and other matching score terms. |
| D10 | Existing-overlord penalty depends on prestige comparison. | −20 when current overlord prestige is higher than proposed; otherwise −40, including ties. |

## Cross-cutting invariants

1. Player and AI use the same validated command path and the same rules.
2. Settlement is the unit of economy, construction, recruitment and garrison ownership.
3. No faction-wide field army, field-ration or supply-line mechanics.
4. Food remains an economic resource and troop-upkeep input.
5. All tunable values live in versioned balance settings; immutable rules remain separate.
6. Same seed plus same command sequence remains deterministic.
7. Preserve the separate legacy Godot project. No production deployment is implied.

## Combat V2 activation acceptance criteria

- New games initialize the V2 combat world and the five canonical unit types.
- Every settlement persists its own garrison, buildings, wall, loyalty, terrain and capture-protection state.
- March orders reserve/debit units from their origin settlement and arrive as V2 combat stacks.
- Hostile arrival resolves through `resolveCombat` and `applyCombatResult`; no active call to V1 `resolveBattle` / `resolveMarchBattle`.
- RAID, SKIRMISH and ASSAULT have distinct documented outcomes; neutral settlement capture also uses the V2 command semantics.
- Player and AI use identical order validation and dispatch.
- Combat result, report, chronicle and replay hashes are produced from the same canonical V2 result.
- Automated tests cover deterministic replay, idempotent settlement, casualty conservation, resource debit/credit, wall/building damage, loyalty/capture, and player/AI parity.

## Execution order

1. Replace active four-unit types with the five-unit V2 roster and update recruitment, movement, upkeep and UI.
2. Make the V2 combat world a first-class part of new-game state and save validation.
3. Route all hostile arrivals, including neutral targets, through V2 snapshot/resolver/settlement.
4. Connect V2 battle reports, chronicle, replay and AI outcomes to live consumers.
5. Remove obsolete V1 combat callsites and update tests/fixtures.
6. Continue AI economy/building/recruitment parity, settlement-local queues and market/upkeep work.
7. Run full CI and browser smoke tests; report any manual visual QA separately.
