# T-016B Browser Smoke Verification

This browser smoke test exercises the Runtime time controls against the built production app in Chromium.

## Automated checks

- Start a new game from an empty IndexedDB context.
- Confirm 1x game-time progression.
- Confirm game time stops while paused.
- Confirm 5x and 20x speed increase elapsed game time.
- Save manually, reload, and confirm the saved elapsed time is restored.
- Confirm speed and pause controls reset to the documented defaults after reload.
- Fail on uncaught browser page errors.

## Run locally

Install project dependencies, install Playwright and Chromium, build the app, and start the Vite preview on port 4173. Then run:

```sh
node scripts/browser-smoke.mjs
```

The dedicated GitHub Actions workflow performs these steps on pull requests. Background-tab frame clamping and long-duration soak behavior are not covered by this smoke test.
