# ELDORIA Web Deployment

## Stable player build

The stable web build is published from `main` to GitHub Pages. Feature development continues on separate branches and is not public until merged to `main`.

Expected site URL:

`https://hongjinsu1128.github.io/first/`

## One-time GitHub configuration

1. Open the repository **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Ensure Actions are allowed to deploy Pages for this repository.
4. Merge the deployment workflow to `main`. The workflow builds, runs the combat test suite and TypeScript check, then publishes `dist`.

If the repository owner has not enabled Pages or accepted any required Pages setup prompt, the workflow will stop before publication. No deployment is claimed until the GitHub Actions run succeeds and the site URL loads.

## Release safety

- A deployment is generated only from `main`.
- Pull requests and feature branches do not publish.
- The build command runs `npm run test:combat`, `tsc --noEmit`, and `vite build`.
- Browser local saves remain in each player's browser. They are not uploaded to the repository or shared between players.
- The current public build uses the existing GameState v3 and legacy live combat. Combat V2 remains isolated until integration, migration QA, and the separate G4 approval are complete.
- Keep portable JSON exports as backups before trying future versions. Do not assume a future schema migration is reversible without its release notes.
