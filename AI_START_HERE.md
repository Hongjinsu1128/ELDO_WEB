# ELDORIA — AI Start Here

## Project state
- Active repository: `Hongjinsu1128/ELDO_WEB` (web runtime).
- The separate legacy Godot project is preserved; do not treat it as the active runtime.
- Runtime/gameplay development is active. D1–D10 decisions are recorded in `docs/D1_D10_APPROVED_DECISIONS.md`.
- The user explicitly approved immediate Combat V2 live activation on 2026-12-21 and confirmed there are no save files that need preservation.
- Combat V2 C1 v0.4 is the active target and must become the actual simulation path, not remain an isolated engine.

## Read first
1. `docs/README.md` — current document index and source-of-truth map.
2. `docs/PROJECT_STATUS.md` — current implementation baseline and active work.
3. `docs/D1_D10_APPROVED_DECISIONS.md` — current approved rules and Combat V2 cutover acceptance criteria.

## Combat direction
Use the five canonical units (spearman, archer, cavalry, ram, catapult), C1 v0.4 / CORE SPEC option B, and the four combat terrains (plains, highland, forest, snow). Connect the pure resolver and settlement module to live march arrivals. Player and AI must share the same validated command/order path. V1 combat calculations must not remain as an active fallback. New-game state must persist settlement-local garrisons, buildings, wall, loyalty, terrain and capture protection. No v3 save migration is required for current development because the user confirmed there are no saves to preserve.

Relevant design references:
- `docs/UNIFIED_COMBAT_RULEBOOK_DRAFT.md`
- `docs/COMBAT_C1_FORMULA_TEST_DRAFT.md`
- `docs/COMBAT_IMPLEMENTATION_PLAN_DRAFT.md`
- `docs/CORE_SPEC_COMBAT_MIGRATION_DESIGN.md`

## Working rules
- Never treat archived documents as current instructions or authoritative status.
- No faction-wide field army, field rations or supply-line mechanics.
- Settlement is the unit of economy, construction, recruitment and garrison ownership.
- Keep immutable combat laws separate from versioned balance parameters.
- Same seed plus same command sequence must remain deterministic.
- Continue on feature branches; do not claim local tests unless they were actually run.
- Do not merge to `main` or deploy production unless explicitly requested.
