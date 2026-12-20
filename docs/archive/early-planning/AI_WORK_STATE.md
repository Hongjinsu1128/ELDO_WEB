# ELDORIA AI Work State

Last updated: 2026-12-13

## Current repository baseline

- Repository: Hongjinsu1128/first (web version only); legacy Godot project remains preserved.
- Default branch: main.
- Verified main commit after Phase 9: a92c0656012cca8390092cd45b04a745ab836819.
- Stack: Vite + TypeScript + React + PixiJS.
- Core is pure TypeScript; UI/Pixi/Runtime consume Core APIs and do not own game rules.
- Completed roadmap: Phase 1 through Phase 9.4.
- Phase 9 PR #38 merged successfully.

## Current implementation baseline

- World generation defaults: 48×32, four climate zones, 36 neutral villages, 8 ancient ruins, one player plus 7 AI factions.
- House legacy definitions: 18 stable IDs.
- Imperial legacy generation: 8 ruins by default.
- GameState schema: v3; Phase 8 adds append-only chronicle.
- March routes and supply routes use deterministic cardinal tile paths.
- Coronation and grand-lord rules use the adopted CORE SPEC v1.0 thresholds.
- GameState validation checks cross-entity references, deterministic world terrain, territory IDs/coordinates, march routes, vassal hierarchy and victory references.
- Economy, combat, starting resources, garrisons and movement speeds contain provisional values; do not describe them as final balance.
- Detailed unresolved design differences are listed in docs/PHASE9_RULESET_INTEGRITY.md.

## Development and Git rules

- Work on a feature branch; never commit directly to main.
- Preserve existing saves and deterministic seed behavior unless a migration plan is included.
- Do not modify unresolved world-size, faction-count, legacy-count, unit-roster or balance decisions as if approved.
- The user has authorized autonomous Phase 9 planning and implementation. Existing standing instruction: merge a PR when review finds no issue and all required CI checks pass. Do not modify unrelated PRs #1 or #22.
- If a real data-loss risk, gameplay-rule ambiguity that blocks safe implementation, or failing check cannot be resolved safely, stop that affected change and report it.

## Verification baseline

Phase 9 PR #38 passed:
- Phase 9 State Integrity
- TypeScript Check
- Build and Production Validation
- Phase 4.2 AI Faction Regression
- Phase 8.1 World Chronicle
- Runtime Browser Smoke Test
- T8 Battle Arrival Browser E2E

Run relevant checks and record only actual results:
- npm run typecheck
- npm run build
- node scripts/phase9-state-integrity.mjs
- node scripts/phase4-task42-ai-regression.mjs
- node scripts/phase8-chronicle.mjs
- node scripts/browser-smoke.mjs
- node scripts/t8-battle-arrival-e2e.mjs

Do not claim local execution when only GitHub Actions ran. CI PASS is evidence for the exact tested commit only.

## Next work

- Phase 1~9 are complete.
- Phase 10–15 plan and completion record are in docs/PHASE10_15_ROADMAP.md.
- All Phase 10–15 implementation work is complete; no active phase remains.
- Final main SHA: 4a7da3086fc1ec8c8d423c0bd0e8f8352469c557. Phase 15 PR #50 passed 12/12 CI checks.
- User discussion items: docs/POST_PHASE15_DISCUSSION.md. Manual release QA/deployment was not performed.
- Phase 10 Portable Save Management completed and merged as PR #40 (7658a2e976facfb63c2c69741ea94f2abfc33005). Phase 11 Accessibility & Responsive UX completed and merged as PR #42 (0a1403b7fd7dd58f552bef29d51b48305e43f051). Phase 12 safe battle reporting completed and merged as PR #44 (dccc006358875ca2170de975295cc7903446c48d). Phase 13 Diplomacy & Vassal Operations completed and merged as PR #46 (905af440a3c70895f66a9c14c76c825d2a3777a4). Phase 14 Strategic AI & Simulation Reliability completed and merged as PR #48 (906201c1401b06097f0508e8d2f22b5db7f633e7). Phase 10–15 sequential development completed. Phase 15 PR #50 merged at 4a7da3086fc1ec8c8d423c0bd0e8f8352469c557; all 12 CI checks passed. No active phase remains. Deferred combat command/data-model and setting/CORE SPEC/code differences are collected in docs/POST_PHASE15_DISCUSSION.md for user review. Manual release checklist remains unexecuted. Deferred Phase 12 blocker: five CORE SPEC command modes require unit/terrain/loyalty/garrison model decisions; preserve for post-Phase-15 discussion.
- User authorized sequential autonomous execution through Phase 15; if a specific task is blocked by a defect, external limitation, or unresolved rule, defer only that task and continue independent work.
- After Phase 15, consolidate deferred issues for user discussion.
