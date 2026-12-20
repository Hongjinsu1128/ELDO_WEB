# ELDORIA Documentation Index

This directory is intentionally split into **current reference documents** and **historical archive**. If documents conflict, use the current source-of-truth map below; do not infer authority from file dates alone.

## Current reference documents

| Document | Purpose | Authority |
|---|---|---|
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | Current implementation baseline, pause status, approved direction | Current status |
| [eldoria_setting_v04.md](eldoria_setting_v04.md) | World setting and lore | Setting source |
| [eldoria_core_spec_v1.md](eldoria_core_spec_v1.md) | Original core rules/specification | Rules source outside explicitly superseded combat clauses |
| [UNIFIED_COMBAT_RULEBOOK_DRAFT.md](UNIFIED_COMBAT_RULEBOOK_DRAFT.md) | Unified combat laws and approved C0 command semantics | **C0-approved combat rules baseline; overrides conflicting CORE SPEC combat wording** |
| [COMBAT_C1_FORMULA_TEST_DRAFT.md](COMBAT_C1_FORMULA_TEST_DRAFT.md) | Complete C1 formula, Q arithmetic, command boundaries, G-01–G-20, migration and resolver contracts | **C1 document design candidate complete; user approval/runtime tests pending** |
| [COMBAT_IMPLEMENTATION_PLAN_DRAFT.md](COMBAT_IMPLEMENTATION_PLAN_DRAFT.md) | Ordered runtime implementation, migration, QA and rollback plan | **Implementation plan only; no implementation authorization** |
| [CORE_SPEC_COMBAT_MIGRATION_DESIGN.md](CORE_SPEC_COMBAT_MIGRATION_DESIGN.md) | Source audit, implementation gaps and migration plan | Supporting migration design |
| [POST_PHASE15_DISCUSSION.md](POST_PHASE15_DISCUSSION.md) | Remaining design decisions | Open decisions |
| [PLAYER_GUIDE.md](PLAYER_GUIDE.md) | Player-facing instructions | User guide |
| [RELEASE_READINESS.md](RELEASE_READINESS.md) | Automated/manual release checklist | Release status |

## Rules for reading documents

1. `PROJECT_STATUS.md` describes what is actually implemented now.
2. Setting and CORE SPEC describe intended game design. For combat, the C0-approved clauses in `UNIFIED_COMBAT_RULEBOOK_DRAFT.md` override conflicting CORE SPEC wording.
3. `COMBAT_C1_FORMULA_TEST_DRAFT.md` contains a complete document-level C1 candidate through §28. Its G-01–G-10 and G-19–G-20 arithmetic vectors were independently recalculated; G-11–G-18 received conversion/policy/boundary review. Runtime exact-match tests and user approval are pending; do not treat candidates as final rules.
4. `CORE_SPEC_COMBAT_MIGRATION_DESIGN.md` records the source audit and migration boundary but does not authorize implementation or migration.
5. Balance values are not foundational laws. See the combat design's invariant/parameter separation.
6. `COMBAT_IMPLEMENTATION_PLAN_DRAFT.md` defines the implementation sequence only. It does not authorize code/schema/save changes.
7. Documents under `archive/` are preserved for traceability. They may describe obsolete proposals, old architecture, completed work, or superseded instructions. Do not use them as current task instructions.

## Archive map

- [archive/early-planning](archive/early-planning/): initial operating docs, old proposals, early roadmap and architecture snapshots.
- [archive/completed-phases](archive/completed-phases/): completed Phase 4–14 design and verification notes.
- [archive/implementation-notes](archive/implementation-notes/): T-016/T8 implementation proposals and test notes.
- [archive/reports](archive/reports/): dated status reports.
