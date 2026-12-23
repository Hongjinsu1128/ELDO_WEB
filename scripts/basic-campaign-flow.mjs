import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const core = await server.ssrLoadModule("/src/core/index.ts");
  const initial = core.createInitialState({ seed: "eldoria-basic-campaign-flow-v1" });
  const player = initial.factions.find((faction) => !faction.aiControlled);
  assert.ok(player, "new campaign must have one human-controlled faction");
  const capital = initial.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(capital?.economyState && capital.combatState);
  assert.equal(capital.combatState.localGarrison.spearman, 5,
    "the player must start with exactly five spearmen in the capital");
  assert.ok(initial.factions.filter((faction) => faction.aiControlled).every((faction) =>
    initial.territories.filter((territory) => territory.ownerFactionId === faction.id)
      .every((territory) => Object.values(territory.combatState.localGarrison)
        .every((count) => count === 0))),
  "AI factions must start without troops");

  let store = core.createGameStore(initial);
  const advance = (seconds) => {
    const result = store.dispatch({ type: "AdvanceTick", dtSeconds: seconds, speed: 1 });
    assert.equal(result.ok, true, result.detail ?? "simulation tick rejected");
    return result;
  };

  const construction = store.dispatch({
    type: "EnqueueBuilding",
    factionId: player.id,
    buildingType: "barracks",
    queueId: "campaign-flow-barracks",
    settlementId: capital.id,
  });
  assert.equal(construction.ok, true, construction.detail ?? "barracks construction rejected");
  advance(60);
  assert.equal(store.getSnapshot().territories.find((territory) => territory.id === capital.id)
    .combatState.localBuildings.barracks, 1,
  "construction queue must complete and apply its building to the capital");

  const recruitment = store.dispatch({
    type: "EnqueueUnitTraining",
    factionId: player.id,
    unitType: "spearman",
    quantity: 5,
    queueId: "campaign-flow-spearmen",
    settlementId: capital.id,
  });
  assert.equal(recruitment.ok, true, recruitment.detail ?? "spearman recruitment rejected");
  advance(75);
  const recruitedCapital = store.getSnapshot().territories.find((territory) => territory.id === capital.id);
  assert.equal(recruitedCapital.combatState.localGarrison.spearman, 10,
    "completed recruitment must add five new spearmen to the local garrison");

  const target = store.getSnapshot().territories
    .filter((territory) => territory.ownerFactionId === null && territory.kind === "village")
    .sort((a, b) => Math.hypot(a.position.x - capital.position.x, a.position.y - capital.position.y)
      - Math.hypot(b.position.x - capital.position.x, b.position.y - capital.position.y)
      || a.id.localeCompare(b.id))[0];
  assert.ok(target, "generated world must contain a neutral village");
  const march = store.dispatch({
    type: "DispatchMarch",
    factionId: player.id,
    targetTerritoryId: target.id,
    originTerritoryId: capital.id,
    combatOrder: "assault",
    marchId: "campaign-flow-first-capture",
    units: { spearman: 10 },
  });
  assert.equal(march.ok, true, march.detail ?? "validated march dispatch rejected");

  // Save while the army is still travelling, then resume from the portable
  // save. This proves an in-flight campaign action survives a real round-trip.
  const travellingState = store.getSnapshot();
  assert.ok(travellingState.marches.some((item) => item.id === "campaign-flow-first-capture"),
    "the dispatched army must be present before saving");
  const portableSave = core.exportGameState(travellingState);
  const restoredState = core.importGameState(portableSave);
  assert.deepEqual(JSON.parse(JSON.stringify(restoredState)), JSON.parse(JSON.stringify(travellingState)),
    "portable save/load must preserve the world and in-flight march exactly");
  assert.ok(restoredState.marches.some((item) => item.id === "campaign-flow-first-capture"),
    "loading must retain the dispatched army and its destination");
  store = core.createGameStore(restoredState);

  let captured = false;
  for (let step = 0; step < 1000; step += 1) {
    const territory = store.getSnapshot().territories.find((item) => item.id === target.id);
    if (territory.ownerFactionId === player.id) { captured = true; break; }
    if (!store.getSnapshot().marches.some((item) => item.id === "campaign-flow-first-capture")) break;
    advance(60);
  }
  assert.equal(captured, true,
    "a dispatched assault must travel, resolve Combat V2 and capture an undefended neutral village");

  // Capture is not the end of the military loop: surviving attackers must
  // complete the automatic return leg and rejoin the original settlement.
  for (let step = 0; step < 1000
    && store.getSnapshot().marches.some((item) => item.id === "campaign-flow-first-capture");
    step += 1) {
    advance(60);
  }
  const finalState = store.getSnapshot();
  assert.equal(finalState.marches.some((item) => item.id === "campaign-flow-first-capture"), false,
    "a surviving assault must finish its return journey and leave no stale active march");
  const battleEvent = finalState.chronicle.find((event) =>
    event.type === "battle_resolved" && event.territoryId === target.id);
  assert.ok(battleEvent, "the captured village must have a persisted battle result");
  const returnedCapital = finalState.territories.find((territory) => territory.id === capital.id);
  assert.equal(returnedCapital.combatState.localGarrison.spearman,
    10 - battleEvent.data.attackerLosses,
    "the original settlement garrison must receive exactly the surviving assault spearmen");
  assert.ok((finalState.combatReplays ?? []).length > 0,
    "the first battle must produce a persisted Combat V2 replay");
  assert.ok(finalState.chronicle.some((event) =>
    event.type === "territory_captured" && event.territoryId === target.id),
  "successful capture must be recorded in the world chronicle");

  // A captured village must become a usable local settlement, not merely an
  // ownership flag. Establish a market at the capital, ship resources, then
  // construct directly from the captured village's own stockpile.
  const marketBuild = store.dispatch({
    type: "EnqueueBuilding",
    factionId: player.id,
    buildingType: "trading_post",
    queueId: "campaign-flow-capital-market",
    settlementId: capital.id,
  });
  assert.equal(marketBuild.ok, true,
    marketBuild.detail ?? "capital market construction rejected");
  advance(60);
  const marketCapital = store.getSnapshot().territories.find((territory) => territory.id === capital.id);
  assert.equal(marketCapital.combatState.localBuildings.trading_post, 1,
    "the capital market must complete before it can dispatch a convoy");

  const capitalResourcesBeforeConvoy = { ...marketCapital.economyState.resources };
  const convoyDispatch = store.dispatch({
    type: "DispatchResourceTransport",
    factionId: player.id,
    originSettlementId: capital.id,
    destinationSettlementId: target.id,
    cargo: { wood: 100, stone: 40 },
    transportId: "campaign-flow-captured-village-supply",
  });
  assert.equal(convoyDispatch.ok, true,
    convoyDispatch.detail ?? "resource transport to the captured village rejected");
  const outboundConvoy = store.getSnapshot().resourceTransports.find((item) =>
    item.id === "campaign-flow-captured-village-supply");
  assert.ok(outboundConvoy, "the captured-village supply convoy must enter transit");
  assert.equal(store.getSnapshot().territories.find((territory) => territory.id === capital.id)
    .economyState.resources.wood, capitalResourcesBeforeConvoy.wood - 100,
  "dispatch must debit the capital's local wood stockpile");
  assert.equal(store.getSnapshot().territories.find((territory) => territory.id === target.id)
    .economyState.resources.wood, 0,
  "the captured village must not receive resources before convoy arrival");
  advance(outboundConvoy.remainingSeconds);
  const suppliedVillage = store.getSnapshot().territories.find((territory) => territory.id === target.id);
  assert.equal(suppliedVillage.economyState.resources.wood, 100,
    "the captured village must receive the transported wood in its own stockpile");
  assert.equal(suppliedVillage.economyState.resources.stone, 40,
    "the captured village must receive the transported stone in its own stockpile");
  assert.equal(store.getSnapshot().resourceTransports.some((item) =>
    item.id === "campaign-flow-captured-village-supply"), false,
  "a delivered convoy must leave the active transport list");

  const villageFarm = store.dispatch({
    type: "EnqueueBuilding",
    factionId: player.id,
    buildingType: "farm",
    queueId: "campaign-flow-captured-village-farm",
    settlementId: target.id,
  });
  assert.equal(villageFarm.ok, true,
    villageFarm.detail ?? "captured-village local farm construction rejected");
  advance(60);
  const developedVillage = store.getSnapshot().territories.find((territory) => territory.id === target.id);
  const developedCapital = store.getSnapshot().territories.find((territory) => territory.id === capital.id);
  assert.equal(developedVillage.combatState.localBuildings.farm, 1,
    "the captured village must complete construction using its delivered local resources");
  assert.equal(developedCapital.combatState.localBuildings.farm ?? 0, 0,
    "construction in a captured village must not mutate the capital's building state");
  assert.equal(core.isValidGameState(store.getSnapshot()), true,
    "the post-capture supply and local construction flow must preserve canonical GameState validity");

  console.log("Basic campaign loop: PASS");
  console.log("Checks: new world -> capital construction -> recruitment -> march -> portable save/load -> Combat V2 -> capture/return -> resource convoy -> captured-village local construction -> replay/chronicle.");
} finally {
  await server.close();
}
