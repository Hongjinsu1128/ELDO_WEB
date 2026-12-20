# D1–D10 Approved Reconciliation Decisions

- Decision date: 2026-12-21
- Approved by the user in the project conversation on 2026-12-21.
- Implementation branch: `feat/d1-d10-approved-reconciliation`
- Scope: reconcile the Unity reference audit with the active ELDO_WEB runtime. `src/core` remains the sole authority for live web rules; `unity-rule-reference/` remains read-only evidence.
- This approval releases the general runtime-development pause. It does not approve active-save replacement, destructive schema migration, or production deployment; those remain behind the separately documented G4/manual-QA gate.

## Approved decisions

| ID | Approved decision | Implementation boundary |
|---|---|---|
| D1 | Runtime/gameplay development is resumed. | Implement the approved reconciliation scope on feature branches. Do not interpret this as G4 or production-release approval. |
| D2 | The market is an exchange/transport facility, never a gold-production building. Gold income comes from settlement population and lord-castle level. | New runtime economy must not generate gold from legacy `trading_post` levels. Existing v3 saves are read compatibly: legacy trading-post levels are retained as inert legacy data until an explicit save migration; no automatic destructive conversion. Add market exchange with the audited lot prices and per-level lot cap, subject to centralized balance configuration. |
| D3 | Keep ELDO_WEB's elapsed-game-seconds clock and 1×/5×/20× speeds. | Convert Unity campaign work hours to the existing web clock: 1 campaign work hour = 60 real seconds at 1×. Do not introduce a second clock or server-time model. |
| D4 | Keep the CORE SPEC coronation threshold of 1,200 prestige and target the capture reward to a practical eight-successful-capture pacing. | Set 150 prestige per successful settlement capture (8 × 150 = 1,200). Award only once after a successful ownership change; failed attacks, raids, and repeated recaptures by the same owner award none. Keep other coronation requirements unchanged. |
| D5 | Keep the four currently persisted live unit IDs during the compatibility phase. | Do not reinterpret or silently rename v3 unit keys. Map the four legacy types explicitly in adapters and tests. Enable the five-unit C1 roster only through the separately gated Combat V2 release path. |
| D6 | Preserve GameState/save schema v3 and existing save export/import compatibility. | Model settlement-local state through a deterministic, read-only/in-memory projection while v3 remains active. Legacy faction-wide facilities, queues, and inventories are attributed to the capital only; do not fabricate local data for other settlements. Any v4 persistence requires the G4/manual-QA gate. |
| D7 | C1 v0.4 / CORE SPEC option B is the target combat model. | Continue isolated implementation, exact tests, adapters, replay and parity work. Do not activate live GameState consumers or replace active saves before G4/manual QA. No legacy Unity combat formula is copied over the approved C1 model. |
| D8 | Each settlement has one simultaneous construction slot. | Recruitment queues remain independent. Until settlement-local persistence is available, preserve the existing v3 capital queue as a single active construction slot; reject a second concurrent construction request rather than silently serializing it. Do not apply a global one-building queue across all settlements once settlement-local state is available. |
| D9 | Vassal acceptance includes the Unity war-pressure term as a capped additive score component. | Use the audited cap and deterministic war-pressure input; add golden vectors for no-war, low-pressure, capped-pressure and both sides' identical inputs. Preserve the existing 100-point acceptance threshold and all already-matching score components. |
| D10 | The existing-overlord penalty is based on whether the current overlord has higher prestige than the proposed new overlord. | Apply −20 when the current overlord's prestige is higher; otherwise −40. Resolve ties as −40. Add deterministic tests for higher, lower and equal prestige. |

## Cross-cutting invariants

1. Player and AI use the same validated command path and the same game rules.
2. The settlement is the unit of economy, construction, recruitment and garrison ownership as the model is introduced; no faction-wide field-army or supply-line system is reintroduced.
3. Food remains an economic resource and troop upkeep input. No field-ration or supply-line penalties.
4. All tunable values live in versioned balance settings; foundational rules remain separate.
5. Same seed plus same command sequence remains deterministic.
6. Existing v3 save payloads and the legacy Godot project remain preserved.
7. No merge to `main`, active-save cutover, or production deployment is implied by this decision record.

## Execution order

1. Correct stale authority/pause documentation and make this decision register canonical.
2. Implement D2/D3/D4/D8 in the web Core with compatibility and exact regression tests.
3. Implement D6 settlement-local projection and command routing without changing schema v3.
4. Implement D9/D10 diplomacy parity with deterministic golden tests.
5. Continue D5/D7 combat adapters and C1 exact-match QA while keeping activation behind G4.
6. Run the full CI suite, review all PR dependencies, and report manual QA/G4 items separately.
