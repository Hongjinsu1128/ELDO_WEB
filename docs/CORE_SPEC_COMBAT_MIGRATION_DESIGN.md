# CORE SPEC v1.0 Combat System — Migration & Integration Design (Draft)

Status: **C0 baseline approved (U1–U15). C1 formulas/migration remain design candidates; runtime implementation and save migration are not approved.**

Decision recorded: adopt the five-unit / five-command / four-combat-terrain model in `docs/eldoria_core_spec_v1.md` as the target combat ruleset. The approved C0 rule semantics are centralized in [`UNIFIED_COMBAT_RULEBOOK_DRAFT.md`](UNIFIED_COMBAT_RULEBOOK_DRAFT.md). C1 formula, parameter, migration, and resolver candidates are centralized in [`COMBAT_C1_FORMULA_TEST_DRAFT.md`](COMBAT_C1_FORMULA_TEST_DRAFT.md). This document is supporting evidence for source audit and migration planning; it does not override either canonical document. No source values or saves are silently changed.

## 1. Target ruleset

### 1.1 Unit roster

| Canonical ID | Korean name | ATK | DEF_INF | DEF_CAV | SPD | CARRY | FOOD |
|---|---|---:|---:|---:|---:|---:|---:|
| spearman | 창병 | 35 | 45 | 70 | 6 | 40 | 1 |
| archer | 궁수 | 60 | 35 | 20 | 6 | 25 | 1 |
| cavalry | 경기병 | 95 | 20 | 45 | 14 | 80 | 2 |
| ram | 공성추 | 30 | 20 | 20 | 4 | 0 | 2 |
| catapult | 투석기 | 55 | 10 | 10 | 3 | 0 | 3 |

The identifiers and values above are copied from CORE SPEC v1.0. No balancing changes are proposed here. The current `heavy_cavalry` and `siege_engine` identifiers must not be silently treated as equivalent to both new siege units.

### 1.2 Orders

| Order | Intended outcome | Combat cap / siege | Post-combat behavior |
|---|---|---|---|
| `raid` | Hit-and-run, prioritize loot | C1 command-specific loss formula; no siege | Proportional faction-resource loot by surviving carry capacity, then return |
| `skirmish` | Limited engagement, no conquest | Both sides take bounded losses (default cap 45%); partial siege only on valid engagement | Loyalty damage 0 by default; never capture; survivors return |
| `assault` | Full conquest attempt | Full engagement; siege only under the C1 command/result conditions | Apply loyalty reduction; capture only when attack wins, post-battle loyalty/resistance is 0, and explicit capture protection is false |
| `reinforce` | Join friendly/subject territory defense | Not a standalone call to `resolveCombat`; aggregate eligible garrisons before battle | Food upkeep charged to dispatching faction |
| `vassal_strike` | Overlord calls eligible vassals into a coordinated offensive | Full engagement; siege/loyalty effects follow the unified command contract | Vassal dispatch/refusal from policy and discontent; may reduce loyalty but cannot capture (C0 U6) |

### 1.3 Combat terrain

CORE SPEC terrain enum is `plains | highland | forest | snow`. Terrain combat modifiers are to be applied at battle resolution, not conflated with the four climate zones.

| Terrain | Cavalry attack | Defender power | March speed | Other |
|---|---:|---:|---:|---|
| plains | 1.12 | 1.00 | 1.00 | — |
| highland | 0.88 | 1.12 | 1.00 | — |
| forest | 1.00 | 1.00 | 1.00 | Archer attack 1.10; siege speed 0.88 |
| snow | 1.00 | 1.10 | 0.90 | — |

The current generated world has eight visual/world terrain values and four climate zones. Keep these as separate concepts. Introduce a pure, deterministic world-terrain → combat-terrain adapter with an exhaustive mapping and tests. The mapping must be approved before implementation; no implicit fallback is allowed.


### 1.0 Foundational laws vs. balance parameters

The design directive is to treat combat foundations like physical laws: balance patches may change coefficients, but must not arbitrarily change what the system fundamentally means. The project therefore separates **invariants (laws)** from **parameters (tunable values)**. A balance patch may change parameters only; changing an invariant requires a new ruleset version, design rationale, migration/replay review, and explicit approval.

