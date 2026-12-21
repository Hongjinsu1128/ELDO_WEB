import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { tickEconomy, calculateEconomyRates, exchangeMarketResources } = await load("/src/core/economy.ts");
  const { enqueueBuilding, enqueueUnitTraining, tickQueues } = await load("/src/core/queues.ts");
  const { isGameState } = await load("/src/core/storage.ts");

  const initial = createInitialState({ seed: "phase16-settlement-local-economy" });
  const player = initial.factions.find((faction) => !faction.aiControlled);
  assert.ok(player);
  const capital = initial.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(capital?.economyState && capital.combatState);

  assert.ok(initial.territories.every((territory) => territory.economyState),
    "new games must persist an independent economy record for every settlement");
  assert.deepEqual(capital.economyState.resources, player.resources,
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
  assert.equal(rates[player.id].wood, 20, "resource production must use the capital's local lumber mill level");
  assert.equal(rates[player.id].food, -5, "food upkeep must be charged against the local garrison");
  assert.equal(rates[player.id].gold, 15, "gold income must derive from local population and lord-castle level");
  const economyTick = tickEconomy(economyFixture, 3600);
  const progressedCapital = economyTick.state.territories.find((territory) => territory.id === capital.id);
  assert.equal(progressedCapital.economyState.resources.wood, 20);
  assert.equal(progressedCapital.economyState.resources.food, 95);
  assert.equal(progressedCapital.economyState.resources.gold, 15);
  assert.equal(economyTick.state.factions.find((faction) => faction.id === player.id).resources.gold, 15,
    "the legacy faction wallet must be a capital-only compatibility mirror, not a second income pool");
  assert.equal(economyTick.state.territories.find((territory) => territory.id === neutral.id)
    .economyState.resources.wood, 0, "one settlement's production must never leak into another stockpile");
  assert.equal(isGameState(economyTick.state), true);

  const cappedFixture = {
    ...economyFixture,
    territories: economyFixture.territories.map((territory) => territory.id !== capital.id ? territory : ({
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, wood: 799 } },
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
  assert.equal(exchanged.factions.find((faction) => faction.id === player.id).resources.gold, 90,
    "capital exchange must update the compatibility mirror without creating a second wallet");

  const construction = enqueueBuilding(initial, player.id, "farm", "phase16-farm", capital.id);
  const queuedCapital = construction.territories.find((territory) => territory.id === capital.id);
  assert.equal(queuedCapital.economyState.buildingQueue.length, 1);
  assert.equal(queuedCapital.economyState.resources.wood, 470,
    "construction costs must be debited from the selected settlement stockpile");
  assert.equal(construction.factions.find((faction) => faction.id === player.id).resources.wood, 470,
    "the capital faction wallet must mirror its local stockpile without creating a second debit");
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
  assert.equal(trained.combatState.localGarrison.spearman, 8,
    "completed recruitment must add troops to the same settlement's local garrison");
  assert.equal(isGameState(tickQueues(training, 45).state), true);

  console.log("Phase 16 settlement-local economy: PASS");
  console.log("Checks: local stockpiles, local production/upkeep, gold income, storage caps, market exchange, construction and recruitment queues.");
} finally {
  await server.close();
}
