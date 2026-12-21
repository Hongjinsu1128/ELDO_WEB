import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
});
let stored = null;
const adapter = {
  async read() { return stored === null ? { kind: "empty" } : { kind: "found", data: stored }; },
  async write(data) { stored = data; return { kind: "ok" }; },
  async clear() { stored = null; return { kind: "ok" }; },
};

try {
  const { createRuntime } = await server.ssrLoadModule("/src/app/runtime/runtime.ts");
  const runtime = createRuntime(adapter);

  await runtime.boot();
  assert.equal(runtime.state.getSnapshot().screen, "new-game",
    "an empty save slot must lead to the new-game screen");

  runtime.startNewGame();
  const first = runtime.state.getSnapshot();
  assert.equal(first.screen, "ready", "starting a new game must enter the playable state");
  assert.ok(first.core, "a new campaign must create the game store");
  const firstSeed = first.core.getSnapshot().worldSeed;

  runtime.startNewGame();
  const restarted = runtime.state.getSnapshot();
  assert.equal(restarted.screen, "ready",
    "the new-game command must also work from the loaded-campaign title screen");
  assert.ok(restarted.core, "restarting must replace the active game store");
  assert.notEqual(restarted.core.getSnapshot().worldSeed, firstSeed,
    "restarting must create a fresh world rather than silently retain the previous campaign");

  const saved = await runtime.save();
  assert.equal(saved?.kind, "saved", "the new campaign must be saveable");
  assert.ok(stored, "save must write a portable campaign envelope");

  const resumed = createRuntime(adapter);
  await resumed.boot();
  const loaded = resumed.state.getSnapshot();
  assert.equal(loaded.screen, "ready", "a saved campaign must load directly into ready state");
  assert.equal(loaded.core?.getSnapshot().worldSeed, restarted.core.getSnapshot().worldSeed,
    "save/load must preserve the campaign seed");
  assert.equal(loaded.core?.getSnapshot().schemaVersion, 4,
    "save/load must preserve the current schema");

  console.log("Runtime new-game/save flow: PASS");
  console.log("Checks: empty slot -> new game -> restart loaded campaign -> save -> reload.");
} finally {
  await server.close();
}
