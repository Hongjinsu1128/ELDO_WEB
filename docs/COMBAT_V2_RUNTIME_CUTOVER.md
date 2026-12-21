# Combat V2 Runtime Cutover — Implementation Checklist

Status: approved for immediate implementation on 2026-12-21.
Active branch: `feat/d1-d10-approved-reconciliation`.
Authority: `docs/D1_D10_APPROVED_DECISIONS.md`.

## Existing implementation discovered
- `src/core/combatV2/resolver.ts` contains the pure C1 v0.4 resolver.
- `src/core/combatV2/settlement.ts` contains reservation, territory locking, idempotent result application and resource settlement.
- `src/core/combatV2/consumers.ts` creates canonical report, chronicle, replay and AI outcome projections.
- `src/core/simulation.ts` now routes hostile owned-settlement and neutral-village arrivals through the V2 resolver; ancient ruins remain on the V1 bridge until imperial guardians have a canonical five-unit mapping.
- `src/core/combat.ts` still defines the four-unit V1 roster and old floating-point battle formulas.
- `src/core/types.ts` still declares `heavy_cavalry` and `siege_engine`; `src/core/storage.ts` still stores faction-wide units and has schema v3.
- V2 expects five canonical unit IDs and settlement-local territory state. Therefore switching a feature flag alone would be unsafe and incomplete.

## Current progress

- [x] Decision authority updated: the user removed the G4/save-preservation hold for live Combat V2 activation because there are no production saves to preserve.
- [x] C2-1 roster groundwork: active unit types/definitions, AI compositions, queue costs and unlock buildings, food upkeep, march speeds, UI selection, and new-game starting roster now use the five V2 units. New player starts with five spearmen; AI starts with zero troops.
- [x] AI queue routing groundwork: AI building and training commands now explicitly target their owned capital and pass through the same validated queue functions as player commands.
- [x] C2-2 groundwork: every newly generated settlement persists local loyalty, recovery progress, garrison quantities, building levels, wall level, capture-protection metadata, occupation metadata and a four-class combat terrain.
- [x] Deterministic GameState → Combat V2 world adapter: converts settlement-local garrisons into stable canonical stack IDs, resources into Q values, and local buildings/wall/loyalty/terrain into the resolver's world model. Legacy fallback attributes old faction-wide units/buildings only to the capital.
- [x] Queue completion mirrors completed capital recruitment/building/wall changes into the capital-local Combat V2 state.
- [x] March dispatch accepts an explicit origin settlement, validates ownership and available local garrison, and debits that settlement. Capital faction-wide units are updated only as a temporary mirror.
- [x] March return restores surviving units to the same origin settlement (or the owned capital if the origin was lost); non-capital returns do not credit the capital mirror.
- [x] Food upkeep now counts all owned settlement-local garrisons plus marching units, and avoids double-counting the legacy capital mirror.
- [x] Neutral villages now start with persisted canonical spearman/archer garrisons and zero loyalty; the world adapter projects them as synthetic neutral defender accounts without inventing faction ownership.
- [x] Marches can persist RAID/SKIRMISH/ASSAULT intent; legacy marches default to ASSAULT.
- [x] Army UI now selects the origin settlement and combat order, and caps each unit input against that settlement’s local garrison rather than the faction-wide unit mirror. Friendly-owned targets are blocked until reinforcement orders are implemented.
- [x] C2-4 first runtime slice: hostile settlement and neutral-village arrivals build a canonical immutable V2 snapshot, lock the target, reserve attacker stacks, resolve, and apply through the transactional settlement function.
- [x] C2-5 ordinary neutral villages use the same V2 path; ancient ruins remain on the V1 bridge because imperial guardian IDs are not in the canonical five-unit roster.
- [x] V2 casualties update the returning march and target settlement garrison; wall/building damage, loyalty, capture, and raid loot are projected into GameState. Battle result and capture events enter the World Chronicle.
- [x] Phase 12 regression now exercises a real V2 hostile arrival and neutral-village assault/capture, deterministic casualty totals, persisted garrison changes, returning survivors, Chronicle consistency, house-legacy reward, one-time prestige award, RAID loot and no double-credit on return, and GameState validity.
- [x] Neutral garrison stacks use a deterministic synthetic neutral defender account; resolver validation explicitly permits that account only for the matching neutral territory.
- [x] C2-2 settlement-local runtime foundation: every generated territory persists a stockpile, per-resource storage capacity, population, lord-castle level, one construction queue and an independent recruitment queue. Production, food upkeep and population/castle gold income are calculated per settlement; resource production is capped by local storage. Construction, recruitment and market exchange debit only the selected settlement's stockpile. AI queue decisions inspect the same local capital records as player commands.
- [ ] C2-2 cutover remains in progress: faction-wide wallets, queues, buildings and unit mirrors still exist for legacy consumers and must be removed after march, diplomacy, combat loot, tribute and UI consumers are migrated. Schema version remains v3 during this additive transition; no claim of completed save-schema cutover.
- [ ] C2-3 remains incomplete: player UI and AI now select origin/order deterministically; reinforcement orders and a shared high-level order dispatcher remain.
- [ ] C2-6 partially complete: canonical replay records are persisted and a verified detailed report viewer is connected; exact-result AI outcome consumption remains.
- [ ] C2-7 remains incomplete: V1 battle resolver remains for ancient ruins and legacy consumers. Do not claim V1 removal yet.

