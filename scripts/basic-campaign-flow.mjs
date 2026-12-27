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
  assert.ok(initial.factions.every((faction) =>
    initial.territories.filter((territory) => territory.ownerFactionId === faction.id)
      .every((territory) => Object.values(territory.combatState.localGarrison)
        .every((count) => count === 0))),
  "all factions must start without troops");
  assert.ok(initial.factions.filter((faction) => faction.aiControlled).every((faction) =>
    initial.territories.filter((territory) => territory.ownerFactionId === faction.id)
      .every((territory) => Object.values(territory.combatState.localGarrison)
        .every((count) => count === 0))),
  "AI factions must start without troops");

  // Explicit integration fixture: enough local resources to exercise conquest and
  // subsequent settlement development without changing production campaign balance.
  const fixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id !== capital.id ? territory : {
      ...territory,
      economyState: { ...territory.economyState,
        resources: { wood: 2000, stone: 2000, iron: 2000, food: 2000, gold: 2000 },
        storageCapacity: { wood: 3000, stone: 3000, iron: 3000, food: 3000, gold: 3000 },
      },
    }),
  };
  let store = core.createGameStore(fixture);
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
    quantity: 30,
    queueId: "campaign-flow-spearmen",
    settlementId: capital.id,
  });
  assert.equal(recruitment.ok, true, recruitment.detail ?? "spearman recruitment rejected");
  advance(300);
  const recruitedCapital = store.getSnapshot().territories.find((territory) => territory.id === capital.id);
  assert.equal(recruitedCapital.combatState.localGarrison.spearman, 30,
    "completed recruitment must add thirty new spearmen to the local garrison");

  const target = store.getSnapshot().territories
     .filter((territory) => territory.ownerFactionId === null && territory.kind === "village"
      && territory.combatState.loyalty === 30
      && core.findMarchPath(store.getSnapshot(), capital.position, territory.position))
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
    units: { spearman: 30 },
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
    "a dispatched assault must travel, resolve Combat V2 and capture a defended pioneer village");

  // Conquest stations survivors locally; no return leg follows.
  const finalState = store.getSnapshot();
  assert.equal(finalState.marches.some((item) => item.id === "campaign-flow-first-capture"), false,
    "a capturing assault must leave no active march");
  const battleEvent = finalState.chronicle.find((event) =>
    event.type === "battle_resolved" && event.territoryId === target.id);
  assert.ok(battleEvent, "the captured village must have a persisted battle result");
  const stationedVillage = finalState.territories.find((territory) => territory.id === target.id);
  assert.equal(stationedVillage.ownerFactionId, player.id);
  assert.equal(stationedVillage.combatState.localGarrison.spearman, 30 - battleEvent.data.attackerLosses,
    "captured village must receive exactly the surviving spearmen");
  const dispatchedCapital = travellingState.territories.find((territory) => territory.id === capital.id);
  const capitalAfterCapture = finalState.territories.find((territory) => territory.id === capital.id);
  assert.equal(capitalAfterCapture.combatState.localGarrison.spearman,
    dispatchedCapital.combatState.localGarrison.spearman,
    "conquest must not return survivors to the capital");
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

  // The captured village must also recruit and deploy its own garrison. Supply
  // its local stockpile, build its own barracks, then use that settlement as
  // the origin of a second validated assault and return journey.
  const militarySupply = store.dispatch({
    type: "DispatchResourceTransport",
    factionId: player.id,
    originSettlementId: capital.id,
    destinationSettlementId: target.id,
    cargo: { wood: 300, stone: 100, iron: 100 },
    transportId: "campaign-flow-captured-village-military-supply",
  });
  assert.equal(militarySupply.ok, true,
    militarySupply.detail ?? "captured-village military supply convoy rejected");
  const militaryConvoy = store.getSnapshot().resourceTransports.find((item) =>
    item.id === "campaign-flow-captured-village-military-supply");
  assert.ok(militaryConvoy, "the military supply convoy must enter transit");
  advance(militaryConvoy.remainingSeconds);
  // Market level 1 carries at most 500 total resources per convoy.
  const secondMilitarySupply = store.dispatch({
    type: "DispatchResourceTransport",
    factionId: player.id,
    originSettlementId: capital.id,
    destinationSettlementId: target.id,
    cargo: { iron: 50, food: 150 },
    transportId: "campaign-flow-captured-village-military-supply-2",
  });
  assert.equal(secondMilitarySupply.ok, true,
    secondMilitarySupply.detail ?? "second military supply convoy rejected");
  const secondMilitaryConvoy = store.getSnapshot().resourceTransports.find((item) =>
    item.id === "campaign-flow-captured-village-military-supply-2");
  assert.ok(secondMilitaryConvoy);
  advance(secondMilitaryConvoy.remainingSeconds);
  const suppliedMilitaryVillage = store.getSnapshot().territories.find((territory) => territory.id === target.id);
  assert.equal(suppliedMilitaryVillage.economyState.resources.wood, 370,
    "the captured village must receive its additional local wood supply");
  assert.equal(suppliedMilitaryVillage.economyState.resources.stone, 130,
    "the captured village must receive its additional local stone supply");
  assert.equal(suppliedMilitaryVillage.economyState.resources.iron, 150,
    "the captured village must receive its own iron for recruitment");
  assert.ok(suppliedMilitaryVillage.economyState.resources.food >= 20,
    "the captured village must receive enough local food for recruitment, including any production during transit");

  const villageBarracks = store.dispatch({
    type: "EnqueueBuilding",
    factionId: player.id,
    buildingType: "barracks",
    queueId: "campaign-flow-captured-village-barracks",
    settlementId: target.id,
  });
  assert.equal(villageBarracks.ok, true,
    villageBarracks.detail ?? "captured-village barracks construction rejected");
  advance(60);
  const barracksVillage = store.getSnapshot().territories.find((territory) => territory.id === target.id);
  assert.equal(barracksVillage.combatState.localBuildings.barracks, 1,
    "the captured village must complete its own barracks construction");

  const stationedBeforeRecruitment = barracksVillage.combatState.localGarrison.spearman ?? 0;
  const villageRecruitment = store.dispatch({
    type: "EnqueueUnitTraining",
    factionId: player.id,
    unitType: "spearman",
    quantity: 10,
    queueId: "campaign-flow-captured-village-spearmen",
    settlementId: target.id,
  });
  assert.equal(villageRecruitment.ok, true,
    villageRecruitment.detail ?? "captured-village local spearman recruitment rejected");
  advance(150);
  const recruitedVillage = store.getSnapshot().territories.find((territory) => territory.id === target.id);
  assert.equal(recruitedVillage.combatState.localGarrison.spearman, stationedBeforeRecruitment + 10,
    "completed recruitment must add ten spearmen to the captured village's own garrison");
  assert.equal(store.getSnapshot().territories.find((territory) => territory.id === capital.id)
    .combatState.localGarrison.spearman, capitalAfterCapture.combatState.localGarrison.spearman,
  "recruitment in the captured village must not change the capital's independent garrison");

  const secondTarget = store.getSnapshot().territories
    .filter((territory) => territory.ownerFactionId === null && territory.kind === "village")
    .filter((territory) => territory.id !== target.id
      && core.findMarchPath(store.getSnapshot(), target.position, territory.position))
    .sort((a, b) => Math.hypot(a.position.x - target.position.x, a.position.y - target.position.y)
      - Math.hypot(b.position.x - target.position.x, b.position.y - target.position.y)
      || a.id.localeCompare(b.id))[0];
  assert.ok(secondTarget, "generated world must contain another neutral village for the captured-village garrison");
  const villageGarrisonBeforeDispatch = recruitedVillage.combatState.localGarrison.spearman ?? 0;
  const villageMarch = store.dispatch({
    type: "DispatchMarch",
    factionId: player.id,
    targetTerritoryId: secondTarget.id,
    originTerritoryId: target.id,
    combatOrder: "assault",
    marchId: "campaign-flow-captured-village-assault",
    units: { spearman: 9 },
  });
  assert.equal(villageMarch.ok, true,
    villageMarch.detail ?? "captured-village garrison dispatch rejected");
  assert.equal(store.getSnapshot().territories.find((territory) => territory.id === target.id)
    .combatState.localGarrison.spearman, villageGarrisonBeforeDispatch - 9,
  "dispatch must debit nine spearmen while leaving one local defender in the captured village");
  assert.equal(store.getSnapshot().territories.find((territory) => territory.id === capital.id)
    .combatState.localGarrison.spearman, dispatchedCapital.combatState.localGarrison.spearman,
  "dispatch from a captured village must not debit the capital garrison");

  for (let step = 0; step < 1000
    && store.getSnapshot().marches.some((item) => item.id === "campaign-flow-captured-village-assault");
    step += 1) {
    advance(60);
  }
  const villageMilitaryFinal = store.getSnapshot();
  assert.equal(villageMilitaryFinal.marches.some((item) =>
    item.id === "campaign-flow-captured-village-assault"), false,
  "the captured-village assault must leave no active march");
  const villageBattle = villageMilitaryFinal.chronicle.find((event) =>
    event.type === "battle_resolved" && event.territoryId === secondTarget.id);
  assert.ok(villageBattle, "the captured-village assault must resolve and persist a battle result");
  const finalVillage = villageMilitaryFinal.territories.find((territory) => territory.id === target.id);
  const finalSecond = villageMilitaryFinal.territories.find((territory) => territory.id === secondTarget.id);
  const finalCapital = villageMilitaryFinal.territories.find((territory) => territory.id === capital.id);
  const survivingVillageMarch = 9 - villageBattle.data.attackerLosses;
  if (finalSecond.ownerFactionId === player.id) {
    assert.equal(finalSecond.combatState.localGarrison.spearman, survivingVillageMarch,
      "successful assault must station survivors at the new conquest");
    assert.equal(finalCapital.combatState.localGarrison.spearman, dispatchedCapital.combatState.localGarrison.spearman,
      "successful conquest must not alter the capital garrison");
  } else if (finalVillage.ownerFactionId === player.id) {
    assert.equal(finalVillage.combatState.localGarrison.spearman, villageGarrisonBeforeDispatch - 9 + survivingVillageMarch,
      "surviving spearmen must return to their still-owned captured-village origin");
    assert.equal(finalCapital.combatState.localGarrison.spearman, dispatchedCapital.combatState.localGarrison.spearman,
      "a return to the captured village must not alter the capital garrison");
  } else {
    assert.equal(finalCapital.combatState.localGarrison.spearman,
      dispatchedCapital.combatState.localGarrison.spearman + survivingVillageMarch,
      "when the origin changes hands during travel, surviving spearmen must return to the faction capital");
  }
  assert.equal(core.isValidGameState(villageMilitaryFinal), true,
    "captured-village recruitment, assault and return must preserve canonical GameState validity");
  assert.equal(core.isValidGameState(store.getSnapshot()), true,
    "the post-capture supply and local construction flow must preserve canonical GameState validity");

  console.log("Basic campaign loop: PASS");
  console.log("Checks: new world -> capital construction -> recruitment -> march -> portable save/load -> Combat V2 -> capture/stationed survivors -> resource convoy -> captured-village local construction -> replay/chronicle.");
} finally {
  await server.close();
}