#### Invariants — the laws of combat

1. **Determinism:** identical ruleset version, state snapshot, order, seed, and context produce identical results. Combat never reads wall-clock time, ambient randomness, UI state, or network state.
2. **One force, one owner:** every deployed unit belongs to exactly one faction throughout its lifecycle. Coalition forces retain contributor ownership; casualties, upkeep, returns, and Chronicle entries are charged to the actual owner.
3. **Conservation of units:** units move only through explicit states (garrison → march → battle survivors/losses → return/station). Units cannot be duplicated, silently deleted, or appear without recruitment, production, or migration provenance. Rounding remainders follow a documented deterministic rule.
4. **Command intent is binding:** each command has a distinct purpose and permitted outcome. Raid is loot-and-withdraw; skirmish is limited and never captures; assault is the direct conquest command; reinforce is defensive contribution and cannot itself conquer; vassal_strike is a coordinated subject-force operation. Balance patches cannot turn one command into another.
5. **Resolution stages are ordered:** validate → assemble attributable forces → derive environment → calculate combat → allocate casualties → apply siege/building effects → apply loyalty → determine capture/occupation → settle loot/upkeep → transition surviving units → append Chronicle. No stage is skipped or casually reordered.
6. **Environment is contextual, not identity:** climate zone, visual terrain, combat terrain, and political region are separate dimensions. World-to-combat terrain conversion is explicit and exhaustive; no implicit enum casts or climate/region conflation.
7. **Effects have explicit scope:** terrain, walls, garrison status, relics, and command effects enter through named modifiers with defined scope. No hidden hard-coded multipliers inside the resolver.
8. **State transitions are atomic and auditable:** one order/battle result is applied at most once. State mutation and Chronicle record describe the same before/after facts.
9. **Save compatibility is explicit:** ruleset/schema changes have versioned migrations. Missing information is never guessed into existence; unresolved legacy data is preserved or migration stops with a report.
10. **Balance-independent tests:** invariant tests (no duplication, ownership, command restrictions, deterministic replay, bounded losses, valid transitions) are separate from tests for current parameter values.

#### Tunable parameters — the coefficients of the laws

These may change in balance patches without redefining the combat system, provided their units, ranges, consumers, and version are explicit:
- Unit attributes: ATK, DEF_INF, DEF_CAV, SPD, CARRY, FOOD.
- Counter-effectiveness coefficients.
- Terrain and situational modifiers.
- Skirmish cap within the rule-defined 0.40–0.50 interval.
- Casualty coefficients, caps, rounding precision, and command-specific loss coefficients.
- Wall reduction, building damage, and loyalty-damage coefficients.
- Recruitment cost/time, upkeep rate, loot conversion, and movement-rate calibration.

Every parameter has one named source in a versioned ruleset table. The resolver consumes that table and does not duplicate numeric literals in formula branches. Parameters declare units (for example, tiles/hour, food/unit/hour, loyalty points) and valid ranges. A balance patch changes the parameter-set version, not the invariants.

#### Resolver contract

The engine calculates from a typed input snapshot and a versioned ruleset:
- Inputs: command, attacker/defender force by owner, combat terrain, wall/building state, loyalty, garrison context, and applicable modifiers.
- Outputs: per-owner/per-unit initial force, losses, survivors, winner/outcome, wall/building/loyalty deltas, capture eligibility/result, loot, upkeep liability, and next lifecycle state.
- The resolver is pure. It does not mutate GameState, consume resources, move units, or append Chronicle events.
- An application layer validates the snapshot, applies the output once, and records the exact result.

#### Rule vs. balance change policy

| Change | Classification | Required handling |
|---|---|---|
| Change cavalry ATK from 95 to 90 | Balance parameter | New parameter-set version + balance tests |
| Change forest cavalry modifier | Balance parameter | New parameter-set version + terrain tests |
| Change skirmish from non-capturing to capturing | Foundational law | New combat ruleset version + approval + migration/replay review |
| Allow raid to hold territory | Foundational law | New combat ruleset version + approval |
| Change coalition casualty attribution | Foundational law | New combat ruleset version + save/replay audit |
| Refactor formula while preserving declared semantics | Implementation refactor | Differential tests and deterministic replay |
| Change save representation only | Data schema | Versioned schema migration; preserve semantic state |