## Implementation sequence
- [x] C2-1: Replace active UnitType and unit definitions with spearman/archer/cavalry/ram/catapult. Update costs, training, recruitment caps, upkeep, movement, AI composition, HUD and fixtures.
- [x] C2-2 groundwork: persist settlement-local garrison, buildings, wall, loyalty/recovery, terrain and capture protection in new GameState. Remaining: make all settlement resources and queues local, remove faction-wide compatibility mirrors, and finalize the save schema cutover.
- [ ] C2-3: Complete the canonical order dispatcher for RAID/SKIRMISH/ASSAULT across player and AI. Marches persist the order, player UI selects it, and AI deterministically selects it; reinforcement orders and the unified high-level dispatcher remain.
- [x] C2-4 first slice: hostile and neutral-village arrival builds a canonical immutable snapshot, reserves attackers, locks the target, resolves and applies atomically. Remaining: duplicate-arrival idempotency across persisted simulation ticks and support stacks.
- [ ] C2-5: Ordinary neutral villages now use V2; route ancient ruins through V2 after the imperial guardian roster mapping and legacy reward consumers are implemented.
- [x] C2-6: Chronicle and battle summaries use V2 result totals; replay verification, persistence and detailed report UI are connected. AI participants also receive compact outcome assessments carrying the exact input/output hashes; the AI uses verified prior losses to change subsequent target selection and combat orders.
- [ ] C2-7: Remove V1 battle resolver and old battle tests after all consumers have migrated.
- [ ] C2-8: Add integration tests for player/AI parity, casualty conservation, resource accounting, capture/loyalty, siege damage, duplicate arrival/application and full runtime replay/save round-trip. Combat replay serialization and portable-save string round-trip now have separate coverage.
- [ ] C2-9: Run all CI workflows and browser smoke tests. Only report pass when the exact head commit has successful checks.

## Non-goals
- No field army, supply-line or field-ration system.
- No active V1 fallback.
- No production deployment or main-branch merge as part of this cutover.


## Replay persistence

- Canonical Combat V2 replay records are generated when an arriving march settles and persisted in `GameState.combatReplays` as verified JSON-safe serialized strings. Each record retains the input snapshot, ruleset/balance versions, snapshot hash, and canonical output hash.


## AI tactical orders

- AI expansion, vassal joint attacks, and rebellion marches now select RAID / SKIRMISH / ASSAULT deterministically from target ownership and the ratio of committed troops to the target settlement's local garrison. Neutral villages are approached with ASSAULT. Regression coverage checks the weaker / near-parity / stronger thresholds.


## In-game replay report viewer

- The Chronicle tab now includes a Combat V2 report list backed by persisted `GameState.combatReplays`.
- The UI deserializes and re-verifies each replay's input snapshot, ruleset/balance metadata, and canonical output hash before rendering it.
- The latest 20 records are shown; each report expands to show attacker/defender, order, winner, losses by unit, wall/building damage, loyalty change, loot, version metadata, and hashes.
- Invalid serialized records remain visible as verification warnings instead of being silently hidden.
- Capture eligibility is displayed separately from actual ownership change; the latter remains represented by the settlement/Chronicle result rather than the pure resolver DTO.


## Replay save validation

- Phase 10 portable-save validation now exports/imports a GameState containing a serialized Combat V2 replay string and asserts byte-for-byte replay-string preservation.
- The same validator rejects non-string replay entries. Canonical replay contents are independently checked by Combat V2 consumer tests using serialize → deserialize → resolver hash verification.


