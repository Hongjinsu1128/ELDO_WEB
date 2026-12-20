# T-016B Runtime Time Controls

## Scope
Runtime-side automatic time progression and player controls, implemented on top of the T-016A Core `AdvanceTick` contract.

## Implemented behavior
- Runtime owns browser frame timing and supplies elapsed real seconds plus the selected speed to Core.
- Supported speeds are 1x, 5x, and 20x.
- Pause stops automatic `AdvanceTick` dispatch. Other Core commands remain available while paused.
- Actual frame delta is clamped to at most 5 real seconds before accumulation.
- Runtime batches frame deltas until 0.25 real seconds have accumulated, then dispatches one `AdvanceTick`. This is a dispatch cadence only; it does not change the Core maximum simulation substep of 60 game seconds.
- Time controls are held in Runtime presentation state and are not persisted.
- A new Runtime boot starts with 1x and unpaused. No wall-clock time is added from the period while the app was closed; offline progress is not implemented.
- The top bar shows elapsed game time, pause/resume, speed selection, and save status.

## Boundaries
- Core remains pure TypeScript and does not read browser clocks.
- Runtime uses the same Core Store instance already consumed by React/Pixi.
- No `CommandResult.report` or other unapproved public Core API was introduced.
- No game balance values or world rules were changed.

## Verification
- Static review of the changed Runtime/UI code: performed.
- TypeScript Check: PASS on browser-smoke PR head (`48988954907`).
- Build and Production Validation: PASS on browser-smoke PR head (`48988954892`).
- Chromium Browser Smoke Test: PASS (`48988954888`). Verified new game, 1x progression, pause, 5x/20x speed, manual save, reload restore, default controls after reload, and absence of uncaught page errors.
- Not covered: background-tab throttling/clamp behavior, long-duration soak, repeated save/load races, and full gameplay scenarios.
