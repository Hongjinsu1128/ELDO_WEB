import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { exportGameState, importGameState, isGameState } = await load("/src/core/storage.ts");

  const initial = createInitialState({ seed: "phase10-portable-save" });
  const replayFixture = JSON.stringify({
    format: "eldoria-combat-replay",
    version: 1,
    battleId: "phase10-replay-roundtrip",
    canonicalOutputHash: "a".repeat(64),
  });
  const stateWithReplay = {
    ...initial,
    combatReplays: [replayFixture],
    aiCombatAssessments: [{
      battleId: "phase10-ai-assessment",
      factionId: initial.factions.find((faction) => faction.aiControlled)?.id ?? "ai-fixture",
      targetTerritoryId: initial.territories[0].id,
      commandType: "assault",
      resolvedAtSeconds: initial.elapsedSeconds,
      won: false,
      isAttackerSide: false,
      ownLosses: 7,
      friendlyLosses: 0,
      opposingLosses: 2,
      captureEligible: false,
      resultCode: "defender_win",
      snapshotHash: "b".repeat(64),
      canonicalOutputHash: "c".repeat(64),
    }],
  };
  const exported = exportGameState(stateWithReplay);
  const imported = importGameState(exported);
  assert.deepEqual(imported.combatReplays, [replayFixture],
    "portable save export/import must preserve serialized Combat V2 replay records");
  assert.equal(isGameState(imported), true, "imported state must satisfy the current state contract");
  assert.deepEqual(JSON.parse(JSON.stringify(imported)), JSON.parse(JSON.stringify(stateWithReplay)),
    "portable save export/import must preserve the complete game state and replay records");

  const altered = JSON.parse(exported);
  altered.state.elapsedSeconds += 3600;
  const restoredProgress = importGameState(JSON.stringify(altered));
  assert.equal(restoredProgress.elapsedSeconds, initial.elapsedSeconds + 3600,
    "portable import must preserve progressed game time");

  for (const invalid of ["", "{", "{}", JSON.stringify({ format: "other", version: 3, state: initial }),
    JSON.stringify({ format: "eldoria-save", version: 99, state: initial }),
    JSON.stringify({ format: "eldoria-save", version: 3, state: { ...initial, worldSeed: "" } }),
    JSON.stringify({ format: "eldoria-save", version: 3, state: { ...initial, combatReplays: [{ malformed: true }] } }),
    JSON.stringify({ format: "eldoria-save", version: 3, state: { ...initial, aiCombatAssessments: [{ factionId: "ai", ownLosses: -1 }] } })]) {
    assert.throws(() => importGameState(invalid), undefined, "invalid or unsupported files must be rejected");
  }

  console.log("Phase 10 portable save: PASS");
  console.log("Checks: export/import round-trip, progressed state preservation, corrupt format rejection, unsupported version rejection.");
} finally {
  await server.close();
}