## AI combat outcome feedback

- Every settled Combat V2 battle projects the exact resolver result into compact assessments for AI-controlled participants only. The projection records participant side, win/loss, own/friendly/opposing losses, capture eligibility, target, command type, resolved game time, snapshot hash and canonical output hash.
- Assessments are JSON-safe GameState data (no BigInt values), validated on save/load, capped to the latest 500 entries, and preserved by portable save export/import.
- AI target selection applies a deterministic retry penalty to targets associated with a previous defeat. When an AI previously lost that target and suffered more own losses than opposing losses, it switches its next attack order to RAID instead of repeating an all-in assault.
- The AI never recalculates combat power or casualties. It consumes the saved projection from the exact Combat V2 result and hashes.
- Phase 12 now asserts that an AI defender receives the matching V2 result hash and changes its next order after a costly defeat. Phase 10 covers assessment save round-trip and malformed-assessment rejection.


### AI assessment verification gate

- Before any AI strategic reaction, the assessment must match a serialized replay for the same battle.
- The AI deserializes and replays the canonical record, then compares snapshot/output hashes, participant-side result, win/loss, casualty totals, capture eligibility and result code. Missing, malformed or mismatched records are ignored; the AI falls back to current local force ratios.
- This prevents an edited or stale summary field from steering AI strategy without a matching canonical Combat V2 result.
- GameState cross-reference validation also rejects AI assessments that refer to an unknown faction or settlement.


## Settlement-local economy and queues — first implementation slice

- Every generated territory now has a persisted `economyState`: independent resource amounts, independent storage capacity, population, lord-castle level, one construction queue slot and a separate recruitment queue.
- Resource buildings produce into only their own settlement. Food upkeep is charged against that settlement's garrison and marches dispatched from it. Resource production cannot exceed local storage.
- Gold income is now derived from population and lord-castle level. The initial values (1 gold per 100 population per game hour and 5 gold per lord-castle level per game hour) are centralized provisional balance values, not final CORE SPEC numbers.
- Construction and recruitment validate and debit the selected settlement's stockpile; completions update its local buildings and garrison. The market exchange command accepts an optional settlement ID and requires a completed local market.
- The faction wallet/queue/unit/building fields remain temporary capital compatibility mirrors for older consumers. They are not debited as a second wallet by the new local queue and market commands. Schema remains v3 until all consumers have moved and the v4 cutover can be validated atomically.
- `scripts/phase16-settlement-local-economy.mjs` covers local stockpiles, production, upkeep, gold income, storage caps, market exchange, construction and recruitment. The build test command now runs this regression alongside Combat V2 tests.


## CI checkpoint — settlement-local economy slice

On branch commit `a42bd3a129f00f5d1bf3848d8f1b430050a15337`, the following GitHub Actions checks completed successfully: TypeScript, production build (including Phase 16 settlement-local economy tests), Phase 4.2 AI faction regression, Phase 8.1 World Chronicle, Phase 9 state integrity, Phase 10 portable saves, Phase 12 battle report/RAID loot, Phase 13 diplomacy and settlement-local market/queue validation, Phase 14 AI long-run reliability, Phase 15 release readiness, and T8 battle-arrival browser E2E. Runtime Browser Smoke also completed successfully, including the Chromium time-control check.


## Settlement resource transport — first implementation

- Added a persisted `resourceTransports` convoy ledger to GameState. Existing saves remain readable because the field is optional; new games initialize it as an empty list.
- A completed market at the origin is required. Cargo capacity is centralized at 500 resource units per market level; travel time is deterministic at 60 game seconds per Manhattan tile, with a 60-second minimum.
- Dispatch validates faction ownership of both settlements, positive integer cargo, origin stock, market capacity, unique transport ID and destination storage headroom. Cargo is debited from the origin immediately.
- Incoming destination capacity and possible return-to-origin capacity are reserved while cargo is in transit. Economy production, market exchange and RAID loot capacity checks respect those reservations.
- Convoys advance in deterministic transport-ID order during simulation ticks. A valid destination receives the full cargo; if destination ownership changes before arrival, the convoy returns the cargo to its still-owned origin. If the origin is also lost before a failed delivery returns, the convoy is lost rather than credited to an enemy treasury.
- Added a player command and Economy-tab controls to select origin, destination, resource and amount, and to inspect outbound/returning convoys.
- Phase 16 now tests immediate origin debit, destination capacity reservation against production, exact arrival delivery, ownership-change return, and GameState validation.
- Remaining: integrate convoys into AI logistics decisions and migrate all remaining tribute/resource consumers before removing faction-wide compatibility mirrors and moving to schema v4.

