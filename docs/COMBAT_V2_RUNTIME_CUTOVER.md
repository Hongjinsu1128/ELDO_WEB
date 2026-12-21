# Combat V2 Runtime Cutover — Implementation Checklist

Status: approved for immediate implementation on 2026-12-21.
Active branch: `feat/d1-d10-approved-reconciliation`.
Authority: `docs/D1_D10_APPROVED_DECISIONS.md`.

## Existing implementation discovered
- `src/core/combatV2/resolver.ts` contains the pure C1 v0.4 resolver.
- `src/core/combatV2/settlement.ts` contains reservation, territory locking, idempotent result application and resource settlement.
- `src/core/combatV2/consumers.ts` creates canonical report, chronicle, replay and AI outcome projections.
- `src/core/simulation.ts` still calls the V1 `resolveMarchBattle` for owned-territory arrivals.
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
- [x] Regression coverage added for deterministic adapter output, no invented neutral garrisons, terrain conversion, resource Q conversion, and queue-to-local-state synchronization.
- [ ] C2-2 is still incomplete: march dispatch/return and save schema must be migrated to make settlement-local state authoritative; current faction-wide fields remain as a temporary compatibility mirror.
- [ ] Live battle resolution is NOT switched yet: `src/core/simulation.ts` still calls the V1 resolver. Do not describe V2 as active until C2-2 through C2-8 pass.

## Implementation sequence
- [x] C2-1: Replace active UnitType and unit definitions with spearman/archer/cavalry/ram/catapult. Update costs, training, recruitment caps, upkeep, movement, AI composition, HUD and fixtures.
- [ ] C2-2: Promote settlement-local V2 combat state to first-class new-game state. Persist canonical garrison stacks, local buildings, wall, loyalty/recovery, terrain mapping, capture protection and elapsed-game-second Q value. Advance active save schema for new development; no legacy live-save migration is required.
- [ ] C2-3: Add one canonical combat-order dispatcher for RAID/SKIRMISH/ASSAULT, shared by player and AI. Settlement-origin march dispatch and garrison validation are in place; command semantics and target validation remain.
- [ ] C2-4: On march arrival, build a canonical immutable V2 snapshot, reserve participating stacks, lock target, resolve and apply. All updates must be atomic and idempotent.
- [ ] C2-5: Route neutral targets through the same V2 order path. Use explicit capture protection/loyalty rules; no separate legacy battle calculation.
- [ ] C2-6: Connect report, chronicle, replay verification and AI outcomes to the exact same V2 result/hash.
- [ ] C2-7: Remove V1 battle resolver and old battle tests after all consumers have migrated.
- [ ] C2-8: Add integration tests for player/AI parity, casualty conservation, resource accounting, capture/loyalty, siege damage, replay, duplicate arrival/application and save round-trip.
- [ ] C2-9: Run all CI workflows and browser smoke tests. Only report pass when the exact head commit has successful checks.

## Non-goals
- No field army, supply-line or field-ration system.
- No active V1 fallback.
- No production deployment or main-branch merge as part of this cutover.
