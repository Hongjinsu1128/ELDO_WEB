import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { exportGameState, importGameState, isGameState } = await load("/src/core/storage.ts");

  const initial = createInitialState({ seed: "phase10-portable-save" });
  const exported = exportGameState(initial);
  const imported = importGameState(exported);
  assert.equal(isGameState(imported), true, "imported state must satisfy the current state contract");
  assert.deepEqual(JSON.parse(JSON.stringify(imported)), JSON.parse(JSON.stringify(initial)),
    "portable save export/import must preserve the complete game state");

  const altered = JSON.parse(exported);
  altered.state.elapsedSeconds += 3600;
  const restoredProgress = importGameState(JSON.stringify(altered));
  assert.equal(restoredProgress.elapsedSeconds, initial.elapsedSeconds + 3600,
    "portable import must preserve progressed game time");

  for (const invalid of ["", "{", "{}", JSON.stringify({ format: "other", version: 3, state: initial }),
    JSON.stringify({ format: "eldoria-save", version: 99, state: initial }),
    JSON.stringify({ format: "eldoria-save", version: 3, state: { ...initial, worldSeed: "" } })]) {
    assert.throws(() => importGameState(invalid), undefined, "invalid or unsupported files must be rejected");
  }

  console.log("Phase 10 portable save: PASS");
  console.log("Checks: export/import round-trip, progressed state preservation, corrupt format rejection, unsupported version rejection.");
} finally {
  await server.close();
}