## AI logistics and settlement-local management UI
- AI logistics now evaluates each owned settlement's local stockpile and completed origin market. It chooses the most understocked destination/resource pair deterministically, keeps 25% of origin storage as reserve, and replenishes toward 50% destination storage.
- AI sends at most one active convoy per faction and uses the same `dispatchResourceTransport` validation and debit/reservation path as player commands. The convoy ID and tie-break ordering are deterministic.
- AI convoy decisions are surfaced as AI events. Phase 16 now covers surplus/deficit selection, reserve retention, dispatch debit, save validation and the one-active-convoy limit.
- Economy and Army panels now let the player select an owned settlement. Building level/cost/queue, recruitment facilities/resources/max quantity, local garrison and recruitment queue are read from that settlement's local state. The UI no longer claims non-capital queues are disabled.
- Current limitation: AI logistics does not yet construct markets or optimize multi-hop routes; it uses existing markets and direct settlement-to-settlement Manhattan travel.

## Settlement-local authority cutover — current tranche
- AI strategic army strength now aggregates owned settlement garrisons; expansion, vassal strikes and rebellion dispatch from the strongest local garrison using a deterministic settlement tie-break.
- March dispatch debits only the chosen origin settlement's garrison. March return restores surviving troops to the origin settlement (or the deterministic owned fallback when the original settlement has changed hands).
- Returned march cargo is credited to the destination settlement stockpile, not the faction wallet.
- Economy ticks, market exchange, merchant convoy dispatch/arrival, construction/recruitment enqueue/completion, AI tribute and Combat V2 RAID loot no longer write capital values back into faction-wide resource/queue/unit/building mirrors.
- Combat V2 adapter derives its internal resource account from the sum of local settlement stockpiles when local economy exists. Combat settlement does not publish faction-wallet updates.
- Top resource bar and village presentation read the capital's local stockpile/buildings/garrison. AI status totals aggregate local settlement garrisons and queues.
- At the end of the first authority tranche, schema v3 still allowed transitional faction-level fields. Those fields and readers were subsequently removed from valid runtime snapshots in the schema-v4 cutover below.


## Local runtime authority — second tranche
- Queue ticking now advances only settlement-owned construction and recruitment queues. The old faction-wide queue countdown and capital mirror synchronization path have been removed.
- Economy rate aggregation and economy ticks now read local settlement buildings, garrisons, marches and stockpiles only. The deprecated faction-wallet economy fallback has been removed.
- AI strategic army totals no longer fall back to faction-wide unit counts when local settlement data is absent; an uninitialized local settlement roster is treated as no available garrison.
- Regression fixtures for queue completion now seed settlement-local queues explicitly.
- Superseded by the schema-v4 cutover section below: faction-wide fields are rejected by V4 validation and every territory must own local state.


## Schema v4 — settlement-local authority cutover
- `GAME_STATE_SCHEMA_VERSION` is now 4 and the browser save key is `eldoria:save:v4`.
- Every territory must persist both `economyState` and `combatState`; the TypeScript state contract and runtime validator both require them.
- Faction-wide `resources`, `units`, `buildings`, and `queues` are rejected in schema-v4 snapshots. New campaigns no longer create those mirrors.
- Initial resources, the player's five spearmen, neutral-village garrisons, and every building/recruitment queue are created directly on the corresponding settlement.
- March dispatch requires a local garrison; Combat V2 world construction and settlement projections no longer synthesize capital data from faction fields.
- The V1 battle applier now refuses faction-versus-faction settlement. Runtime faction battles already use Combat V2; the remaining V1 bridge is limited to neutral ancient ruins while their special guardian unit IDs remain outside the canonical five-unit roster.
- Schema v1–v3 saves are intentionally rejected with an explicit new-campaign requirement. The approved project direction confirms there are no active saves that need preservation; no lossy automatic migration is attempted.
- Phase 10 now checks V4 round-trip, rejection of missing local state, rejection of faction resource mirrors, and rejection of V3 saves.


## Selected-settlement HUD
- The village view now follows the currently selected owned tile and displays that settlement's buildings, queues, garrison and local production rates; if no owned settlement is selected it falls back to the capital.
- The top resource bar follows the same selected-settlement rule, so the HUD no longer silently displays capital stock when another owned village is selected.

