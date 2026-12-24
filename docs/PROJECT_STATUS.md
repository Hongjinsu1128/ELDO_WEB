# ELDORIA — Project Status

> Updated: 2026-12-21  
> Repository: `Hongjinsu1128/ELDO_WEB`  
> Main baseline: `04c628c9181dd4058ce3e1073addebd103bce3b0`

## 1. Project overview

- Active product: ELDORIA web strategy simulation.
- Legacy Godot 4 project: preserved separately; not part of current web work.
- Stack: Vite, TypeScript, React, PixiJS.
- Architecture: pure TypeScript Core owns game rules and state; React/Pixi handle presentation and user commands.

## 2. Development status

- Phase 1–15 implementation roadmap: completed and merged.
- Runtime/gameplay development was resumed by explicit D1–D10 approval on 2026-12-21. C1 v0.4 remains the approved Combat V2 implementation baseline.
- Combat V2 currently exists as an isolated domain core. It is not yet wired into the live GameState or player/AI consumers.
- Phase 12 implemented legacy battle casualty reporting. The five CORE SPEC battle orders are not yet implemented.
- GitHub Pages deployment is active at https://hongjinsu1128.github.io/first/; manual hands-on desktop/mobile QA is not claimed.

## 3. Current implementation baseline

- World generation: 60×60 (3,600 tiles); four climate zones.
- Neutral villages: 36; ancient ruins: 8.
- Factions: one player plus seven AI factions.
- House legacy definitions: 18.
- GameState/save schema: v3.
- Deterministic tile-based marching; no territory supply network or supply-line penalty. Food remains an economic resource and is charged as army upkeep for garrisoned and marching units.
- Existing saves and the legacy Godot project must be preserved.
- Current runtime combat is not the unified CORE SPEC combat system.

## 4. Approved combat direction

The user selected **CORE SPEC v1.0 (option B)** and approved U1–U15 as the C0 combat baseline.

- Target unit roster: spearman, archer, cavalry, ram, catapult.
- Target orders: raid, skirmish, assault, reinforce, vassal_strike.
- Target combat terrain: plains, highland, forest, snow.
- Foundational combat laws are separated from versioned balance parameters.
- C0 canonical decisions: `docs/UNIFIED_COMBAT_RULEBOOK_DRAFT.md`.
- C1 formula/test, migration, and resolver integration baseline: `docs/COMBAT_C1_FORMULA_TEST_DRAFT.md`.
- Source audit and implementation gap analysis: `docs/CORE_SPEC_COMBAT_MIGRATION_DESIGN.md`.

## 5. Design gate

- C0: approved (U1–U15).
- C1 v0.4 was explicitly approved by the user on 2026-12-13 as the implementation baseline; D1–D10 reconciliation was explicitly approved on 2026-12-21. Balance values remain versioned parameters.
- I0–I3 foundation merged in PR #54 (`8a6315d`): domain DTOs, versioned manifest, BigInt Q arithmetic, pure resolver, and initial exact tests.
- I4 atomic settlement merged in PR #55 (`e097419`): canonical JSON/SHA-256, stack reservations, territory locks, copy-on-write applier, idempotency ledger, rollback, and Chronicle event.
- I5 march/supply prototype merged in PR #56 (`5f11be1`) is being retired as part of the user-directed removal of all supply-line and field-ration mechanics. Legacy live marching remains deterministic; food upkeep is handled only by the economy system.
- I6 consumer adapters merged in PR #57 (`bb15d22`): common CombatResult projections for player report, faction-side AI outcomes, Chronicle events, replay serialization/deserialization, and deterministic replay verification. They are not yet connected to live GameState v3 consumers.
- I7 lossless v3 migration preview merged in PR #60. It is read-only, preserves the raw payload, requires explicit territory state, and contains no migration write path. G3 approved non-destructive sidecar staging; active-save cutover remains gated by G4/manual QA.
- G-01–G-04 golden baselines were recalculated from the approved defense-composition rule and corrected in PR #59; no combat formula, rule, unit statistic, or balance manifest value changed.
- Existing GameState/save schema v3 and save payloads remain compatible. Supply-line fields are ignored as legacy unknown properties; marching no longer reads or writes them. I5–I7 are merged; I7 preview merged in PR #60; I8 automated property/performance QA passed in PR #61–#62; manual QA remains pending; G3 non-destructive sidecar staging approved; actual save-specific config/manual QA and G4 active cutover/production approval remain pending. `docs/COMBAT_IMPLEMENTATION_PLAN_DRAFT.md` records the staged implementation and QA plan only.

## 6. Web map presentation and deployment (2026-12-13)

- New worlds use a 60×60 tile grid (3,600 tiles). Existing saves retain their stored world dimensions and are not rewritten.
- The Pixi renderer loads the original `docs/assets/map.png` artwork and projects the tile grid in a 45-degree isometric view.
- PR #69 introduced the isometric camera and transformed hit-testing. PR #70 keeps the original diamond-shaped continent artwork upright behind the projected 60×60 tile field, adds the projected world boundary, and extends browser smoke assertions.
- PR #70 passed all 12 repository CI workflows and was squash-merged as `d63f9a3`. GitHub Pages deployment run `49103058038` completed successfully.
- Current projection is 2.5D/isometric; it is not a fully modeled 3D world.

## 7. Current D1–D10 implementation gates\n\n- General runtime pause: released by user approval on 2026-12-21.\n- D1–D10 approved decisions: `docs/D1_D10_APPROVED_DECISIONS.md`.\n- Settlement-local model is being introduced compatibly; GameState/save schema v3 remains preserved.\n- Active-save replacement, live Combat V2 consumer activation, and production deployment remain gated by G4/manual QA.\n- Current implementation work is on `feat/d1-d10-approved-reconciliation`; no merge to `main` is implied.\n\n## 8. Canonical documents

Read `docs/README.md` for the current document index.

| Purpose | Canonical document |\n| D1–D10 approved decisions | `docs/D1_D10_APPROVED_DECISIONS.md` |
|---|---|
| Current project status | `docs/PROJECT_STATUS.md` |
| World setting | `docs/eldoria_setting_v04.md` |
| Core game specification | `docs/eldoria_core_spec_v1.md` |
| C0 combat rules baseline | `docs/UNIFIED_COMBAT_RULEBOOK_DRAFT.md` |
| C1 approved formula/test/migration/integration baseline | `docs/COMBAT_C1_FORMULA_TEST_DRAFT.md` |
| Combat implementation/QA/migration plan | `docs/COMBAT_IMPLEMENTATION_PLAN_DRAFT.md` |
| Combat source audit | `docs/CORE_SPEC_COMBAT_MIGRATION_DESIGN.md` |
| Remaining design decisions | `docs/POST_PHASE15_DISCUSSION.md` |
| Player instructions | `docs/PLAYER_GUIDE.md` |
| Release checklist | `docs/RELEASE_READINESS.md`

Historical phase plans, implementation notes, early proposals, and old operating documents are retained under `docs/archive/`. They are historical references, not current instructions or sources of truth.

- New-game defaults are now 60×60. Existing GameState v3 saves retain their stored dimensions; starting a fresh game is required to use the expanded map. Village, ruin, faction, and combat balance counts are unchanged in this size-only expansion.

- Map presentation no longer loads or displays `docs/assets/map.png`; the isometric diamond is generated entirely from the 60×60 world tiles. Terrain tile fills are opaque enough to read clearly without the artwork underneath.