## 2. Combat engine architecture

Keep combat in pure TypeScript Core with no UI, browser, random, or network dependencies.

Recommended modules:
- `combatTypes.ts`: `MarchCommand`, canonical `UnitKind`, `UnitForce`, `TerrainType`, validated input/output contracts.
- `combatRules.ts`: immutable source tables (unit stats, counter matrix, terrain modifiers, constants).
- `combat.ts`: deterministic `resolveCombat(input)`; pure calculation only.
- `combatApplication.ts`: apply casualties, loot, wall/building damage, loyalty, territory ownership, and march state transitions.
- `reinforcement.ts`: gather eligible friendly/vassal garrisons, compute contribution and upkeep attribution before combat.
- `vassalStrike.ts`: check rank, vassal relations, policy dispatch rate, discontent refusal, and deterministic dispatch decisions.
- `combatTerrain.ts`: exhaustive world terrain adapter.

Separate calculation from state mutation. A combat result must be immutable and carry the exact input snapshot, per-unit losses/survivors, winner, wall reduction, building damage, loyalty delta, capture decision, loot, and contributing faction IDs. The application layer validates that the state still matches the battle snapshot before applying it (prevent double application or stale results).

## 3. Order lifecycle

### Raid
1. Validate hostile/neutral target and force.
2. Resolve using the CORE SPEC raid formula with siege effectiveness zero.
3. Apply casualties.
4. Calculate loot from surviving units' CARRY and available target resources; do not exceed either.
5. Add loot to march cargo and force return.
6. Record one battle + raid result Chronicle event.

### Skirmish
1. Resolve cap as clamp(configured cap, 0.40, 0.50), default 0.45.
2. Resolve partial casualties and partial siege exactly per source formula.
3. Apply loyalty reduction only if the source condition is met.
4. Never change territory owner, even if loyalty reaches zero.
5. Return survivors and record all applied effects.

### Assault
1. Resolve full engagement and siege effects.
2. Apply casualties, wall reduction, and building damage.
3. Apply loyalty delta; capture only if post-battle loyalty <= 0.
4. If captured, transfer territory and its surviving garrison/building state according to the approved occupation rule.
5. Record battle and capture events atomically.

### Reinforce
1. Target must be owned by the dispatching faction or a valid subject relationship.
2. Dispatching faction selects units; units leave its available garrison and travel to the target.
3. On arrival, merge into a defense force only for the duration of the battle/defense window.
4. Track contributor by faction and unit type so casualties are charged to the correct owner.
5. All field food upkeep is charged to the dispatching faction, not the territory owner.
6. After the defense window, surviving units return to their origin unless a separately authorized garrison-transfer action is used.
7. Reinforcement cannot attack or capture by itself.

The current march model assumes every march has an origin capital and automatically returns. Reinforcement requires a selected origin territory, target territory, and a durable arrival/departure state. This is a data-model change, not just a new order enum.

### Vassal strike
1. Caller must be `grand_lord` or `king` (CORE SPEC says grand lord and above).
2. Resolve each vassal's eligibility from persisted relation, policy, and discontent.
3. Determine dispatch/refusal using a deterministic, seed-derived roll keyed by game seed + tick + order ID + vassal ID; never use ambient randomness.
4. Aggregate only forces actually dispatched; preserve owner attribution for casualties and upkeep.
5. Resolve as a full-engagement battle.
6. Apply resulting Chronicle and diplomatic consequences per vassal.
7. Do not silently treat a vassal's troops as the overlord's permanent units.

## 4. Required state-model additions

The current schema v3 has faction-level units/buildings and territory owner/kind only. CORE SPEC combat needs per-territory state.

