# AI temperament — phase 1

Source: `AI 성향치 시스템 개발 지시서` (2026-12-21).

## Deterministic personality
Each AI faction receives ambition, means and virtue values in -2…+2 from FNV-1a hashes of `worldSeed|factionId|temperament|axis`. No ambient RNG, clock or persisted personality fields are used. Regional adjustments are read from the capital's generated world tile. Values are normalized to an absolute-sum budget of 4 and at most two extreme axes. Factions are processed in sorted ID order and duplicate vectors are deterministically retried.

## Implemented hooks
- H1 ambition controls autonomous expansion share: 0.30, 0.40, 0.50, 0.60, 0.70.
- H2 ambition controls training batch size: 3, 4, 5, 6, 8.
- H3 the AI candidate's means adjusts vassal acceptance score by -12, -6, 0, +6, +12.
- H4a virtue adjusts the restless-vassal strike refusal threshold: 0.20, 0.25, 0.30, 0.35, 0.40.
- H4b virtue adjusts AI-vassal independence probability: 0.09, 0.12, 0.15, 0.18, 0.21.
- Survival mode disables H1/H2 modifiers, restores the current 0.50/5 defaults, and suppresses expansion when an enemy march targets an owned settlement or total food stock is below six hours of troop upkeep.

## Compatibility and scope
- `AI_TEMPERAMENT_ENABLED` is false. Normal game ticks therefore keep the existing behavior.
- Tests and controlled simulations can opt in through `SimulationTickOptions.aiTemperament`; all-zero overrides are required to produce the same result as the disabled baseline.
- No GameState/storage schema or UI changed. H1/H2/H4 use the optional `SimulationTickOptions.aiTemperament` override; H3 also accepts explicit `temperamentOptions` on the vassal acceptance/establishment functions. All ordinary game entry points retain the disabled global default. No H1/H2 behavior is active in ordinary play until the separate D-T1(B) decision.
- Phase 2 systems (treaty breaking, market trade personality, alliance refusal, minimum expedition power ratio, persisted survival cooldown) remain out of scope.

The deterministic matrix covers 35 personality combinations, two independent seeds, 20 simulation ticks per case, replay equality, GameState validity, unique march IDs, non-negative finite settlement resources, all-zero baseline parity and both food-shortage/incoming-march survival triggers.\n\nValidation command: `npm run test:temperament`.
