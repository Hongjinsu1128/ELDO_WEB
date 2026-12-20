# ELDORIA — AI Start Here

## Project state
- Repository: `Hongjinsu1128/first` (web version).
- The original Godot 4 project is preserved separately.
- Phase 1–15 implementation is complete.
- **Combat V2 implementation is authorized.** The user approved C1 v0.4 and staged I0–I8 implementation on 2026-12-13.
- Preserve the staged gates: no actual v3 save migration before I7/G3 approval and no production deployment before G4 approval.

## Read first
1. `docs/README.md` — current document index and source-of-truth map.
2. `docs/PROJECT_STATUS.md` — current implementation baseline and active staged work.
3. Read only the relevant canonical source/design document for the requested task.

## Approved combat direction
The user selected CORE SPEC v1.0 as the target combat model (five unit types, five orders, four combat terrains) and explicitly approved U1–U15 as the C0 baseline. Read `docs/UNIFIED_COMBAT_RULEBOOK_DRAFT.md` for approved C0 laws and command semantics. Read `docs/COMBAT_C1_FORMULA_TEST_DRAFT.md` for the user-approved C1 v0.4 implementation baseline. Read `docs/COMBAT_IMPLEMENTATION_PLAN_DRAFT.md` for staged implementation/QA/migration gates. I0–I7 foundation is merged (PR #54–#57, #59–#61); I7 lossless v3 migration preview is merged in PR #60. It is dry-run only: G3 approved non-destructive v4 sidecar staging with a verified v3 backup (PR #64 merged); do not replace the active save or activate v4 consumers before G4/manual QA. I8 automated property/performance QA passed in PR #61–#62. Manual QA remains pending. G3 sidecar staging is approved; active-save cutover and production deployment remain gated by G4. G-01–G-04 expected values were corrected against the approved DEF_INF/DEF_CAV formula and are covered by exact-match tests; no combat rule or balance value changed. `docs/CORE_SPEC_COMBAT_MIGRATION_DESIGN.md` is the source audit.

## Working rules
- Never treat archived documents as current instructions or authoritative status.
- Preserve existing saves, deterministic seed behavior, and the Godot project.
- Distinguish immutable combat laws from versioned balance parameters. C1 v0.4 is approved as the implementation baseline, but any unresolved formula/vector discrepancy must remain isolated and must not be silently reconciled.
- Continue implementation on feature branches and verify the exact commit with CI; do not claim local tests unless they were run locally.
- The user has previously authorized merging clean PRs after required checks pass, but do not merge when checks are pending or failing.
