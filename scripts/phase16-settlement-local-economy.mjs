import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState, PROVISIONAL_START_RESOURCES } = await load("/src/core/newGame.ts");
  const { tickEconomy, calculateEconomyRates, calculateSettlementEconomyRates, exchangeMarketResources } = await load("/src/core/economy.ts");
  const { enqueueBuilding, enqueueUnitTraining, tickQueues, getBuildingConstructionCost } = await load("/src/core/queues.ts");
  const { findMarchPath } = await load("/src/core/pathfinding.ts");
  const { CAMPAIGN_BALANCE } = await load("/src/core/balance/campaignBalance.ts");
  const { BASE_UNIT_ARCHETYPES } = await load("/src/core/balance/unitArchetypes.ts");
  assert.equal(BASE_UNIT_ARCHETYPES.spearman.cost.wood, 20);
  assert.equal(BASE_UNIT_ARCHETYPES.catapult.cost.food, 40);
  const { isGameState } = await load("/src/core/storage.ts");
  const { createGameStore } = await load("/src/core/store.ts");
  const { executeFactionCommand } = await load("/src/core/factionCommand.ts");
  const { dispatchResourceTransport, tickResourceTransports } = await load("/src/core/resourceTransport.ts");
  const { dispatchAILogistics } = await load("/src/core/aiFactions.ts");

  const { generateContinentalWorld } = await load("/src/core/worldGen.ts");
  const terrainAudit = generateContinentalWorld("phase16-natural-continent", { terrainRevision: "v4" });
  const terrainAuditRepeat = generateContinentalWorld("phase16-natural-continent", { terrainRevision: "v4" });
  assert.deepEqual(terrainAudit.tiles, terrainAuditRepeat.tiles, "natural terrain must remain deterministic");
  const terrainCounts = terrainAudit.tiles.reduce((counts, tile) => {
    counts[tile.terrain] = (counts[tile.terrain] ?? 0) + 1;
    return counts;
  }, {});
  assert.ok((terrainCounts.grassland ?? 0) > 0, "continent must contain broad plains");
  assert.ok((terrainCounts.mountain ?? 0) + (terrainCounts.snow_mountain ?? 0) + (terrainCounts.desert_mountain ?? 0) > 0, "continent must contain mountain ranges");
  assert.ok((terrainCounts.river ?? 0) > 0, "mountain headwaters must connect to rivers");
  assert.ok((terrainCounts.forest ?? 0) + (terrainCounts.jungle ?? 0) > 0, "rainfall must create forest regions");
  assert.ok(new Set(terrainAudit.tiles.map(tile => tile.climateZone)).size === 4, "all four lore regions must remain represented");
  const initial = createInitialState({ seed: "phase16-settlement-local-economy" });
  assert.deepEqual(getBuildingConstructionCost("farm", 1), { wood: 30, stone: 10 });
  assert.deepEqual(getBuildingConstructionCost("farm", 2), { wood: 44, stone: 15 });
  assert.throws(() => getBuildingConstructionCost("farm", 0));
  // Audit the complete ordinary construction and recruitment catalog.
  const { BUILDING_QUEUE_RULES, UNIT_QUEUE_RULES } = await load("/src/core/queues.ts");
  for (const [building, rule] of Object.entries(BUILDING_QUEUE_RULES)) {
    let previous = {};
    for (let level = 1; level <= 8; level++) {
      const { cost, durationSeconds } = rule(level);
      assert.ok(Number.isSafeInteger(durationSeconds) && durationSeconds > 0);
      assert.ok(Object.values(cost).every(n => Number.isSafeInteger(n) && n >= 0));
      for (const [resource, amount] of Object.entries(previous)) {
        assert.ok(cost[resource] > amount, building + " cost must increase at level " + level);
      }
      previous = cost;
    }
  }
  const catalogPlayer = initial.factions.find(faction => !faction.aiControlled);
  const catalogCapital = initial.territories.find(t => t.ownerFactionId === catalogPlayer.id && t.kind === "capital");
  const stock = { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 };
  const catalogState = {
    ...initial,
    territories: initial.territories.map(t => t.id !== catalogCapital.id ? t : {
      ...t, economyState: { ...t.economyState, resources: stock },
      combatState: { ...t.combatState, localBuildings: {
        ...t.combatState.localBuildings, barracks: 1, stable: 1, siege_workshop: 1,
      } },
    }),
  };
  for (const [unit, rule] of Object.entries(UNIT_QUEUE_RULES)) {
    const quantity = 3;
    assert.ok(Number.isSafeInteger(rule.durationSeconds) && rule.durationSeconds > 0);
    assert.ok(Object.values(rule.cost).every(n => Number.isSafeInteger(n) && n >= 0));
    const queued = enqueueUnitTraining(catalogState, catalogPlayer.id, unit, quantity, "audit-" + unit);
    const local = queued.territories.find(t => t.id === catalogCapital.id).economyState;
    assert.equal(local.unitQueue[0].remainingSeconds, rule.durationSeconds * quantity);
    for (const [resource, amount] of Object.entries(stock)) {
      assert.equal(local.resources[resource], amount - (rule.cost[resource] ?? 0) * quantity);
    }
    const completed = tickQueues(queued, rule.durationSeconds * quantity).state;
    assert.equal(completed.territories.find(t => t.id === catalogCapital.id).combatState.localGarrison[unit], quantity);
  }
  const land = initial.worldTiles.find((tile) => !["ocean", "shallow_water"].includes(tile.terrain));
  const destination = initial.worldTiles.find((tile) => tile.x === land.x + 1 && tile.y === land.y);
  if (destination && !["ocean", "shallow_water"].includes(destination.terrain)) {
    const route = findMarchPath(initial, land, destination);
    assert.ok(route);
    const expected = [...route];
    route.reverse();
    assert.deepEqual(findMarchPath(initial, land, destination), expected,
      "cached routes must not be mutated by callers");
  }
  const neutralVillages = initial.territories.filter(t => t.kind === "village" && t.ownerFactionId === null);
  const cycle = CAMPAIGN_BALANCE.neutralVillages.flatMap(t => Array(t.weight).fill(t));
  neutralVillages.forEach((village, i) => {
    const tier = cycle[(i * 7) % cycle.length];
    assert.equal(village.economyState.population, tier.population);
    assert.equal(village.combatState.loyalty, tier.loyalty);
    assert.equal(village.combatState.localGarrison.spearman, tier.spearman);
    assert.equal(village.combatState.localGarrison.archer, tier.archer);
    assert.equal(village.combatState.localGarrison.cavalry, tier.cavalry);
    assert.equal(village.combatState.wallLevel, tier.wall);
  });
  // Turn-balance baseline: every playable faction starts from the same economy,
  // with no free troops and a deterministic one-hour local production step.
  const { TURN_GAME_SECONDS } = await load("/src/core/timeStep.ts");
  assert.equal(TURN_GAME_SECONDS, 3600);
  for (const faction of initial.factions) {
    const owned = initial.territories.filter(t => t.ownerFactionId === faction.id);
    assert.equal(owned.length, 1, "each faction must start with only its capital");
    const start = owned[0];
    assert.equal(start.kind, "capital");
    assert.equal(start.economyState.population, CAMPAIGN_BALANCE.start.capitalPopulation);
    assert.deepEqual(start.economyState.resources, CAMPAIGN_BALANCE.start.resources);
    assert.deepEqual(start.economyState.storageCapacity, CAMPAIGN_BALANCE.start.storage);
    assert.equal(Object.values(start.combatState.localGarrison).reduce((sum, n) => sum + n, 0), CAMPAIGN_BALANCE.start.spearmen);
  }
  assert.ok(Object.values(CAMPAIGN_BALANCE.production).every(n => Number.isFinite(n) && n > 0));
  assert.ok(Object.entries(CAMPAIGN_BALANCE.start.resources).every(([key, value]) =>
    value >= 0 && value <= CAMPAIGN_BALANCE.start.storage[key]));
  assert.ok(CAMPAIGN_BALANCE.neutralVillages.every(t =>
    t.weight > 0 && t.loyalty > 0 && t.loyalty <= 100 &&
    [t.spearman, t.archer, t.cavalry, t.wall].every(n => Number.isInteger(n) && n >= 0)));
  // Audit twelve complete economy turns across independently generated worlds.
  // No balance values are changed by this test; it records the current baseline.
  for (const seed of ["turn-balance-1", "turn-balance-2", "turn-balance-3"]) {
    let world = createInitialState({ seed });
    for (let turn = 1; turn <= 12; turn += 1) {
      world = tickEconomy(world, TURN_GAME_SECONDS).state;
      for (const faction of world.factions) {
        const capital = world.territories.find(t => t.ownerFactionId === faction.id && t.kind === "capital");
        assert.ok(capital, "capital must remain available during economy-only simulation");
        for (const [resource, amount] of Object.entries(capital.economyState.resources)) {
          assert.ok(Number.isFinite(amount) && amount >= 0 &&
            amount <= capital.economyState.storageCapacity[resource],
            `seed ${seed}, turn ${turn}, ${resource} must remain within storage limits`);
        }
      }
    }
  }
  const player = initial.factions.find((faction) => !faction.aiControlled);
  assert.ok(player);
  const capital = initial.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(capital?.economyState && capital.combatState);
  const aiFaction = initial.factions.find((faction) => faction.aiControlled);
  const aiCapital = initial.territories.find((territory) =>
    territory.ownerFactionId === aiFaction?.id && territory.kind === "capital");
  assert.ok(aiFaction && aiCapital?.economyState && aiCapital.combatState);

  // Player store dispatch and AI order application share one validated command executor.
  const sharedBuildCommand = {
    type: "EnqueueBuilding",
    factionId: player.id,
    buildingType: "farm",
    queueId: "phase16-shared-player-build",
    settlementId: capital.id,
  };
  const sharedBuildExecution = executeFactionCommand(initial, sharedBuildCommand);
  assert.equal(sharedBuildExecution.ok, true,
    sharedBuildExecution.ok ? "shared faction construction accepted" : `shared faction construction rejected: ${sharedBuildExecution.detail}`);
  const sharedBuildStore = createGameStore(initial);
  const sharedBuildDispatch = sharedBuildStore.dispatch(sharedBuildCommand);
  assert.equal(sharedBuildDispatch.ok, true,
    sharedBuildDispatch.ok ? "public player construction accepted" : `public player construction rejected: ${sharedBuildDispatch.detail}`);
  assert.deepEqual(sharedBuildStore.getSnapshot(), sharedBuildExecution.state,
    "player store dispatch and the shared AI/player executor must produce identical construction state");

  const sharedRejectedBuild = executeFactionCommand({
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: { ...territory.economyState,
        resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 } },
    })),
  }, sharedBuildCommand);
  assert.equal(sharedRejectedBuild.ok, false,
    "the shared executor must reject an unaffordable command before state mutation");

  // Player and AI marches must enter the same Combat V2 arrival resolver.
  // Mirror the same neutral-village assault with identical unit stacks; only
  // the attacking faction and its owned capital differ.
  const neutralBattleTarget = initial.territories.find((territory) =>
    territory.kind === "village" && territory.ownerFactionId === null);
  assert.ok(aiCapital?.combatState && neutralBattleTarget);
  const { dispatchMarchToTerritory } = await load("/src/core/march.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const makeBattleFixture = (attackerFactionId, originId) => ({
    ...initial,
    factions: initial.factions.map((faction) => faction.id === aiFaction.id
      ? { ...faction, nextAiDecisionAt: 999999 }
      : faction),
    territories: initial.territories.map((territory) => territory.id !== originId ? territory : {
      ...territory,
      combatState: { ...territory.combatState, localGarrison: { spearman: 10 } },
    }),
  });
  const runParityBattle = (attackerFactionId, originId, marchId) => {
    const fixture = makeBattleFixture(attackerFactionId, originId);
    const dispatched = dispatchMarchToTerritory(fixture, {
      id: marchId,
      factionId: attackerFactionId,
      targetTerritoryId: neutralBattleTarget.id,
      originTerritoryId: originId,
      units: { spearman: 10 },
      combatOrder: "assault",
    });
    const march = dispatched.marches.find((item) => item.id === marchId);
    assert.ok(march, "both factions must create the same canonical outbound march");
    const arrival = tickSimulation(dispatched, { dtSeconds: march.remainingSeconds });
    assert.equal(arrival.resolvedBattles.length, 1,
      "both player and AI arrivals must be resolved by the shared simulation combat stage");
    const battle = arrival.resolvedBattles[0];
    const target = arrival.state.territories.find((item) => item.id === neutralBattleTarget.id);
    const survivors = 10 - battle.attackerLosses;
    if (target.ownerFactionId === attackerFactionId) {
      assert.equal(arrival.state.marches.some((item) => item.id === marchId), false,
        "successful conquest must consume the march");
      assert.equal(target.combatState.localGarrison.spearman ?? 0, survivors,
        "conquest survivors must station in the captured settlement");
      const origin = arrival.state.territories.find((item) => item.id === originId);
      assert.equal(origin.combatState.localGarrison.spearman ?? 0, 0);
    } else if (survivors > 0) {
      const returning = arrival.state.marches.find((item) => item.id === marchId);
      assert.equal(returning?.status, "returning");
      const returned = tickSimulation(arrival.state, { dtSeconds: returning.remainingSeconds });
      const origin = returned.state.territories.find((item) => item.id === originId);
      assert.equal(origin.combatState.localGarrison.spearman ?? 0, survivors);
    }
    const returnedSpearmen = survivors;
    return { battle, returnedSpearmen };
  };
  const playerRun = runParityBattle(player.id, capital.id, "phase16-faction-parity-battle");
  const aiRun = runParityBattle(aiFaction.id, aiCapital.id, "phase16-faction-parity-battle");
  const playerBattle = playerRun.battle;
  const aiBattle = aiRun.battle;
  assert.deepEqual(
    { winner: playerBattle.winner, captured: playerBattle.captured,
      attackerLosses: playerBattle.attackerLosses, defenderLosses: playerBattle.defenderLosses },
    { winner: aiBattle.winner, captured: aiBattle.captured,
      attackerLosses: aiBattle.attackerLosses, defenderLosses: aiBattle.defenderLosses },
    "identical player and AI forces must receive identical Combat V2 results against the same neutral settlement",
  );
  assert.equal(playerRun.returnedSpearmen, aiRun.returnedSpearmen,
    "identical player and AI forces must return the same surviving garrison to their original settlements");

  // Ancient-ruin guardian battles must also use the same Combat V2 arrival path
  // for players and AI, preserving the relic excavation transition.
  const neutralRuin = initial.territories.find((territory) =>
    territory.kind === "ruin" && territory.ownerFactionId === null && territory.imperialLegacyId);
  assert.ok(neutralRuin, "new worlds must contain an unclaimed ruin with an imperial legacy");
  const ruinLegacy = {
    id: neutralRuin.imperialLegacyId,
    name: "Phase 16 Guardian Test Legacy",
    regionId: "phase16-test-region",
    specialUnitId: "phase16-test-special-unit",
    relic: { id: "phase16-test-relic", name: "Phase 16 Test Relic", effects: [] },
  };
  const runRuinParityBattle = (attackerFactionId, originId, marchId) => {
    const fixture = {
      ...initial,
      factions: initial.factions.map((faction) => ({
        ...faction,
        ...(faction.aiControlled ? { nextAiDecisionAt: 999999 } : {}),
      })),
      territories: initial.territories.map((territory) => territory.id !== originId ? territory : ({
        ...territory,
        combatState: { ...territory.combatState, localGarrison: { cavalry: 1000 } },
      })),
    };
    const dispatched = dispatchMarchToTerritory(fixture, {
      id: marchId,
      factionId: attackerFactionId,
      targetTerritoryId: neutralRuin.id,
      originTerritoryId: originId,
      units: { cavalry: 1000 },
      combatOrder: "assault",
    });
    const march = dispatched.marches.find((item) => item.id === marchId);
    assert.ok(march, "player and AI must dispatch the same canonical ruin assault");
    const arrival = tickSimulation(dispatched, {
      dtSeconds: march.remainingSeconds,
      imperialLegacies: [ruinLegacy],
    });
    assert.equal(arrival.resolvedBattles.length, 1,
      "ancient-ruin guardian arrival must resolve through the central Combat V2 stage");
    const battle = arrival.resolvedBattles[0];
    assert.equal(battle.winner, "attacker",
      "the deliberately overwhelming test force must defeat the canonical ruin guardian stack");
    assert.equal(battle.captured, false,
      "defeating guardians must start relic excavation rather than capture the ruin as a village");
    const resolvedRuin = arrival.state.territories.find((item) => item.id === neutralRuin.id);
    assert.equal(resolvedRuin.ownerFactionId, null,
      "an excavating ruin must remain neutral until its relic excavation completes");
    assert.equal(resolvedRuin.relicExcavation?.factionId, attackerFactionId,
      "the winning faction must own the active relic excavation");
    assert.equal(resolvedRuin.relicExcavation?.startedByMarchId, marchId,
      "the excavation must retain the originating assault identity");
    assert.ok(arrival.state.combatReplays?.some((serialized) => {
      const replay = JSON.parse(serialized);
      return replay.input?.command?.targetTerritoryId === neutralRuin.id
        && replay.input?.command?.ownerFactionId === attackerFactionId;
    }), "the guardian battle must persist its verifiable Combat V2 replay");
    assert.equal(isGameState(arrival.state), true,
      "ancient-ruin combat and excavation must preserve canonical GameState validity");
    return {
      winner: battle.winner,
      attackerLosses: battle.attackerLosses,
      defenderLosses: battle.defenderLosses,
      excavationSeconds: resolvedRuin.relicExcavation.remainingSeconds,
    };
  };
  const playerRuinBattle = runRuinParityBattle(player.id, capital.id, "phase16-player-ruin-guardian");
  const aiRuinBattle = runRuinParityBattle(aiFaction.id, aiCapital.id, "phase16-ai-ruin-guardian");
  assert.deepEqual(playerRuinBattle, aiRuinBattle,
    "identical player and AI forces must receive identical Combat V2 guardian results and excavation duration");

  assert.ok(initial.territories.every((territory) => territory.economyState),
    "new games must persist an independent economy record for every settlement");
  assert.deepEqual(capital.economyState.resources, PROVISIONAL_START_RESOURCES,
    "the initial player treasury must be seeded into the capital stockpile");
  const neutral = initial.territories.find((territory) => territory.kind === "village");
  assert.ok(neutral?.economyState);
  assert.deepEqual(neutral.economyState.resources, { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 },
    "unowned villages must not inherit any faction stockpile");

  const economyFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: {
        ...territory.economyState,
        resources: { wood: 0, stone: 0, iron: 0, food: 100, gold: 0 },
        population: 1000,
        lordCastleLevel: 1,
      },
      combatState: {
        ...territory.combatState,
        localBuildings: { ...territory.combatState.localBuildings, lumber_mill: 2 },
        localGarrison: { spearman: 5 },
      },
    })),
  };
  const rates = calculateEconomyRates(economyFixture);
  assert.equal(rates[player.id].wood, 2 * CAMPAIGN_BALANCE.production.lumber_mill, "resource production must use the capital's local lumber mill level");
  assert.equal(rates[player.id].food, -5, "food upkeep must be charged against the local garrison");
  assert.equal(rates[player.id].gold, 15, "gold income must derive from local population and lord-castle level");
  const economyTick = tickEconomy(economyFixture, 3600);
  const progressedCapital = economyTick.state.territories.find((territory) => territory.id === capital.id);
  assert.equal(progressedCapital.economyState.resources.wood, 2 * CAMPAIGN_BALANCE.production.lumber_mill);
  assert.equal(progressedCapital.economyState.resources.food, 95);
  assert.equal(progressedCapital.economyState.resources.gold, 15);
  assert.equal(economyTick.state.territories.find((territory) => territory.id === neutral.id)
    .economyState.resources.wood, 0, "one settlement's production must never leak into another stockpile");
  assert.equal(isGameState(economyTick.state), true);
  // One full turn must equal two half-turn economy steps without rounding drift.
  const halfTurn = tickEconomy(tickEconomy(economyFixture, TURN_GAME_SECONDS / 2).state, TURN_GAME_SECONDS / 2).state;
  const halfCapital = halfTurn.territories.find(t => t.id === capital.id);
  assert.deepEqual(halfCapital.economyState.resources, progressedCapital.economyState.resources,
    "turn economy must be independent of time-step partitioning");
  assert.deepEqual(tickEconomy(economyFixture, TURN_GAME_SECONDS).state,
    tickEconomy(economyFixture, TURN_GAME_SECONDS).state,
    "turn economy must be deterministic for identical input");


  const vasquezFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: {
        ...territory.economyState,
        resources: { ...territory.economyState.resources, gold: 10 },
        population: 0,
        lordCastleLevel: 0,
      },
      combatState: {
        ...territory.combatState,
        localGarrison: { house_special_09: 10 },
      },
    })),
  };
  const vasquezRates = calculateSettlementEconomyRates(vasquezFixture, capital.id);
  assert.equal(vasquezRates.gold, -2,
    "Vasquez S5 must consume 0.2 gold per unit per game hour from its local settlement");
  assert.equal(vasquezRates.food, -10,
    "Vasquez's canonical food upkeep must remain active alongside S5 gold upkeep");
  const vasquezTick = tickEconomy(vasquezFixture, 3600).state.territories.find((territory) => territory.id === capital.id);
  assert.equal(vasquezTick.economyState.resources.gold, 8,
    "S5 gold upkeep must be debited by the settlement-local economy tick");

  const cappedFixture = {
    ...economyFixture,
    territories: economyFixture.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, wood: territory.economyState.storageCapacity.wood - 1 } },
    })),
  };
  const capped = tickEconomy(cappedFixture, 3600).state.territories.find((territory) => territory.id === capital.id);
  assert.equal(capped.economyState.resources.wood, capped.economyState.storageCapacity.wood,
    "local production must respect the settlement's storage capacity");

  const marketFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, gold: 100, wood: 0 } },
      combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, trading_post: 1 } },
    })),
  };
  const exchanged = exchangeMarketResources(marketFixture, player.id, "wood", 1, capital.id);
  const exchangedCapital = exchanged.territories.find((territory) => territory.id === capital.id);
  assert.equal(exchangedCapital.economyState.resources.gold, 90);
  assert.equal(exchangedCapital.economyState.resources.wood, 15);

  const transportTarget = initial.territories.find((territory) =>
    territory.kind === "village" && territory.id !== capital.id);
  assert.ok(transportTarget?.economyState && transportTarget.combatState);
  const transportFixture = {
    ...initial,
    territories: initial.territories.map((territory) => {
      if (territory.id === capital.id) return {
        ...territory,
        economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, wood: 100 } },
        combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, trading_post: 1 } },
      };
      if (territory.id === transportTarget.id) return {
        ...territory,
        ownerFactionId: player.id,
        economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, wood: 750 } },
        combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, lumber_mill: 1 } },
      };
      return territory;
    }),
  };
  const dispatched = dispatchResourceTransport(transportFixture, player.id, capital.id, transportTarget.id,
    { wood: 40 }, "phase16-convoy");
  const convoy = dispatched.resourceTransports[0];
  assert.equal(dispatched.territories.find((territory) => territory.id === capital.id).economyState.resources.wood, 60,
    "dispatch must debit cargo immediately from the origin stockpile");
  assert.equal(convoy.status, "outbound");
  assert.equal(isGameState(dispatched), true, "active convoys must be serializable and valid");
  const duringTransit = tickEconomy(dispatched, 3600).state;
  const destinationCapacity = transportTarget.economyState.storageCapacity.wood;
  const expectedInTransitWood = Math.min(destinationCapacity - 40, 750 + CAMPAIGN_BALANCE.production.lumber_mill);
  assert.equal(duringTransit.territories.find((territory) => territory.id === transportTarget.id).economyState.resources.wood, expectedInTransitWood,
    "incoming cargo must reserve destination capacity against local production");
  const arrived = tickResourceTransports(duringTransit, convoy.travelSeconds + 1);
  assert.equal(arrived.resourceTransports.length, 0, "arrived convoy must be removed exactly once");
  assert.equal(arrived.territories.find((territory) => territory.id === transportTarget.id).economyState.resources.wood, expectedInTransitWood + 40,
    "arrival must deliver the full reserved cargo without exceeding storage capacity");
  assert.equal(isGameState(arrived), true);

  const lostDestination = {
    ...dispatched,
    territories: dispatched.territories.map((territory) => territory.id === transportTarget.id
      ? { ...territory, ownerFactionId: null } : territory),
  };
  const returnedLeg = tickResourceTransports(lostDestination, convoy.travelSeconds + 1);
  assert.equal(returnedLeg.resourceTransports[0].status, "returning",
    "a convoy whose destination changed ownership must return rather than deliver");
  const returned = tickResourceTransports(returnedLeg, convoy.travelSeconds + 1);
  assert.equal(returned.resourceTransports.length, 0);
  assert.equal(returned.territories.find((territory) => territory.id === capital.id).economyState.resources.wood, 100,
    "failed delivery must return cargo to the origin stockpile");


  // AI uses the same validated transport dispatcher, with deterministic local-stockpile triage.
  const aiDestination = initial.territories.find((territory) =>
    territory.ownerFactionId === null && territory.kind === "village");
  assert.ok(aiFaction && aiCapital?.economyState && aiCapital.combatState && aiDestination?.economyState);
  const aiLogisticsFixture = {
    ...initial,
    territories: initial.territories.map((territory) => {
      if (territory.id === aiCapital.id) return {
        ...territory,
        economyState: { ...territory.economyState, resources: { wood: 500, stone: 0, iron: 0, food: 0, gold: 0 } },
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, trading_post: 1 } },
      };
      if (territory.id === aiDestination.id) return {
        ...territory,
        ownerFactionId: aiFaction.id,
        economyState: { ...territory.economyState,
          resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 } },
      };
      return territory;
    }),
  };
  const aiLogistics = dispatchAILogistics(aiLogisticsFixture, aiFaction.id, 300);
  assert.equal(aiLogistics.event?.kind, "ai_resource_transport_dispatched",
    "AI must dispatch a convoy when a market settlement has surplus and another settlement has a deficit");
  assert.equal(aiLogistics.event?.resource, "wood");
  assert.equal(aiLogistics.event?.amount, 250,
    "AI convoy must preserve the origin's 25% reserve and target the 50% stock threshold");
  assert.equal(aiLogistics.state.resourceTransports.length, 1);
  assert.equal(aiLogistics.state.territories.find((territory) => territory.id === aiCapital.id)
    .economyState.resources.wood, 250);
  assert.equal(isGameState(aiLogistics.state), true);
  const aiLogisticsBlocked = dispatchAILogistics(aiLogistics.state, aiFaction.id, 600);
  assert.equal(aiLogisticsBlocked.event, undefined,
    "AI must not create repeated convoys while its previous convoy is still active");
  assert.deepEqual(aiLogisticsBlocked.state, aiLogistics.state,
    "a blocked AI logistics decision must be a pure no-op");

  // Exercise the AI logistics decision through the same public simulation/store path used in play.
  // The AI tick must create a real outbound convoy, not merely pass the standalone helper test.
  const aiLogisticsStore = createGameStore(aiLogisticsFixture);
  const aiLogisticsTick = aiLogisticsStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(aiLogisticsTick.ok, true,
    aiLogisticsTick.detail ?? "the public simulation tick must accept an AI logistics step");
  const integratedAIConvoy = aiLogisticsStore.getSnapshot().resourceTransports
    .find((item) => item.factionId === aiFaction.id);
  assert.ok(integratedAIConvoy,
    "the central simulation tick must run AI logistics and create an outbound convoy");
  assert.equal(integratedAIConvoy.status, "outbound");
  assert.equal(integratedAIConvoy.originSettlementId, aiCapital.id);
  assert.equal(integratedAIConvoy.destinationSettlementId, aiDestination.id);
  assert.ok(aiLogisticsTick.report?.vassalEvents?.some((event) =>
    event.kind === "ai_resource_transport_dispatched"
      && event.transportId === integratedAIConvoy.id),
  "the public command report must expose the AI logistics dispatch event");
  assert.equal(isGameState(aiLogisticsStore.getSnapshot()), true,
    "AI-created convoys must preserve canonical GameState validity");

  const aiArrivalTick = aiLogisticsStore.dispatch({
    type: "AdvanceTick",
    dtSeconds: integratedAIConvoy.remainingSeconds + 1,
    speed: 1,
  });
  assert.equal(aiArrivalTick.ok, true,
    aiArrivalTick.detail ?? "the public simulation tick must accept AI convoy arrival");
  const deliveredAIDestination = aiLogisticsStore.getSnapshot().territories
    .find((item) => item.id === aiDestination.id);
  assert.ok(deliveredAIDestination.economyState.resources.wood >= integratedAIConvoy.cargo.wood,
    "AI convoy cargo must arrive in the destination local wood stockpile through the public simulation path");
  assert.equal(aiLogisticsStore.getSnapshot().resourceTransports
    .some((item) => item.id === integratedAIConvoy.id), false,
  "a delivered AI convoy must be removed exactly once");
  assert.equal(isGameState(aiLogisticsStore.getSnapshot()), true,
    "AI convoy arrival must preserve canonical GameState validity");

  // End-to-end: resources delivered to the AI capital must fund its next autonomous build.
  // The fixture gives the AI a separate market settlement as the source and leaves its
  // capital unable to build until the convoy arrives; no production or balance rules change.
  const aiBuildOrigin = initial.territories.find((territory) =>
    territory.ownerFactionId === null && territory.kind === "village");
  assert.ok(aiBuildOrigin?.economyState && aiBuildOrigin.combatState);
  const capitalBuildingsBeforeBuild = { barracks: 1, lumber_mill: 0 };
  const aiBuildFixture = {
    ...initial,
    territories: initial.territories.map((territory) => {
      if (territory.id === aiCapital.id) return {
        ...territory,
        economyState: {
          ...territory.economyState,
          resources: { ...PROVISIONAL_START_RESOURCES, wood: 0 },
        },
        combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, ...capitalBuildingsBeforeBuild } },
      };
      if (territory.id === aiBuildOrigin.id) return {
        ...territory,
        ownerFactionId: aiFaction.id,
        economyState: {
          ...territory.economyState,
          resources: { wood: 500, stone: 0, iron: 0, food: 0, gold: 0 },
        },
        combatState: {
          ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, trading_post: 1 },
        },
      };
      return territory;
    }),
  };

  const aiBuildStore = createGameStore(aiBuildFixture);
  const aiBuildDispatch = aiBuildStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(aiBuildDispatch.ok, true, aiBuildDispatch.detail ?? "AI setup tick rejected");
  const aiBuildConvoy = aiBuildStore.getSnapshot().resourceTransports
    .find((item) => item.factionId === aiFaction.id);
  assert.ok(aiBuildConvoy, "AI must ship local surplus toward its resource-starved capital");
  assert.equal(aiBuildConvoy.destinationSettlementId, aiCapital.id,
    "AI logistics must select the capital that needs the building resource");
  assert.equal(aiBuildStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id).economyState.resources.wood, 0,
  "the AI capital must remain unable to build before cargo arrival");

  const aiBuildArrival = aiBuildStore.dispatch({
    type: "AdvanceTick", dtSeconds: aiBuildConvoy.remainingSeconds + 1, speed: 1,
  });
  assert.equal(aiBuildArrival.ok, true, aiBuildArrival.detail ?? "AI build convoy arrival rejected");
  const capitalAfterDelivery = aiBuildStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id);
  const deliveredCapitalWood = capitalAfterDelivery.economyState.resources.wood;
  assert.ok(deliveredCapitalWood > 0,
    "AI convoy delivery must add wood to the capital's own stockpile");

  const beforeNextAIDecision = aiBuildStore.getSnapshot();
  const buildingsBeforeDecision = beforeNextAIDecision.territories.find((territory) => territory.id === aiCapital.id).combatState.localBuildings;
  const expectedCapitalBuilding = (buildingsBeforeDecision.barracks ?? 0) < 1 ? "barracks" : "lumber_mill";
  const nextDecisionAt = beforeNextAIDecision.factions
    .find((item) => item.id === aiFaction.id).nextAiDecisionAt;
  const decisionTick = aiBuildStore.dispatch({
    type: "AdvanceTick",
    dtSeconds: Math.max(1, nextDecisionAt - beforeNextAIDecision.elapsedSeconds + 1),
    speed: 1,
  });
  assert.equal(decisionTick.ok, true, decisionTick.detail ?? "AI post-delivery decision tick rejected");
  const capitalAfterAIDecision = aiBuildStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id);
  assert.ok(capitalAfterAIDecision.economyState.buildingQueue
    .some((item) => item.buildingType === expectedCapitalBuilding)
    || (capitalAfterAIDecision.combatState.localBuildings[expectedCapitalBuilding] ?? 0) > (buildingsBeforeDecision[expectedCapitalBuilding] ?? 0),
  "the AI must enqueue its next priority building after the delivered resources become available: " + JSON.stringify({expectedCapitalBuilding, capitalBuildingsBeforeBuild, deliveredCapitalWood, convoy: aiBuildConvoy.cargo, resources: capitalAfterAIDecision.economyState.resources, queue: capitalAfterAIDecision.economyState.buildingQueue, buildings: capitalAfterAIDecision.combatState.localBuildings}));
  assert.ok(capitalAfterAIDecision.economyState.resources.wood < deliveredCapitalWood,
    "the AI building order must debit the delivered wood from the same local capital stockpile");
  assert.equal(isGameState(aiBuildStore.getSnapshot()), true,
    "AI resource-funded construction must preserve canonical GameState validity");

  // End-to-end: AI must use iron delivered to its barracks capital for autonomous recruitment.
  // Keep the source one tile away so the convoy arrives before the next scheduled AI decision.
  const aiRecruitOrigin = initial.territories.find((territory) =>
    territory.ownerFactionId === null && territory.kind === "village" && territory.id !== aiBuildOrigin.id);
  assert.ok(aiRecruitOrigin?.economyState && aiRecruitOrigin.combatState);
  const aiRecruitFixture = {
    ...initial,
    factions: initial.factions.map((faction) => faction.id === aiFaction.id
      ? { ...faction, nextAiDecisionAt: 0 } : faction),
    territories: initial.territories.map((territory) => {
      if (territory.id === aiCapital.id) return {
        ...territory,
        economyState: {
          ...territory.economyState,
          resources: { wood: 500, stone: 300, iron: 0, food: 300, gold: 100 },
        },
        combatState: {
          ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, barracks: 1 },
        },
      };
      if (territory.id === aiRecruitOrigin.id) return {
        ...territory,
        ownerFactionId: aiFaction.id,
        position: { x: aiCapital.position.x + 1, y: aiCapital.position.y },
        economyState: {
          ...territory.economyState,
          resources: { wood: 0, stone: 0, iron: 500, food: 0, gold: 0 },
        },
        combatState: {
          ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, trading_post: 1 },
        },
      };
      return territory;
    }),
  };
  const aiRecruitStore = createGameStore(aiRecruitFixture);
  const aiRecruitSetup = aiRecruitStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(aiRecruitSetup.ok, true,
    aiRecruitSetup.detail ?? "AI recruitment setup tick rejected");
  const aiRecruitConvoy = aiRecruitStore.getSnapshot().resourceTransports
    .find((item) => item.factionId === aiFaction.id);
  assert.ok(aiRecruitConvoy,
    "AI must dispatch iron when its barracks capital cannot afford its normal spearman batch");
  assert.equal(aiRecruitConvoy.destinationSettlementId, aiCapital.id);
  assert.ok(aiRecruitConvoy.cargo.iron >= 10,
    "AI convoy must carry enough iron to fund the standard five-spearman batch");
  assert.equal(aiRecruitStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id).economyState.unitQueue.length, 0,
  "AI must not enqueue recruitment before the required iron arrives");

  const aiRecruitArrival = aiRecruitStore.dispatch({
    type: "AdvanceTick", dtSeconds: aiRecruitConvoy.remainingSeconds + 1, speed: 1,
  });
  assert.equal(aiRecruitArrival.ok, true,
    aiRecruitArrival.detail ?? "AI recruitment convoy arrival rejected");
  const recruitCapitalAfterDelivery = aiRecruitStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id);
  const deliveredIron = recruitCapitalAfterDelivery.economyState.resources.iron;
  assert.ok(deliveredIron >= 10,
    "AI convoy must credit iron to the barracks capital's local stockpile");

  let aiRecruitSnapshot = aiRecruitStore.getSnapshot();
  let untilDecision = aiRecruitSnapshot.factions
    .find((item) => item.id === aiFaction.id).nextAiDecisionAt - aiRecruitSnapshot.elapsedSeconds + 1;
  const aiEconomyDecision = aiRecruitStore.dispatch({
    type: "AdvanceTick", dtSeconds: Math.max(1, untilDecision), speed: 1,
  });
  assert.equal(aiEconomyDecision.ok, true,
    aiEconomyDecision.detail ?? "AI intervening economy decision tick rejected");
  aiRecruitSnapshot = aiRecruitStore.getSnapshot();
  untilDecision = aiRecruitSnapshot.factions
    .find((item) => item.id === aiFaction.id).nextAiDecisionAt - aiRecruitSnapshot.elapsedSeconds + 1;
  const aiTrainingDecision = aiRecruitStore.dispatch({
    type: "AdvanceTick", dtSeconds: Math.max(1, untilDecision), speed: 1,
  });
  assert.equal(aiTrainingDecision.ok, true,
    aiTrainingDecision.detail ?? "AI post-delivery recruitment decision tick rejected");
  const capitalAfterAIRecruitment = aiRecruitStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id);
  const aiRecruitmentOrder = capitalAfterAIRecruitment.economyState.unitQueue
    .find((item) => item.unitType === "spearman");
  assert.ok(aiRecruitmentOrder,
    "AI must enqueue spearmen after delivered iron becomes available at its barracks capital");
  assert.equal(aiRecruitmentOrder.quantity, 5,
    "AI must use its existing standard recruitment batch size");
  assert.ok(capitalAfterAIRecruitment.economyState.resources.iron < deliveredIron,
    "AI recruitment must debit iron from the same local stockpile that received the convoy");
  assert.equal(isGameState(aiRecruitStore.getSnapshot()), true,
    "AI resource-funded recruitment must preserve canonical GameState validity");

  // Complete the AI's real training queue through the public simulation loop.
  // Recruitment is not complete until trained units enter the settlement garrison.
  const aiQueuedTraining = aiRecruitStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id).economyState.unitQueue
    .find((item) => item.unitType === "spearman");
  assert.ok(aiQueuedTraining?.remainingSeconds > 0,
    "AI recruitment must remain an active training queue before its completion tick");
  const garrisonBeforeAITraining = aiRecruitStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id).combatState.localGarrison.spearman ?? 0;
  const aiTrainingCompletion = aiRecruitStore.dispatch({
    type: "AdvanceTick", dtSeconds: aiQueuedTraining.remainingSeconds + 1, speed: 1,
  });
  assert.equal(aiTrainingCompletion.ok, true,
    aiTrainingCompletion.detail ?? "AI training completion tick rejected");
  const capitalAfterAITraining = aiRecruitStore.getSnapshot().territories
    .find((item) => item.id === aiCapital.id);
  assert.equal(capitalAfterAITraining.economyState.unitQueue.length, 0,
    "completed AI recruitment must leave no stale training queue");
  assert.equal(capitalAfterAITraining.combatState.localGarrison.spearman,
    garrisonBeforeAITraining + aiRecruitmentOrder.quantity,
    "AI-trained spearmen must join the capital's local garrison when training completes");
  assert.equal(isGameState(aiRecruitStore.getSnapshot()), true,
    "AI recruitment completion must preserve canonical GameState validity");

  // End-to-end: autonomous expansion must dispatch from the AI's actual local garrison.
  // A strong garrison must dispatch the nearest viable neutral-village force while retaining five.
  const aiExpansionTarget = initial.territories
    .filter((item) => item.ownerFactionId === null && item.kind === "village"
      && findMarchPath(initial, aiCapital.position, item.position)
      && Object.values(item.combatState.localGarrison).reduce((sum, count) => sum + count, 0) <= 35)
    .sort((a, b) =>
      Math.hypot(a.position.x - aiCapital.position.x, a.position.y - aiCapital.position.y)
        - Math.hypot(b.position.x - aiCapital.position.x, b.position.y - aiCapital.position.y)
      || Object.values(a.combatState.localGarrison).reduce((sum, count) => sum + count, 0)
        - Object.values(b.combatState.localGarrison).reduce((sum, count) => sum + count, 0)
      || a.id.localeCompare(b.id))[0];
  assert.ok(aiExpansionTarget);
  const aiExpansionFixture = {
    ...initial,
    factions: initial.factions.map((item) => item.id === aiFaction.id
      ? { ...item, nextAiDecisionAt: 0 } : item),
    territories: initial.territories.map((item) => item.id === aiExpansionTarget.id
      ? { ...item, combatState: { ...item.combatState, loyalty: 20 } }
      : item.id !== aiCapital.id ? item : ({
      ...item,
      economyState: {
        ...item.economyState,
        resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 },
      },
      combatState: {
        ...item.combatState,
        localBuildings: { ...item.combatState.localBuildings, barracks: 1 },
        localGarrison: { ...item.combatState.localGarrison, spearman: 80 },
      },
    })),
  };
  const aiExpansionStore = createGameStore(aiExpansionFixture);
  const aiExpansionTick = aiExpansionStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(aiExpansionTick.ok, true,
    aiExpansionTick.detail ?? "AI expansion decision tick rejected");
  const aiExpansionState = aiExpansionStore.getSnapshot();
  const aiExpansionMarch = aiExpansionState.marches.find((item) => item.factionId === aiFaction.id);
  assert.ok(aiExpansionMarch,
    "AI must dispatch a march when its local garrison meets the existing expansion threshold");
  assert.deepEqual(aiExpansionMarch.origin, aiCapital.position,
    "AI expansion must depart from the position of the settlement that owns the garrison");
  const expectedExpansionForce = Math.max(40, 2 * Object.values(aiExpansionTarget.combatState.localGarrison)
    .reduce((sum, count) => sum + count, 0));
  assert.equal(aiExpansionMarch.units.spearman, expectedExpansionForce,
    "AI expansion must dispatch the larger of its 50% share and twice the target garrison");
  assert.equal(aiExpansionMarch.destination.x, aiExpansionTarget.position.x);
  assert.equal(aiExpansionMarch.destination.y, aiExpansionTarget.position.y);
  assert.equal(aiExpansionState.territories.find((item) => item.id === aiCapital.id)
    .combatState.localGarrison.spearman, 80 - expectedExpansionForce,
  "dispatch must debit the committed troops from the AI capital's local garrison");
  assert.equal(isGameState(aiExpansionState), true,
    "AI expansion dispatch must preserve canonical GameState validity");

  const aiExpansionArrival = aiExpansionStore.dispatch({
    type: "AdvanceTick",
    dtSeconds: aiExpansionMarch.remainingSeconds + 1,
    speed: 1,
  });
  assert.equal(aiExpansionArrival.ok, true,
    aiExpansionArrival.detail ?? "AI expansion arrival tick rejected");
  const aiExpansionAfterArrival = aiExpansionStore.getSnapshot();
  const capturedByAI = aiExpansionAfterArrival.territories
    .find((item) => item.id === aiExpansionTarget.id);
  assert.equal(capturedByAI.ownerFactionId, aiFaction.id,
    "AI's dispatched garrison must complete movement, win the neutral-village battle and capture the target; diagnostics=" + JSON.stringify({ march: aiExpansionMarch, targetBefore: aiExpansionTarget.combatState, targetAfter: capturedByAI.combatState, report: aiExpansionArrival.report, elapsedSeconds: aiExpansionAfterArrival.elapsedSeconds }));
  const capturedTileByAI = aiExpansionAfterArrival.worldTiles.find((tile) =>
    tile.x === aiExpansionTarget.position.x && tile.y === aiExpansionTarget.position.y);
  assert.equal(capturedTileByAI?.ownerFactionId, aiFaction.id,
    "capturing a neutral settlement must update the matching world tile owner in the same transition");
  assert.equal(capturedByAI.combatState.occupation?.occupyingFactionId, aiFaction.id,
    "the captured settlement occupation record must identify the new owner");
  assert.ok(Object.values(capturedByAI.combatState.localGarrison)
    .some((quantity) => quantity > 0),
  "a successful assault must station surviving attackers in the captured garrison");
  const neutralStockpileBeforeCapture = aiExpansionFixture.territories
    .find((item) => item.id === aiExpansionTarget.id).economyState.resources;
  for (const resource of ["wood", "stone", "iron", "food"]) {
    assert.equal(capturedByAI.economyState.resources[resource], neutralStockpileBeforeCapture[resource],
      `neutral capture must preserve the local ${resource} stockpile`);
  }
  assert.ok(capturedByAI.economyState.resources.gold >= neutralStockpileBeforeCapture.gold,
    "neutral capture must preserve existing gold while allowing normal passive gold income during travel");
  assert.ok(aiExpansionAfterArrival.combatReplays?.some((serialized) => {
    const replay = JSON.parse(serialized);
    return replay.input?.command?.ownerFactionId === aiFaction.id
      && replay.input?.command?.targetTerritoryId === aiExpansionTarget.id;
  }), "AI expansion arrival must persist its Combat V2 battle replay");
  assert.ok(aiExpansionAfterArrival.chronicle.some((event) =>
    event.type === "territory_captured" && event.territoryId === aiExpansionTarget.id
      && event.primaryFactionId === aiFaction.id),
  "AI neutral-village capture must be recorded in the world chronicle");

  // Mirror the same neutral capture with the player through the public march
  // dispatcher and central simulation arrival stage. The target and troop
  // composition match the AI fixture; only the attacking faction/origin differ.
  const playerCaptureFixture = {
    ...initial,
    factions: initial.factions.map((item) => item.id === aiFaction.id
      ? { ...item, nextAiDecisionAt: 999999 } : item),
    territories: aiExpansionFixture.territories.map((item) => item.id !== capital.id ? item : ({
      ...item,
      combatState: {
        ...item.combatState,
        localBuildings: { ...item.combatState.localBuildings, barracks: 1 },
        localGarrison: { ...item.combatState.localGarrison, spearman: 80 },
      },
    })),
  };
  const playerCaptureDispatch = dispatchMarchToTerritory(playerCaptureFixture, {
    id: "phase16-player-neutral-capture",
    factionId: player.id,
    targetTerritoryId: aiExpansionTarget.id,
    originTerritoryId: capital.id,
    units: { ...aiExpansionMarch.units },
    combatOrder: "assault",
  });
  const playerCaptureMarch = playerCaptureDispatch.marches
    .find((item) => item.id === "phase16-player-neutral-capture");
  assert.ok(playerCaptureMarch, "player must dispatch a canonical assault march from its capital");
  const playerCaptureArrival = tickSimulation(playerCaptureDispatch, {
    dtSeconds: playerCaptureMarch.remainingSeconds + 1,
  });
  assert.equal(playerCaptureArrival.resolvedBattles.length, 1,
    "player neutral capture must resolve through the central simulation combat stage");
  const capturedByPlayer = playerCaptureArrival.state.territories
    .find((item) => item.id === aiExpansionTarget.id);
  assert.equal(capturedByPlayer.ownerFactionId, player.id,
    "player assault must transfer neutral settlement ownership to the player faction");
  const capturedTileByPlayer = playerCaptureArrival.state.worldTiles.find((tile) =>
    tile.x === aiExpansionTarget.position.x && tile.y === aiExpansionTarget.position.y);
  assert.equal(capturedTileByPlayer?.ownerFactionId, player.id,
    "player capture must update the matching world tile owner in the same transition");
  assert.equal(capturedByPlayer.combatState.occupation?.occupyingFactionId, player.id,
    "player capture occupation must identify the player faction");
  const playerCaptureSurvivors = playerCaptureMarch.units.spearman - playerCaptureArrival.resolvedBattles[0].attackerLosses;
  assert.equal(capturedByPlayer.combatState.localGarrison.spearman ?? 0, playerCaptureSurvivors,
    "player conquest must station exactly the surviving attackers, not defeated neutral defenders");
  assert.ok(Object.entries(capturedByPlayer.combatState.localGarrison)
    .every(([unit, quantity]) => unit === "spearman" || quantity === 0),
    "player capture must not retain other neutral defender units");
  for (const resource of ["wood", "stone", "iron", "food"]) {
    assert.equal(capturedByPlayer.economyState.resources[resource],
      aiExpansionTarget.economyState.resources[resource],
      `player neutral capture must preserve the local ${resource} stockpile`);
  }
  assert.ok(capturedByPlayer.economyState.resources.gold >= aiExpansionTarget.economyState.resources.gold,
    "player neutral capture must preserve gold while allowing passive income during travel");
  assert.ok(playerCaptureArrival.state.combatReplays?.some((serialized) => {
    const replay = JSON.parse(serialized);
    return replay.input?.command?.ownerFactionId === player.id
      && replay.input?.command?.targetTerritoryId === aiExpansionTarget.id;
  }), "player capture must persist its Combat V2 replay");
  assert.ok(playerCaptureArrival.state.chronicle.some((event) =>
    event.type === "territory_captured" && event.territoryId === aiExpansionTarget.id
      && event.primaryFactionId === player.id),
  "player neutral capture must be recorded in the world chronicle");
  assert.equal(isGameState(playerCaptureArrival.state), true,
    "player capture must preserve canonical GameState validity");

  assert.deepEqual(
    {
      ownerChanged: capturedByPlayer.ownerFactionId === player.id,
      tileOwnerChanged: capturedTileByPlayer?.ownerFactionId === player.id,
      occupationOwner: capturedByPlayer.combatState.occupation?.occupyingFactionId === player.id,
      stationedUnits: capturedByPlayer.combatState.localGarrison,
    },
    {
      ownerChanged: capturedByAI.ownerFactionId === aiFaction.id,
      tileOwnerChanged: capturedTileByAI?.ownerFactionId === aiFaction.id,
      occupationOwner: capturedByAI.combatState.occupation?.occupyingFactionId === aiFaction.id,
      stationedUnits: capturedByAI.combatState.localGarrison,
    },
    "player and AI captures must apply the same settlement/tile/occupation/garrison ownership transition",
  );
  assert.equal(isGameState(aiExpansionAfterArrival), true,
    "AI expansion combat and capture must preserve canonical GameState validity");

  // Conquest consumes the outbound march and stations survivors locally for
  // both factions; no home-return transition is expected after capture.
  assert.equal(aiExpansionAfterArrival.marches.some((item) => item.id === aiExpansionMarch.id), false);
  assert.equal(playerCaptureArrival.state.marches.some((item) => item.id === playerCaptureMarch.id), false);
  assert.equal(capturedByAI.combatState.localGarrison.spearman ?? 0,
    capturedByPlayer.combatState.localGarrison.spearman ?? 0,
    "identical AI and player assaults must station identical surviving forces");
  assert.equal(isGameState(playerCaptureArrival.state), true);
  const aiExpansionAfterReturn = aiExpansionAfterArrival;
  assert.equal(isGameState(aiExpansionAfterReturn), true);

  // A captured village is a valid autonomous military origin once it holds the
  // strongest local garrison; AI must not remain capital-only after expansion.
  const capturedVillageOriginFixture = {
    ...aiExpansionAfterReturn,
    marches: aiExpansionAfterReturn.marches.filter((item) => item.factionId !== aiFaction.id),
    factions: aiExpansionAfterReturn.factions.map((item) => item.id === aiFaction.id
      ? { ...item, nextAiDecisionAt: 0 } : item),
    territories: aiExpansionAfterReturn.territories.map((item) =>
      item.id !== aiExpansionTarget.id ? item : ({
        ...item,
        combatState: {
          ...item.combatState,
          localGarrison: { ...item.combatState.localGarrison, spearman: 40 },
        },
      })),
  };
  const capturedVillageOriginStore = createGameStore(capturedVillageOriginFixture);
  const capturedVillageOriginTick = capturedVillageOriginStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(capturedVillageOriginTick.ok, true,
    capturedVillageOriginTick.detail ?? "AI captured-village origin decision tick rejected");
  const capturedVillageOriginState = capturedVillageOriginStore.getSnapshot();
  const capturedVillageOriginMarch = capturedVillageOriginState.marches
    .find((item) => item.factionId === aiFaction.id);
  assert.ok(capturedVillageOriginMarch,
    "AI must continue autonomous expansion after establishing a captured-village garrison");
  assert.deepEqual(capturedVillageOriginMarch.origin, aiExpansionTarget.position,
    "AI must select its captured village when that settlement has the strongest local garrison");
  const nextTarget = capturedVillageOriginFixture.territories.find((item) => item.position.x === capturedVillageOriginMarch.destination.x && item.position.y === capturedVillageOriginMarch.destination.y);
  assert.ok(nextTarget, "next expansion target must exist");
  const nextDefenders = Object.values(nextTarget.combatState.localGarrison).reduce((sum, count) => sum + count, 0);
  const expectedNextForce = Math.max(20, 2 * nextDefenders);
  assert.equal(capturedVillageOriginMarch.units.spearman, expectedNextForce,
    "AI must dispatch the existing 50% share from the captured village's forty-spearman garrison while meeting the defender threshold");
  assert.equal(capturedVillageOriginState.territories.find((item) => item.id === aiExpansionTarget.id)
    .combatState.localGarrison.spearman, 40 - expectedNextForce,
  "dispatch from the captured village must debit only its own local garrison");
  assert.equal(isGameState(capturedVillageOriginState), true,
    "AI expansion from a captured village must preserve canonical GameState validity");

  // Captured villages participate in the same local production tick as capitals.
  const capturedVillageProductionFixture = {
    ...aiExpansionAfterReturn,
    territories: aiExpansionAfterReturn.territories.map((item) => item.id !== aiExpansionTarget.id ? item : ({
      ...item,
      economyState: { ...item.economyState, resources: { ...item.economyState.resources, wood: 0 } },
      combatState: { ...item.combatState,
        localBuildings: { ...item.combatState.localBuildings, lumber_mill: 1 } },
    })),
  };
  const capturedVillageProduction = tickEconomy(capturedVillageProductionFixture, 3600).state
    .territories.find((item) => item.id === aiExpansionTarget.id);
  assert.ok(capturedVillageProduction.economyState.resources.wood > 0,
    "an AI-owned captured village must produce resources into its own local stockpile");

  // AI construction falls back from a busy capital to a captured village with local resources.
  const capturedVillageBuildFixture = {
    ...aiExpansionAfterReturn,
    elapsedSeconds: 299,
    marches: aiExpansionAfterReturn.marches.filter((item) => item.factionId !== aiFaction.id),
    factions: aiExpansionAfterReturn.factions.map((item) => item.id === aiFaction.id
      ? { ...item, nextAiDecisionAt: 299 } : item),
    territories: aiExpansionAfterReturn.territories.map((item) => {
      if (item.id === aiCapital.id) return {
        ...item,
        economyState: {
          ...item.economyState,
          buildingQueue: [{
            id: "ai-captured-village-build-lock", buildingType: "farm", targetLevel: 1, remainingSeconds: 300,
          }],
          unitQueue: [{
            id: "ai-captured-village-capital-recruit-lock", unitType: "spearman", quantity: 1, remainingSeconds: 100000,
          }],
        },
      };
      if (item.id !== aiExpansionTarget.id) return item;
      return {
        ...item,
        economyState: {
          ...item.economyState,
          resources: { wood: 500, stone: 300, iron: 200, food: 300, gold: 100 },
          buildingQueue: [],
        },
        combatState: {
          ...item.combatState,
          localBuildings: { ...item.combatState.localBuildings, barracks: 0 },
          localGarrison: {},
        },
      };
    }),
  };
  const capturedVillageBuildStore = createGameStore(capturedVillageBuildFixture);
  const capturedVillageBuildTick = capturedVillageBuildStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(capturedVillageBuildTick.ok, true,
    capturedVillageBuildTick.detail ?? "AI captured-village construction decision tick rejected");
  const capturedVillageAfterBuild = capturedVillageBuildStore.getSnapshot().territories
    .find((item) => item.id === aiExpansionTarget.id);
  assert.ok(capturedVillageAfterBuild.economyState.buildingQueue.some((item) => item.buildingType === "barracks"),
    "AI must construct at an owned captured village when the capital queue is occupied and local resources permit it");
  assert.ok(capturedVillageAfterBuild.economyState.resources.wood < 500
    && capturedVillageAfterBuild.economyState.resources.stone < 300,
  "captured-village construction must debit its own local stockpile");
  assert.equal(isGameState(capturedVillageBuildStore.getSnapshot()), true,
    "AI captured-village construction must preserve canonical GameState validity");
  const capturedVillageBarracksQueue = capturedVillageAfterBuild.economyState.buildingQueue
    .find((item) => item.buildingType === "barracks");
  assert.ok(capturedVillageBarracksQueue?.remainingSeconds > 0,
    "AI construction must create a real timed queue entry before the facility is usable");
  const capturedVillageFacilityAndRecruitmentTick = capturedVillageBuildStore.dispatch({
    type: "AdvanceTick",
    dtSeconds: Math.max(capturedVillageBarracksQueue.remainingSeconds + 1, 301),
    speed: 1,
  });
  assert.equal(capturedVillageFacilityAndRecruitmentTick.ok, true,
    capturedVillageFacilityAndRecruitmentTick.detail ?? "captured-village facility completion tick rejected");
  const capturedVillageAfterFacility = capturedVillageBuildStore.getSnapshot().territories
    .find((item) => item.id === aiExpansionTarget.id);
  assert.equal(capturedVillageAfterFacility.combatState.localBuildings.barracks, 1,
    "the captured village barracks must become operational only after its construction timer completes");
  assert.ok(capturedVillageAfterFacility.economyState.unitQueue.some((item) => item.unitType === "spearman"),
    "AI must use the newly completed captured-village barracks for local recruitment on its next decision");
  assert.ok(capturedVillageAfterFacility.economyState.resources.iron < 200,
    "recruitment enabled by the completed local barracks must debit the captured village iron stockpile");
  assert.equal(isGameState(capturedVillageBuildStore.getSnapshot()), true,
    "captured-village facility completion and subsequent recruitment must preserve canonical GameState validity");
  // Captured settlements must also recruit locally, not only serve as march origins.
  const capturedVillageRecruitmentFixture = {
    ...aiExpansionAfterReturn,
    elapsedSeconds: 599,
    marches: aiExpansionAfterReturn.marches.filter((item) => item.factionId !== aiFaction.id),
    factions: aiExpansionAfterReturn.factions.map((item) => item.id === aiFaction.id
      ? { ...item, nextAiDecisionAt: 599 } : item),
    territories: aiExpansionAfterReturn.territories.map((item) => {
      // Hold the capital construction slot to isolate captured-village recruitment.
      if (item.id === aiCapital.id) return {
        ...item,
        economyState: {
          ...item.economyState,
          buildingQueue: [{ id: "ai-captured-village-recruitment-build-lock",
            buildingType: "farm", targetLevel: 1, remainingSeconds: 300 }],
        },
      };
      if (item.id !== aiExpansionTarget.id) return item;
      return {
        ...item,
        economyState: {
          ...item.economyState,
          resources: {
            ...item.economyState.resources,
            wood: Math.min(item.economyState.storageCapacity.wood, 500),
            iron: Math.min(item.economyState.storageCapacity.iron, 500),
            food: Math.min(item.economyState.storageCapacity.food, 500),
          },
          unitQueue: [],
        },
        combatState: {
          ...item.combatState,
          localBuildings: { ...item.combatState.localBuildings, barracks: 1 },
          localGarrison: { ...item.combatState.localGarrison, spearman: 0 },
        },
      };
    }),
  };
  const capturedVillageRecruitmentStore = createGameStore(capturedVillageRecruitmentFixture);
  const capturedVillageRecruitmentDecision = capturedVillageRecruitmentStore.dispatch({
    type: "AdvanceTick", dtSeconds: 1, speed: 1,
  });
  assert.equal(capturedVillageRecruitmentDecision.ok, true,
    capturedVillageRecruitmentDecision.detail ?? "AI captured-village recruitment decision tick rejected");
  const capturedVillageRecruitmentState = capturedVillageRecruitmentStore.getSnapshot();
  const capturedVillageTraining = capturedVillageRecruitmentState.territories
    .find((item) => item.id === aiExpansionTarget.id).economyState.unitQueue
    .find((item) => item.unitType === "spearman");
  assert.ok(capturedVillageTraining,
    "AI must enqueue recruitment at an owned captured village when its local barracks and resources permit it");
  assert.equal(capturedVillageTraining.quantity, 5,
    "captured-village recruitment must retain the existing AI training batch size");
  assert.ok(capturedVillageRecruitmentState.territories
    .find((item) => item.id === aiExpansionTarget.id).economyState.resources.iron
      < capturedVillageRecruitmentFixture.territories
        .find((item) => item.id === aiExpansionTarget.id).economyState.resources.iron,
  "captured-village recruitment must debit iron from that village's local stockpile");
  const capturedVillageGarrisonBeforeTraining =
    capturedVillageRecruitmentState.territories.find((item) => item.id === aiExpansionTarget.id)
      .combatState.localGarrison.spearman ?? 0;
  const capturedVillageTrainingCompletion = capturedVillageRecruitmentStore.dispatch({
    type: "AdvanceTick", dtSeconds: capturedVillageTraining.remainingSeconds + 1, speed: 1,
  });
  assert.equal(capturedVillageTrainingCompletion.ok, true,
    capturedVillageTrainingCompletion.detail ?? "AI captured-village training completion tick rejected");
  const capturedVillageAfterTraining = capturedVillageRecruitmentStore.getSnapshot().territories
    .find((item) => item.id === aiExpansionTarget.id);
  assert.equal(capturedVillageAfterTraining.economyState.unitQueue.length, 0,
    "completed captured-village recruitment must clear its local training queue");
  assert.equal(capturedVillageAfterTraining.combatState.localGarrison.spearman,
    capturedVillageGarrisonBeforeTraining + capturedVillageTraining.quantity,
    "trained AI spearmen must join the captured village's own garrison");
  assert.equal(isGameState(capturedVillageRecruitmentStore.getSnapshot()), true,
    "captured-village recruitment and training must preserve canonical GameState validity");

  const construction = enqueueBuilding(initial, player.id, "farm", "phase16-farm", capital.id);
  const queuedCapital = construction.territories.find((territory) => territory.id === capital.id);
  assert.equal(queuedCapital.economyState.buildingQueue.length, 1);
  assert.equal(queuedCapital.economyState.resources.wood,
    capital.economyState.resources.wood - getBuildingConstructionCost("farm", 1).wood,
    "construction costs must be debited from the selected settlement stockpile");
  const completedConstruction = tickQueues(construction, 60).state;
  const completedCapital = completedConstruction.territories.find((territory) => territory.id === capital.id);
  assert.equal(completedCapital.economyState.buildingQueue.length, 0);
  assert.equal(completedCapital.combatState.localBuildings.farm, 1);

  const trainingFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, barracks: 1 } },
    })),
  };
  const training = enqueueUnitTraining(trainingFixture, player.id, "spearman", 3, "phase16-spears", capital.id);
  const trained = tickQueues(training, 45).state.territories.find((territory) => territory.id === capital.id);
  assert.equal(trained.economyState.unitQueue.length, 0);
  assert.equal(trained.combatState.localGarrison.spearman, 3,
    "completed recruitment must add troops to the same settlement's local garrison");
  assert.equal(isGameState(tickQueues(training, 45).state), true);

  // Insufficient local resources must reject work without mutating the source snapshot.
  const poorCapitalFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: {
        ...territory.economyState,
        resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 },
      },
    })),
  };
  const poorCapitalBefore = JSON.parse(JSON.stringify(poorCapitalFixture));
  assert.throws(
    () => enqueueBuilding(poorCapitalFixture, player.id, "barracks", "phase16-unaffordable-barracks", capital.id),
    /Insufficient settlement resources/,
    "construction must reject when the selected settlement cannot pay its local cost",
  );
  assert.equal(JSON.stringify(poorCapitalFixture), JSON.stringify(poorCapitalBefore),
    "a rejected construction must leave every settlement and stockpile unchanged");

  const poorTrainingFixture = {
    ...trainingFixture,
    territories: trainingFixture.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: {
        ...territory.economyState,
        resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 },
      },
    })),
  };
  const poorTrainingBefore = JSON.parse(JSON.stringify(poorTrainingFixture));
  assert.throws(
    () => enqueueUnitTraining(poorTrainingFixture, player.id, "spearman", 3,
      "phase16-unaffordable-spears", capital.id),
    /Insufficient settlement resources/,
    "recruitment must reject when the selected settlement cannot pay the full batch cost",
  );
  assert.equal(JSON.stringify(poorTrainingFixture), JSON.stringify(poorTrainingBefore),
    "a rejected recruitment must not partially debit resources or enqueue troops");

  const wrongOwnerBefore = JSON.parse(JSON.stringify(initial));
  assert.throws(
    () => enqueueBuilding(initial, player.id, "farm", "phase16-foreign-settlement",
      initial.territories.find((territory) => territory.ownerFactionId !== player.id).id),
    /not owned by this faction/,
    "settlement commands must not spend another faction's local stockpile",
  );
  assert.equal(JSON.stringify(initial), JSON.stringify(wrongOwnerBefore),
    "a rejected foreign-settlement command must not mutate the world");

  // Verify the same rejection and transport guarantees through the public game-store command path.
  const poorBuildStore = createGameStore(poorCapitalFixture);
  const poorBuildBefore = JSON.stringify(poorBuildStore.getSnapshot());
  const rejectedBuild = poorBuildStore.dispatch({
    type: "EnqueueBuilding", factionId: player.id, buildingType: "barracks",
    queueId: "phase16-store-unaffordable-build", settlementId: capital.id,
  });
  assert.equal(rejectedBuild.ok, false, "the public command path must reject unaffordable construction");
  assert.match(rejectedBuild.detail ?? "", /Insufficient settlement resources/);
  assert.equal(JSON.stringify(poorBuildStore.getSnapshot()), poorBuildBefore,
    "a rejected store construction command must preserve the complete snapshot");

  const poorTrainingStore = createGameStore(poorTrainingFixture);
  const poorTrainingStoreBefore = JSON.stringify(poorTrainingStore.getSnapshot());
  const rejectedTraining = poorTrainingStore.dispatch({
    type: "EnqueueUnitTraining", factionId: player.id, unitType: "spearman", quantity: 3,
    queueId: "phase16-store-unaffordable-training", settlementId: capital.id,
  });
  assert.equal(rejectedTraining.ok, false, "the public command path must reject unaffordable recruitment");
  assert.match(rejectedTraining.detail ?? "", /Insufficient settlement resources/);
  assert.equal(JSON.stringify(poorTrainingStore.getSnapshot()), poorTrainingStoreBefore,
    "a rejected store recruitment command must preserve resources and queues");

  const foreignSettlement = initial.territories.find((territory) => territory.ownerFactionId !== player.id);
  assert.ok(foreignSettlement);
  const foreignStore = createGameStore(initial);
  const foreignBefore = JSON.stringify(foreignStore.getSnapshot());
  const rejectedForeign = foreignStore.dispatch({
    type: "EnqueueBuilding", factionId: player.id, buildingType: "farm",
    queueId: "phase16-store-foreign-build", settlementId: foreignSettlement.id,
  });
  assert.equal(rejectedForeign.ok, false, "the public command path must reject another faction's settlement");
  assert.match(rejectedForeign.detail ?? "", /not owned by this faction/);
  assert.equal(JSON.stringify(foreignStore.getSnapshot()), foreignBefore,
    "a rejected foreign-settlement command must preserve the complete snapshot");

  const transportStore = createGameStore(transportFixture);
  const storeTransport = transportStore.dispatch({
    type: "DispatchResourceTransport", factionId: player.id,
    originSettlementId: capital.id, destinationSettlementId: transportTarget.id,
    cargo: { wood: 40 }, transportId: "phase16-store-convoy",
  });
  assert.equal(storeTransport.ok, true, storeTransport.detail ?? "store transport command rejected");
  const storeConvoy = transportStore.getSnapshot().resourceTransports[0];
  assert.equal(transportStore.getSnapshot().territories.find((territory) => territory.id === capital.id)
    .economyState.resources.wood, 60,
  "the public transport command must reserve cargo from the origin stockpile");
  const arrivalTick = transportStore.dispatch({
    type: "AdvanceTick", dtSeconds: storeConvoy.travelSeconds + 1, speed: 1,
  });
  assert.equal(arrivalTick.ok, true, arrivalTick.detail ?? "store transport arrival tick rejected");
  assert.equal(transportStore.getSnapshot().resourceTransports.length, 0,
    "the public simulation path must remove a delivered convoy exactly once");
  const deliveredWood = transportStore.getSnapshot().territories.find((territory) => territory.id === transportTarget.id)
    .economyState.resources.wood;
  assert.ok(deliveredWood >= 790,
    "the public simulation path must deliver the full cargo alongside any local production");
  assert.ok(deliveredWood <= transportTarget.economyState.storageCapacity.wood,
    "the public simulation path must keep delivered cargo within destination storage capacity");

  console.log("Phase 16 settlement-local economy: PASS");
  console.log("Checks: local stockpiles, local production/upkeep, gold income, storage caps, market exchange, outbound/returning convoys, construction/recruitment queues, public store command rejection and convoy delivery.");
} finally {
  await server.close();
}
