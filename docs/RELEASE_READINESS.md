# Release Readiness Checklist

## Automated validation
- [x] Phase 9 state integrity and corrupt-state rejection
- [x] Phase 10 portable save export/import and browser round-trip
- [x] Phase 12 deterministic battle report and chronicle consistency
- [x] Phase 13 diplomacy thresholds and persistent chronicle visibility
- [x] Phase 14 60-tick deterministic AI long-run replay
- [x] Phase 15 hegemony, victory recording, idempotence, and save round-trip
- [x] TypeScript check and production build
- [x] Runtime Browser Smoke Test
- [x] T8 Battle Arrival Browser E2E

## Manual release checks
- [ ] Start a fresh game and confirm the 60×60 (3,600-tile) diamond-shaped isometric map/HUD load without browser console errors.
- [ ] Use keyboard map navigation, mouse drag/zoom, and mobile/tablet layouts.
- [ ] Queue a building and unit training; dispatch a march and observe battle/return.
- [ ] Save, export, reload, import the export, and verify the game resumes paused.
- [ ] Review vassal acceptance score, tribute policy/effective rate, pending joint attack, and persistent political history.
- [ ] Confirm AI faction status and recent session actions are visible.
- [ ] Confirm victory eligibility, victory screen/status, Chronicle event, and portable save restoration.
- [ ] Review all deferred ruleset and compatibility issues before public release.

## Current logistics rule
- No territory supply network, supply-line connectivity checks, field-ration charges, supply stops, or unsupplied-march movement penalties.
- Food remains an economic resource and is charged once through `tickEconomy` as unit upkeep for garrisoned and marching troops. There is no separate march food reservation or field-ration charge.

## Compatibility baseline
- GameState schema v3.
- New-world dimensions: 60×60 (3,600 tiles); four climate zones; faction count, unit roster, and legacy definitions remain as documented in PROJECT_STATUS.md. Existing saves retain their stored dimensions.
- Godot source project is outside this web release validation scope.

## Known deferred items
- CORE SPEC battle orders (raid/skirmish/assault/reinforce/vassal_strike) and the related unit/terrain/loyalty/garrison data-model reconciliation.
- Setting/CORE SPEC/web implementation differences in world dimensions, region concepts, faction counts, legacy counts, unit types, and combat/economy values.
- Any balance changes or schema migrations requiring design approval.

GitHub Pages deployment is active at https://hongjinsu1128.github.io/first/ (deployment workflow run 49103058038). A checked CI suite is evidence of code validation, not a substitute for final manual release approval.


## Phase 15 automated completion
- PR #50 merged: https://github.com/Hongjinsu1128/first/pull/50
- main SHA: 4a7da3086fc1ec8c8d423c0bd0e8f8352469c557
- All 12 CI checks passed, including the dedicated Phase 15 release-readiness journey.
- The manual checklist above remains intentionally unchecked. No production deployment or hands-on device QA is claimed.
- Deferred ruleset and data-model decisions: see `docs/POST_PHASE15_DISCUSSION.md`.
