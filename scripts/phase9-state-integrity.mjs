import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { generateWorld } = await load("/src/core/worldGen.ts");
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { isGameState, serializeGameState, deserializeGameState } = await load("/src/core/storage.ts");
  const { dispatchMarch } = await load("/src/core/march.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { tickEconomy } = await load("/src/core/economy.ts");

  const seed = "phase9-state-integrity";
  const worldA = generateWorld(seed);
  const worldB = generateWorld(seed);
  const otherWorld = generateWorld(seed + "-different");
  assert.deepEqual(worldA, worldB, "same seed must produce an identical complete world");
  assert.notDeepEqual(worldA.tiles, otherWorld.tiles, "different seeds should alter deterministic terrain");
  assert.equal(worldA.tiles.length, worldA.width * worldA.height);
  assert.equal(new Set(worldA.tiles.map((tile) => tile.x + "," + tile.y)).size, worldA.tiles.length);

  const allLocations = [
    ...worldA.villages.map((item) => item.position),
    ...worldA.ruins.map((item) => item.position),
    ...worldA.factionSpawns.map((item) => item.position),
  ];
  assert.equal(new Set(allLocations.map((point) => point.x + "," + point.y)).size, allLocations.length,
    "villages, ruins and faction spawns must not overlap");
  assert.ok(allLocations.every((point) => point.x >= 0 && point.x < worldA.width
    && point.y >= 0 && point.y < worldA.height), "all generated locations must be in bounds");

  const initial = createInitialState({ seed });
  assert.equal(isGameState(initial), true, "new game must satisfy the complete state contract");
  assert.equal(initial.worldTiles.length, initial.worldWidth * initial.worldHeight);
  assert.equal(initial.factions.length, worldA.factionSpawns.length);

  const saved = serializeGameState(initial);
  const restored = deserializeGameState(saved);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(initial)),
    "schema-v3 save/load must preserve the complete JSON-serializable game state");
  assert.equal(isGameState(restored), true);

  const player = initial.factions.find((faction) => !faction.aiControlled);
  assert.ok(player, "fixture requires a player faction");
  const playerCapital = initial.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(playerCapital, "fixture requires a player capital");

  const adjacentLand = [
    { x: playerCapital.position.x + 1, y: playerCapital.position.y },
    { x: playerCapital.position.x - 1, y: playerCapital.position.y },
    { x: playerCapital.position.x, y: playerCapital.position.y + 1 },
    { x: playerCapital.position.x, y: playerCapital.position.y - 1 },
  ].find((position) => initial.worldTiles.some((tile) =>
    tile.x === position.x && tile.y === position.y && tile.terrain !== "ocean" && tile.terrain !== "shallow_water"));
  assert.ok(adjacentLand, "player capital must have an adjacent land tile for the march fixture");
  const destination = adjacentLand;
  const armed = {
    ...initial,
    factions: initial.factions.map((faction) => faction.id === player.id
      ? { ...faction, units: { ...faction.units, spearman: 1 } }
      : faction),
    territories: initial.territories.map((territory) => territory.id === playerCapital.id
      ? { ...territory, combatState: { ...territory.combatState,
        localGarrison: { spearman: 1, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } }
      : territory),
  };
  const marching = dispatchMarch(armed, {
    id: "phase9-valid-march",
    factionId: player.id,
    destination,
    units: { spearman: 1 },
  });
  assert.equal(isGameState(marching), true, "valid path-bearing march must satisfy the state contract");

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const invalidCases = [];

  const unknownTileOwner = clone(initial);
  unknownTileOwner.worldTiles[0].ownerFactionId = "missing-faction";
  invalidCases.push(["unknown tile owner", unknownTileOwner]);

  const outOfBoundsTerritory = clone(initial);
  outOfBoundsTerritory.territories[0].position.x = initial.worldWidth;
  invalidCases.push(["out-of-bounds territory", outOfBoundsTerritory]);

  const duplicateTerritory = clone(initial);
  duplicateTerritory.territories[1].id = duplicateTerritory.territories[0].id;
  invalidCases.push(["duplicate territory ID", duplicateTerritory]);

  const duplicateFaction = clone(initial);
  duplicateFaction.factions.push(clone(duplicateFaction.factions[0]));
  invalidCases.push(["duplicate faction ID", duplicateFaction]);

  const unknownMarchFaction = clone(marching);
  unknownMarchFaction.marches[0].factionId = "missing-faction";
  invalidCases.push(["unknown march faction", unknownMarchFaction]);

  const invalidMarchPath = clone(marching);
  invalidMarchPath.marches[0].pathTileKeys = [
    invalidMarchPath.marches[0].origin.x + "," + invalidMarchPath.marches[0].origin.y,
    (invalidMarchPath.marches[0].origin.x + 2) + "," + invalidMarchPath.marches[0].origin.y,
  ];
  invalidCases.push(["non-cardinal march path", invalidMarchPath]);

  const changedTerrain = clone(initial);
  changedTerrain.worldTiles[0].terrain = changedTerrain.worldTiles[0].terrain === "forest" ? "desert" : "forest";
  invalidCases.push(["terrain inconsistent with seed", changedTerrain]);

  const first = initial.factions[0].id;
  const second = initial.factions[1].id;
  const relation = (overlordFactionId, vassalFactionId) => ({
    overlordFactionId,
    vassalFactionId,
    tributeRate: 0.2,
    tributeIntervalSeconds: 3600,
    nextTributeAt: 3600,
    tributePolicy: "standard",
    discontent: 0,
  });
  const cyclicVassalage = clone(initial);
  cyclicVassalage.vassalRelations = [relation(first, second), relation(second, first)];
  invalidCases.push(["cyclic vassal hierarchy", cyclicVassalage]);

  const danglingVassalTarget = clone(initial);
  danglingVassalTarget.vassalRelations = [{
    ...relation(first, second),
    pendingAttackTargetTerritoryId: "missing-territory",
  }];
  invalidCases.push(["unknown pending attack target", danglingVassalTarget]);

  for (const [label, invalid] of invalidCases) {
    assert.equal(isGameState(invalid), false, label + " must be rejected");
    assert.throws(() => serializeGameState(invalid), undefined, label + " must not be serializable");
  }

  const tickA = tickSimulation(initial, { dtSeconds: 60 });
  const tickB = tickSimulation(initial, { dtSeconds: 60 });
  assert.deepEqual(tickA.state, tickB.state, "same state and time step must remain deterministic");
  assert.equal(isGameState(tickA.state), true, "simulation output must satisfy the state contract");

  const economy = tickEconomy(initial, 3600);
  assert.equal(isGameState(economy.state), true, "economy output must satisfy the state contract");
  for (const faction of economy.state.factions) {
    for (const amount of Object.values(faction.resources)) {
      assert.ok(Number.isFinite(amount) && amount >= 0, "economy must never create negative or non-finite resources");
    }
  }

  console.log("Phase 9 state integrity: PASS");
  console.log("Checks: deterministic world, unique in-bounds locations, save round-trip, valid march path,");
  console.log("cross-entity references, deterministic simulation, non-negative economy, corrupted-state rejection.");
} finally {
  await server.close();
}
