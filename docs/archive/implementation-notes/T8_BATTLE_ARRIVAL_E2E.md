# T8 20x Battle Arrival Browser E2E

This Chromium E2E test creates a deterministic game fixture with a player march whose neutral-village arrival is imminent. It drives the real Runtime animation-frame loop using controlled frame timestamps.

## Automated checks

- Resolve a real neutral-village arrival through the Core simulation.
- At 20x, verify the Runtime pauses immediately and receives exactly one `battle_resolved` notification.
- Verify a neutral defender is represented by `defenderFactionId: null`.
- At 5x, verify the same arrival does not trigger the 20x automatic-pause policy.
- Fail on uncaught browser page errors.

The test imports the TypeScript modules through Vite's development server. It does not add test-only hooks or alter the production application entry point.

## Run locally

Install dependencies and Playwright Chromium, start the Vite development server on port 4173, then run:

```sh
node scripts/t8-battle-arrival-e2e.mjs
```

The dedicated GitHub Actions workflow runs this test for pull requests.
