import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { generateWorld } = await load("/src/core/worldGen.ts");
  const { CLIMATE_ZONES } = await load("/src/core/types.ts");
  const { checkHegemonyVictory, recordHegemonyVictory } = await load("/src/core/victory.ts");
  const { exportGameState, importGameState, isGameState } = await load("/src/core/storage.ts");
  const { createGameStore } = await load("/src/core/store.ts");

  const initial = createInitialState({ seed: "phase15-release-readiness" });
  const player = initial.factions.find((faction) => !faction.aiControlled);
  assert.ok(player, "release scenario requires a player faction");
  const world = generateWorld(initial.worldSeed, initial.worldWidth, initial.worldHeight);
  let territories = initial.territories.map((territory) => ({ ...territory, ownerFactionId: player.id }));

  for (const zone of CLIMATE_ZONES) {
    const represented = territories.some((territory) => {
      const tile = world.tiles.find((candidate) =>
        candidate.x === territory.position.x && candidate.y === territory.position.y);
      return tile?.climateZone === zone;
    });
    if (represented) continue;
    const tile = world.tiles.find((candidate) => candidate.climateZone === zone
      && !territories.some((territory) => territory.position.x === candidate.x && territory.position.y === candidate.y));
    assert.ok(tile, "fixture must locate a free tile for climate zone " + zone);
    territories = [...territories, {
      id: "phase15-zone-" + zone,
      ownerFactionId: player.id,
      position: { x: tile.x, y: tile.y },
      kind: "village",
    }];
  }

  const crowned = {
    ...initial,
    factions: initial.factions.map((faction) => faction.id === player.id
      ? { ...faction, isKing: true, rank: "king" }
      : faction),
    territories,
    worldTiles: initial.worldTiles.map((tile) => ({ ...tile, ownerFactionId: player.id })),
    marches: [],
  };
  assert.equal(isGameState(crowned), true, "release victory fixture must be a valid schema-v3 state");

  const eligibility = checkHegemonyVictory(crowned, player.id);
  assert.equal(eligibility.eligible, true, "crowned faction controlling every climate zone with no hostile territory/march must qualify");
  assert.deepEqual(eligibility.controlledRegions, [...CLIMATE_ZONES]);

  const hostileId = initial.factions.find((faction) => faction.id !== player.id)?.id;
  assert.ok(hostileId);
  const incomplete = {
    ...crowned,
    territories: crowned.territories.map((territory, index) => index === 0
      ? { ...territory, ownerFactionId: hostileId } : territory),
  };
  assert.equal(checkHegemonyVictory(incomplete, player.id).eligible, false,
    "a hostile faction retaining territory must prevent hegemony victory");

  const won = recordHegemonyVictory(crowned);
  assert.ok(won.victory, "eligible game must record a victory");
  assert.equal(won.victory.winnerFactionId, player.id);
  assert.equal(won.chronicle.at(-1)?.type, "hegemony_victory");
  assert.equal(isGameState(won), true, "victory result must remain a valid GameState");
  assert.strictEqual(recordHegemonyVictory(won), won, "victory recording must be idempotent");

  const victoryDuringAdvanceStore = createGameStore(crowned);
  const victoryDuringAdvance = victoryDuringAdvanceStore.dispatch({ type: "AdvanceTick", dtSeconds: 120 });
  assert.equal(victoryDuringAdvance.ok, true, "the tick that achieves victory must complete successfully");
  const victoryDuringAdvanceState = victoryDuringAdvanceStore.getSnapshot();
  assert.ok(victoryDuringAdvanceState.victory, "hegemony reached during a multi-step advance must record victory");
  assert.equal(victoryDuringAdvanceState.elapsedSeconds, victoryDuringAdvanceState.victory.achievedAtSeconds,
    "a multi-step advance must stop immediately at the victory tick");

  const completedStore = createGameStore(won);
  const completedSnapshot = completedStore.getSnapshot();
  const postVictoryTick = completedStore.dispatch({ type: "AdvanceTick", dtSeconds: 60 });
  assert.equal(postVictoryTick.ok, false, "a completed campaign must reject further simulation ticks");
  assert.strictEqual(completedStore.getSnapshot(), completedSnapshot,
    "post-victory commands must not mutate the completed campaign");
  const postVictoryBuild = completedStore.dispatch({
    type: "EnqueueBuilding", factionId: player.id, buildingType: "farm", queueId: "after-victory",
  });
  assert.equal(postVictoryBuild.ok, false, "a completed campaign must reject new gameplay commands");

  const exported = exportGameState(won);
  const restored = importGameState(exported);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(won)),
    "release save round-trip must preserve victory and Chronicle state");
  assert.equal(isGameState(restored), true);

  console.log("Phase 15 release readiness: PASS");
  console.log("Checks: schema-v4 new-game fixture, all-climate hegemony, hostile holdout rejection, idempotent victory, terminal command lock, stop-on-victory tick, portable save round-trip.");
} finally {
  await server.close();
}