Proposed schema v4 fields (final field names may change during implementation):
- Territory: `loyalty: number` (0–100), `buildings: Partial<Record<BuildingType, number>>`, `garrison: UnitForce`, optional `siegeState` / occupation status.
- March: `command: MarchCommand`, `originTerritoryId`, `targetTerritoryId`, `orderId`, `contributingFactionIds` or contribution records, `phase` (travel / engaged / returning / stationed), plus current path and supply fields.
- Battle/Chronicle: command, terrain, per-unit initial/lost/surviving forces, wall reduction, building damage, loyalty before/after, captured, loot, and contributor attribution.
- Vassal order: stable order ID and deterministic resolution metadata to make replay/save/load identical.

Keep climate zone and combat terrain distinct. Do not overload `ClimateZone` as a battle terrain.

## 5. Save compatibility and migration

A direct in-place change from schema v3 to v4 is unsafe because:
- Existing saves have `heavy_cavalry`, while target rules use `cavalry`.
- Existing saves have one `siege_engine` count, while target rules split into `ram` and `catapult`.
- Existing territory records have no loyalty, local buildings, or garrison.
- Existing marches do not carry an order command or selected origin territory ID.

Migration plan:
1. Keep a read-only v3 parser and snapshot fixture corpus.
2. Add explicit v3→v4 migration function and report every conversion.
3. `heavy_cavalry` → `cavalry` is a direct identifier migration, but the stat/movement change must be surfaced because it changes behavior.
4. Do not split `siege_engine` into `ram` and `catapult` until a user-approved deterministic conversion rule is selected. Until then, preserve it in a legacy compatibility field or require a migration choice; never duplicate its quantity.
5. Never initialize missing territory-local loyalty/buildings/garrisons for an existing v3 save. New-world generation may use only a fully explicit, separately approved spawn table; missing entries fail generation.
6. Preserve resources, faction identities, ownership, legacy progress, relic effects, elapsed time, chronicle, and march routes.
7. Export a migration report and keep the original v3 file unchanged until the v4 save has passed validation.
8. Add round-trip, rollback, deterministic migration, and corrupted-save tests.

## 6. Current implementation sequence

The original C0–C6 sequence below this audit has been superseded by the staged plan in `COMBAT_IMPLEMENTATION_PLAN_DRAFT.md`. Use its I0–I8 stages as the only current implementation order.

- I0: freeze approved C0 and obtain explicit C1/implementation approval.
- I1–I3: types, Q arithmetic, pure resolver, exact-match golden tests.
- I4: atomic applier, reservations, idempotency, rollback.
- I5–I6: march/supply and player/AI/Chronicle/replay integration.
- I7: separately approved v3 migration and schema transition.
- I8: automated, browser, manual, performance and rollback verification.

C0 approval alone is not implementation authorization. No runtime implementation, GameState schema change, or save migration may begin until C1 is accepted and implementation is separately authorized.

## 7. Required regression coverage

- Table-driven tests for every order × terrain combination.
- Counter matrix coverage for every unit matchup.
- Empty/one-sided forces, zero defense, zero loyalty, maximum wall, zero building level, cap bounds, and rounding boundaries.
- Raid loot never exceeds survivor carry capacity or available resources.
- Skirmish never captures.
- Assault captures only at loyalty <= 0 after damage.
- Reinforcement losses and food upkeep charged to the correct contributor.
- Vassal strike rank gate, tribute-policy dispatch, discontent refusal, deterministic replay.
- No duplicate application of battle result.
- Chronicle and UI report exact per-unit and total casualties/effects.
- v3→v4 migration fixtures for old saves with no marches, outbound marches, returning marches, legacy units, relics, vassals, and victory state.
- Deterministic save/load/replay at each order lifecycle boundary.

## 8. Historical open decisions — superseded by C0/C1

The questions below were blocking in the original source audit. They are no longer active as written because the user approved the C0 decisions U1–U15 and the C1 document now contains detailed candidates. The canonical source of truth is the unified rulebook plus the C1 candidate; this supporting audit must not be used to reopen already approved C0 decisions.