## Ancient ruin guardian Combat V2 cutover
- Unclaimed ancient ruins now inject a neutral `imperial_guard` stack into the same canonical V2 snapshot and resolver used by all other battles.
- Guardian attack/defense/counter parameters are centralized in `combatV2/parameters.ts`; the provisional profile is attack 80, infantry defense 90, cavalry defense 90, speed 4, carry 0, food upkeep 3. These are tuning values, not a separate combat formula.
- The provisional ruin garrison remains 20 guardians, centralized as `ANCIENT_GUARDIAN_COUNT`.
- A surviving neutral guardian garrison is persisted only while the ruin remains unclaimed; the schema validator rejects guardian garrisons on other territory types or owned ruins.
- Ruin victory now awards the existing imperial legacy through the same post-combat claim flow. The V1 neutral conquest bridge and its legacy battle resolver dependency have been removed from the simulation path.
- The balance parameter version is now `eldoria-balance/2` so replay snapshots identify the new guardian profile. A dedicated resolver regression case covers the guardian stack.
- GitHub Actions results must be checked on the final branch head; no local Unity/browser runtime execution is claimed by this change.


## Legacy special-unit archetypes and AI recruitment
- House special units retain their persistent IDs (for example, `house_special_01`) and now resolve through an explicit 18-entry balance sheet in `src/core/specialUnits.ts`. Every house has independent attack, infantry defense, cavalry defense, movement speed, carry capacity, food upkeep, recruitment cost and training duration. No numerical stat is inherited from the shared base-unit manifest.
- Combat V2 remains the only battle resolver. The stack's canonical unit class is used only for shared counter and terrain classification; its per-house numerical overrides are consumed by the same attack, defense and loot calculations.
- The world adapter and march runtime attach the same house-specific stat sheet to garrison and marching stacks. Persistent source IDs remain intact through combat projection.
- House-specific movement speed is used by march travel-time calculation; house-specific food upkeep is used by settlement and marching-army economy rates.
- Player and AI recruitment continue through the same validated `enqueueUnitTraining` path. Every house special has an explicit cost and duration; an unknown special-unit ID is rejected rather than receiving a generic fallback.
- AI first prioritizes an unlocked house special unit that is not yet present in its garrison, then considers tactical-class representation, with stable ID ordering as a deterministic tie-break.
- The 18 numerical sheets are first-pass provisional balance values because house names, lore and final faction identities have not been authored. They are independently tunable without changing the shared Combat V2 formulas.
- Regression coverage verifies all 18 unique stat/training sheets, adapter preservation, and that Combat V2 attack power changes when a house-specific stat sheet is applied.


## House-specific tactical roles and counter matchups
- The 18 house special units now each have a distinct tactical role identity (for example, pike wall, longbow pressure, shock lancer, siege sapper and cataphract) and an explicit six-target matchup table.
- Combat V2 applies the role matchup as a deterministic, defender-composition-weighted modifier to each attacking stack. Existing shared unit counters, terrain modifiers, casualty formulas and settlement resolution remain in the one canonical resolver.
- Base units and special-unit IDs without a house role use a neutral matchup multiplier of 1.0; no fallback role bonus is invented.
- AI recruitment evaluates the nearest hostile settlement's current garrison composition, ranks unlocked house specials by weighted matchup suitability, then uses local roster balance and stable unit-ID ordering as tie-breaks. If no hostile garrison is visible, matchup suitability is neutral.
- Regression tests cover all 18 unique role and matchup tables, explicit anti-cavalry role behavior, neutral fallback, and deterministic identical-snapshot resolution.
- Role names and matchup coefficients are first-pass design/balance values pending final house lore and playtest tuning.


## House role visibility in battle reports
- The saved Combat V2 replay already preserves each stack's original `sourceUnitId`; report presentation now resolves that ID through the same 18-entry house-special definition table.
- Battle reports show the attacker, local defender garrison and field-support composition with the house ID and Korean tactical-role label. Casualty rows join back to their original stack ID so a special unit is not mislabeled as only its shared canonical combat class.
- No new role field is copied into simulation state or the save schema. The role label is a deterministic presentation projection from the verified replay input.
- Phase 12 battle-report validation now checks that a special unit's original ID and role survive dispatch, Combat V2 resolution and saved replay serialization, and that casualty rows remain joinable to that stack.
