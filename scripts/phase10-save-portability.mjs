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
  const neutralTerritory = initial.territories.find((territory) => territory.ownerFactionId === null);
  assert.ok(neutralTerritory, "fixture must contain a neutral territory for relic excavation persistence");
  const activeExcavation = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === neutralTerritory.id
      ? {
        ...territory,
        kind: "ruin",
        imperialLegacyId: "imperial_legacy_01",
        relicExcavation: {
          factionId: initial.factions[0].id,
          remainingSeconds: 2880,
          startedByMarchId: "phase10-barent-excavation",
          acceleratedByBarent: true,
        },
      }
      : territory),
  };
  assert.equal(isGameState(activeExcavation), true,
    "an active neutral-ruin excavation must satisfy the persisted game-state contract");
  const excavationRoundTrip = importGameState(exportGameState(activeExcavation));
  const restoredExcavation = excavationRoundTrip.territories.find((territory) => territory.id === neutralTerritory.id);
  assert.deepEqual(restoredExcavation?.relicExcavation, {
    factionId: initial.factions[0].id,
    remainingSeconds: 2880,
    startedByMarchId: "phase10-barent-excavation",
    acceleratedByBarent: true,
  }, "portable save export/import must preserve the active excavation timer and its attribution");
  const invalidExcavationStates = [
    { ...activeExcavation, territories: activeExcavation.territories.map((territory) => territory.id === neutralTerritory.id
      ? { ...territory, relicExcavation: { ...territory.relicExcavation, remainingSeconds: -1 } } : territory) },
    { ...activeExcavation, territories: activeExcavation.territories.map((territory) => territory.id === neutralTerritory.id
      ? { ...territory, ownerFactionId: initial.factions[0].id } : territory) },
    { ...activeExcavation, territories: activeExcavation.territories.map((territory) => territory.id === neutralTerritory.id
      ? { ...territory, kind: "village" } : territory) },
  ];
  assert.ok(invalidExcavationStates.every((state) => isGameState(state) === false),
    "negative timers, owned ruins and non-ruin excavation records must be rejected");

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

  const schemaV3Envelope = { format: "eldoria-save", version: 3, state: { ...initial, schemaVersion: 3 } };
  assert.throws(() => importGameState(JSON.stringify(schemaV3Envelope)), /Unsupported save version/,
    "schema v3 saves must be rejected explicitly after the approved v4 cutover");
  const missingLocalEconomy = {
    ...initial,
    territories: initial.territories.map((territory, index) => {
      if (index !== 0) return territory;
      const { economyState: _economyState, ...withoutEconomy } = territory;
      return withoutEconomy;
    }),
  };
  assert.equal(isGameState(missingLocalEconomy), false,
    "schema v4 must reject territories without local economy state");
  const factionMirror = {
    ...initial,
    factions: initial.factions.map((faction, index) => index === 0
      ? { ...faction, resources: { wood: 1, stone: 1, iron: 1, food: 1, gold: 1 } }
      : faction),
  };
  assert.equal(isGameState(factionMirror), false,
    "schema v4 must reject faction-wide resource mirrors");
  for (const invalid of ["", "{", "{}", JSON.stringify({ format: "other", version: 4, state: initial }),
    JSON.stringify({ format: "eldoria-save", version: 99, state: initial }),
    JSON.stringify({ format: "eldoria-save", version: 4, state: { ...initial, worldSeed: "" } }),
    JSON.stringify({ format: "eldoria-save", version: 4, state: { ...initial, combatReplays: [{ malformed: true }] } }),
    JSON.stringify({ format: "eldoria-save", version: 4, state: { ...initial, aiCombatAssessments: [{ factionId: "ai", ownLosses: -1 }] } })]) {
    assert.throws(() => importGameState(invalid), undefined, "invalid or unsupported files must be rejected");
  }

  console.log("Phase 10 portable save: PASS");
  console.log("Checks: export/import round-trip, active relic excavation timer persistence, invalid excavation rejection, progressed state preservation, corrupt format rejection, unsupported version rejection.");
} finally {
  await server.close();
}