| Historical item | Current disposition | Canonical reference |
|---|---|---|
| D1 — DEF table vs hard-coded defense coefficients | Resolved in C0: DEF_INF/DEF_CAV table is the sole canonical defense source; old literals are excluded. | Unified Rulebook §20 U1; C1 §4, §27 |
| D2 — legacy siege_engine conversion | Resolved in C0: preserve the original count in legacy reserve; never split automatically into ram/catapult. | Unified Rulebook §20 U10; C1 §24 |
| D3 — territory loyalty/garrison defaults | Resolved as a policy: no invented defaults and no free legacy garrisons. New-world spawn values remain C1 candidates requiring approval. | Unified Rulebook §20 U8–U9; C1 §17 |
| D4 — world terrain mapping | C0 requires explicit exhaustive mapping and rejects unknown IDs. Current eight-ID candidate mapping is documented; jungle/desert/volcanic semantics remain C1 candidates. | Unified Rulebook §20 U7; C1 §21 |
| D5 — VASSAL_STRIKE capture | Resolved in C0: VASSAL_STRIKE may damage loyalty but cannot capture; only ASSAULT can capture. | Unified Rulebook §20 U6 |
| D6 — REINFORCE lifecycle | Resolved in C0: reserve real source garrison, preserve owner, return survivors to origin; permanent stationing is a separate action. | Unified Rulebook §6.4; C1 §5.5, §19 |
| D7 — SPD/FOOD units | Resolved in C0: SPD is tiles/game-hour and FOOD is per unit/game-hour, paid by the owning faction. Detailed time/supply behavior is a C1 candidate. | Unified Rulebook §10; C1 §18 |

Remaining gates are not unresolved source questions: C1 candidate approval, runtime exact-match/property/integration tests, migration design approval, and separate implementation authorization remain pending. No implementation is authorized by this audit.

## 9. Non-goals of this design

- No changes to world size, faction count, legacy counts, coronation thresholds, or the four climate zones.
- No combat balance tuning or reinterpretation of the source formula.
- No implementation in this documentation-only design change.
- No silent schema migration, unit duplication, or loss of existing save data.


## 10. C0 source-contract audit — verified against current main

Audit scope: read-only inspection of `src/core/combat.ts`, `src/core/types.ts`, `src/core/storage.ts`, `src/core/march.ts`, `src/core/worldGen.ts`, and the CORE SPEC v1.0 text. This is a documentation audit only. No runtime source, rules, balance, schema, or save data was changed.

### 10.1 Current implementation facts

| Area | Verified current behavior | Consequence for migration |
|---|---|---|
| Unit model | `UnitType` is `spearman | archer | heavy_cavalry | siege_engine`; faction-level units are stored in a global pool. | New unit IDs and local garrisons require an explicit model transition. |
| Battle calculation | `resolveBattle` compares attack/defense points; losing side is wiped and winning side loses a power-ratio-derived share. It has no command, terrain, loyalty, building damage, or capture input/output. | It is not a partial implementation of the five CORE SPEC orders; preserve it as the legacy resolver during transition. |
| Battle application | `applyBattleReport` deducts defender losses from the defending faction's global units and deducts loot from its global resources. | Territory-local force ownership does not exist yet. |
| March origin | `dispatchMarch` always selects the faction's owned capital as origin. | Reinforcement from a selected friendly/subject territory requires a new origin-selection contract. |
| March lifecycle | A march has only `outbound` / `returning`; survivors automatically return. | Reinforcement's temporary defense window and stationed/return transitions cannot be represented by the current lifecycle. |
| Territory state | A territory stores ID, owner, coordinate, kind, and optional legacy IDs only. | Loyalty, local buildings, garrison, siege and occupation state are not currently persisted. |
| Faction buildings | Buildings are faction-level; wall level is derived from the faction's building pool for capital/city battles. | A territory-specific wall/building model needs an explicit allocation/migration rule. |
| Save format | GameState and save envelope are schema v3. Existing v1→v2→v3 migrations do not add combat-local state. | Keep v3 parsing intact; no implicit v4 migration/defaults. |
| World terrain | Eight visual terrain IDs are persisted/regenerated: snowfield, tundra, coast, jungle, forest, highland, desert, volcanic. Four climate zones are a separate field. | Combat terrain needs a total, tested adapter; climate cannot substitute for terrain. |
| Movement | Existing march speeds are centralized as 4/4/6/2 tiles per game-hour for legacy units; travel seconds are distance ÷ speed × 3600. | CORE SPEC SPD values cannot be copied into movement until their unit is explicitly confirmed. |
| Food/upkeep | Current march/supply logic is not the CORE SPEC per-unit FOOD-per-hour model. | Do not infer the new FOOD unit from current supply penalties. |

