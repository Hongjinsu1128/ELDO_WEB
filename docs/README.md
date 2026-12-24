# ELDORIA Documentation Index

This directory is intentionally split into **current reference documents** and **historical archive**. If documents conflict, use the current source-of-truth map below; do not infer authority from file dates alone.

## Current reference documents

| Document | Purpose | Authority |
|---|---|---|
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | Current implementation baseline and active staged work | Current status |
| [eldoria_setting_v04.md](eldoria_setting_v04.md) | World setting and lore | Setting source |
| [eldoria_core_spec_v1.md](eldoria_core_spec_v1.md) | Original core rules/specification | Rules source outside explicitly superseded combat clauses |
| [UNIFIED_COMBAT_RULEBOOK_DRAFT.md](UNIFIED_COMBAT_RULEBOOK_DRAFT.md) | Unified combat laws and approved C0 command semantics | **C0-approved combat rules baseline; overrides conflicting CORE SPEC combat wording** |
| [COMBAT_C1_FORMULA_TEST_DRAFT.md](COMBAT_C1_FORMULA_TEST_DRAFT.md) | Complete C1 formula, Q arithmetic, command boundaries, G-01–G-20, migration and resolver contracts | **C1 v0.4 approved implementation baseline; live activation gated by G4/manual QA** |
| [COMBAT_IMPLEMENTATION_PLAN_DRAFT.md](COMBAT_IMPLEMENTATION_PLAN_DRAFT.md) | Ordered runtime implementation, migration, QA and rollback plan | **Approved staged implementation plan; active-save cutover/production remains G4-gated** |
| [CORE_SPEC_COMBAT_MIGRATION_DESIGN.md](CORE_SPEC_COMBAT_MIGRATION_DESIGN.md) | Source audit, implementation gaps and migration plan | Supporting migration design |
| [POST_PHASE15_DISCUSSION.md](POST_PHASE15_DISCUSSION.md) | Historical Phase-15 follow-up discussion | Historical context; see approved register |\n| [D1_D10_APPROVED_DECISIONS.md](D1_D10_APPROVED_DECISIONS.md) | User-approved D1–D10 decisions and implementation gates | **Current decision authority** |
| [PLAYER_GUIDE.md](PLAYER_GUIDE.md) | Player-facing instructions | User guide |
| [RELEASE_READINESS.md](RELEASE_READINESS.md) | Automated/manual release checklist | Release status |

## Rules for reading documents

1. `PROJECT_STATUS.md` describes what is actually implemented now.
2. Setting and CORE SPEC describe intended game design. For combat, the C0-approved clauses in `UNIFIED_COMBAT_RULEBOOK_DRAFT.md` override conflicting CORE SPEC wording.
3. `COMBAT_C1_FORMULA_TEST_DRAFT.md` contains the user-approved C1 v0.4 implementation baseline. Runtime exact-match tests and staged integration remain required; live consumer activation remains gated by G4/manual QA.
4. `CORE_SPEC_COMBAT_MIGRATION_DESIGN.md` records the source audit and migration boundary but does not authorize implementation or migration.
5. Balance values are not foundational laws. See the combat design's invariant/parameter separation.
6. `D1_D10_APPROVED_DECISIONS.md` is the current authority for D1–D10. `COMBAT_IMPLEMENTATION_PLAN_DRAFT.md` defines the staged sequence and G4 boundaries.
7. Documents under `archive/` are preserved for traceability. They may describe obsolete proposals, old architecture, completed work, or superseded instructions. Do not use them as current task instructions.

## Archive map

- [archive/early-planning](archive/early-planning/): initial operating docs, old proposals, early roadmap and architecture snapshots.
- [archive/completed-phases](archive/completed-phases/): completed Phase 4–14 design and verification notes.
- [archive/implementation-notes](archive/implementation-notes/): T-016/T8 implementation proposals and test notes.
- [archive/reports](archive/reports/): dated status reports.