### 10.2 Verified CORE SPEC source inconsistencies

The source code embedded in CORE SPEC v1.0 is the reference for the currently supplied formula, but its values do not consistently consume the adjacent unit-stat table:

1. The unit table defines `DEF_INF` and `DEF_CAV`, but the resolver's defender-power formula instead hard-codes 58 (spearman), 28 (archer), 33 (cavalry), 20 (ram), and 10 (catapult). The table's defense columns are therefore not the values actually used by that function.
2. The cavalry attack expression applies `rangedOrSiegeShare` in both the archer-counter term and the ram-counter term. This may be an accidental double-count; it must be resolved as a formula decision, not silently corrected during extraction.
3. The archer formula applies the ram counter coefficient to the aggregate `rangedOrSiegeShare`, which includes archers and catapults as well as rams. The intended target grouping needs confirmation.
4. The ram counter matrix declares 0.60 against every unit, but the formula only uses the spearman coefficient (with a 0.60 fallback) and does not calculate a full target-distribution-weighted ram matchup.
5. The CORE SPEC prose says raid survivors loot and return, but the embedded `CombatOutput` and `resolveCombat` return no loot, cargo, or march transition. Those effects require a separately specified application contract.
6. `vassal_strike` uses full-engagement losses and may reduce loyalty in the supplied function, while capture is explicitly restricted to `assault`. This is internally consistent with the function but must be stated as the canonical order rule.
7. The supplied function has no explicit input validation contract for finite/non-negative forces, wall/building levels, loyalty bounds, or parameter ranges. Those are required resolver preconditions, not balance values.

### 10.3 C0 decision ledger — approved baseline

U1–U15 were explicitly approved by the user on 2026-12-13 and are recorded in `UNIFIED_COMBAT_RULEBOOK_DRAFT.md` v0.4. This table is a compact audit index; the unified rulebook is authoritative.

| ID | Approved direction | Current design follow-up |
|---|---|---|
| D1 | Use DEF_INF/DEF_CAV table as the only canonical defense stats; target-by-target counter weighting | C1 Q formulas and G-01–G-20 |
| D2 | Preserve legacy `siege_engine`; never split it automatically into ram/catapult | v3→new-schema migration proposal in C1 §24 |
| D3 | No invented loyalty/garrison defaults; new world generation must provide explicit tables | C1 §17 candidate values; require explicit generator config |
| D4 | Exhaustive visual-terrain→combat-terrain mapping; unmapped IDs are errors | C1 §21; volcanic/jungle/desert mappings remain provisional |
| D5 | VASSAL_STRIKE may damage loyalty but never capture; only ASSAULT can capture | C0 approved |
| D6 | REINFORCE uses real source garrison, reserves owned forces, returns survivors to origin; permanent stationing is separate | C1 §19 and §25 integration contract |
| D7 | SPD is tiles/game-hour; FOOD is per unit/game-hour and belongs to the owning faction | C1 §18 defines time conversion and supply contract |

The approval fixes rule semantics, not all balance numbers or schema choices. C1 candidate details remain subject to user review.

### 10.4 C0 completion record and implementation boundary

C0 is complete: U1–U15 have explicit user approval and are reflected in the unified rulebook. C1 design is maintained in `COMBAT_C1_FORMULA_TEST_DRAFT.md`, including formula candidates, parameter bounds, deterministic rounding, golden vectors, migration requirements, and a single resolver contract.

C1 is not considered approved merely because the draft is complete. Independent vector verification for G-01–G-20 is recorded in C1 §26 (G-01–G-10 and G-19–G-20 arithmetic; G-11–G-18 conversion/policy/boundary review). Runtime TypeScript exact-match tests, automated design checks, and user review remain required. Runtime implementation, GameState schema changes, and save migration remain prohibited until C1 is accepted and implementation is separately authorized.
