import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { appendChronicle, queryChronicle, describeChronicleEvent, formatChronicleTime } =
    await load("/src/core/chronicle.ts");
  const { calculateVassalAcceptanceScore, AI_FACTION_RULES, VASSAL_POLICY_RULES,
    VASSAL_ACCEPTANCE_RULES, getVassalPolicy, getVassalState } = await load("/src/core/aiFactions.ts");
  const { calculateEconomyRates, exchangeMarketResources, MARKET_EXCHANGE_RULES } = await load("/src/core/economy.ts");
  const { getBuildingConstructionDurationSeconds, CAMPAIGN_WORK_HOUR_GAME_SECONDS, BUILDING_QUEUE_RULES, enqueueBuilding } = await load("/src/core/queues.ts");
  const { projectSettlements, getSettlementProjection } = await load("/src/core/settlementModel.ts");

  const initial = createInitialState({ seed: "phase13-diplomacy-chronicle" });
  const overlord = initial.factions.find((faction) => !faction.aiControlled);
  const vassal = initial.factions.find((faction) => faction.aiControlled);
  assert.ok(overlord && vassal, "fixture requires player and AI factions");

  const score = calculateVassalAcceptanceScore(initial, overlord.id, vassal.id);
  assert.ok(Number.isSafeInteger(score), "vassal acceptance score must be a stable integer");
  assert.equal(calculateVassalAcceptanceScore(initial, overlord.id, vassal.id), score,
    "acceptance score must be deterministic");
  assert.equal(AI_FACTION_RULES.minimumAcceptanceScore, 100,
    "UI eligibility must use the Core acceptance threshold");

  // D9: war pressure is additive, capped at the Unity-approved value of 50.
  assert.equal(VASSAL_ACCEPTANCE_RULES.warPressureCap, 50);
  const hostileFactions = initial.factions.filter((faction) =>
    faction.id !== overlord.id && faction.id !== vassal.id);
  assert.ok(hostileFactions.length >= 1, "fixture requires a shared hostile faction");
  const sharedHostile = hostileFactions[0];
  const hostileCapital = initial.territories.find((territory) =>
    territory.ownerFactionId === sharedHostile.id && territory.kind === "capital");
  assert.ok(hostileCapital, "fixture requires the shared hostile capital");
  const sharedWarState = {
    ...initial,
    marches: [
      { id: "overlord-shared-war", factionId: overlord.id, origin: { x: 0, y: 0 },
        destination: { ...hostileCapital.position }, units: { spearman: 1 }, status: "outbound", remainingSeconds: 30 },
      { id: "vassal-shared-war", factionId: vassal.id, origin: { x: 1, y: 0 },
        destination: { ...hostileCapital.position }, units: { spearman: 1 }, status: "outbound", remainingSeconds: 30 },
    ],
  };
  assert.equal(calculateVassalAcceptanceScore(sharedWarState, overlord.id, vassal.id) - score, 15,
    "one shared hostile target must derive 15 pressure from active marches");
  const multipleSharedWars = {
    ...sharedWarState,
    marches: [...sharedWarState.marches,
      ...hostileFactions.slice(1).map((enemy, index) => {
        const target = initial.territories.find((territory) =>
          territory.ownerFactionId === enemy.id && territory.kind === "capital");
        assert.ok(target, "fixture requires every shared hostile capital");
        return [
          { id: `overlord-shared-war-${index}`, factionId: overlord.id, origin: { x: 0, y: 0 },
            destination: { ...target.position }, units: { spearman: 1 }, status: "outbound", remainingSeconds: 30 },
          { id: `vassal-shared-war-${index}`, factionId: vassal.id, origin: { x: 1, y: 0 },
            destination: { ...target.position }, units: { spearman: 1 }, status: "outbound", remainingSeconds: 30 },
        ];
      }).flat()],
  };
  assert.equal(calculateVassalAcceptanceScore(multipleSharedWars, overlord.id, vassal.id) - score,
    Math.min(VASSAL_ACCEPTANCE_RULES.warPressureCap, hostileFactions.length * 15),
    "state-derived shared war pressure must respect the 50-point cap");

  // D10: the existing-overlord penalty is determined by relative prestige,
  // not by the old overlord's king flag. Ties take the ordinary -40 penalty.
  const previousOverlord = initial.factions.find((faction) =>
    faction.id !== overlord.id && faction.id !== vassal.id);
  assert.ok(previousOverlord, "fixture requires a third faction for the prior overlord");
  const withPriorOverlord = (oldPrestige) => ({
    ...initial,
    factions: initial.factions.map((faction) => {
      if (faction.id === overlord.id) return { ...faction, prestige: 100 };
      if (faction.id === previousOverlord.id) return { ...faction, prestige: oldPrestige, isKing: true };
      return faction;
    }),
    vassalRelations: [{
      overlordFactionId: previousOverlord.id,
      vassalFactionId: vassal.id,
      tributeRate: 0.2,
      tributeIntervalSeconds: 3600,
      nextTributeAt: 3600,
    }],
  });
  const noPriorRelation = calculateVassalAcceptanceScore(initial, overlord.id, vassal.id);
  assert.equal(calculateVassalAcceptanceScore(withPriorOverlord(101), overlord.id, vassal.id) - noPriorRelation,
    -VASSAL_ACCEPTANCE_RULES.existingOverlordHigherPrestigePenalty,
    "higher-prestige previous overlord must use the -20 penalty");
  assert.equal(calculateVassalAcceptanceScore(withPriorOverlord(100), overlord.id, vassal.id) - noPriorRelation,
    -VASSAL_ACCEPTANCE_RULES.existingOverlordPenalty,
    "equal prestige must use the -40 penalty");
  assert.equal(calculateVassalAcceptanceScore(withPriorOverlord(99), overlord.id, vassal.id) - noPriorRelation,
    -VASSAL_ACCEPTANCE_RULES.existingOverlordPenalty,
    "lower-prestige previous overlord must use the -40 penalty");

  // D2: markets exchange gold for resources and never generate gold passively.
  const marketCapital = initial.territories.find((territory) =>
    territory.ownerFactionId === overlord.id && territory.kind === "capital");
  const baseGoldRate = calculateEconomyRates(initial)[overlord.id].gold;
  const marketState = {
    ...initial,
    factions: initial.factions.map((faction) => faction.id === overlord.id ? {
      ...faction,
      buildings: { trading_post: 2 },
      resources: { ...faction.resources, gold: 100, wood: 0 },
    } : faction),
    territories: initial.territories.map((territory) => territory.id === marketCapital.id ? {
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, gold: 100, wood: 0 } },
      combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, trading_post: 2 } },
    } : territory),
  };
  const beforeMarketRates = calculateEconomyRates(marketState)[overlord.id];
  assert.equal(beforeMarketRates.gold, baseGoldRate,
    "market levels must not add passive gold beyond population and lord-castle income");
  assert.equal(beforeMarketRates.food, -5, "new-game player starts with five spearmen and pays their food upkeep");
  const exchanged = exchangeMarketResources(marketState, overlord.id, "wood", 3);
  const afterExchange = exchanged.territories.find((territory) => territory.id === marketCapital.id);
  assert.equal(afterExchange.economyState.resources.gold, 70);
  assert.equal(afterExchange.economyState.resources.wood, 45);
  assert.equal(MARKET_EXCHANGE_RULES.goldPerLot, 10);
  assert.throws(() => exchangeMarketResources(marketState, overlord.id, "wood", 11),
    /market level limit/);
  assert.throws(() => exchangeMarketResources(marketState, overlord.id, "wood", 0),
    /positive safe integer/);
  assert.throws(() => exchangeMarketResources({
    ...marketState,
    factions: marketState.factions.map((faction) => faction.id === overlord.id
      ? { ...faction, resources: { ...faction.resources, gold: 0 } } : faction),
    territories: marketState.territories.map((territory) => territory.id === marketCapital.id ? {
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, gold: 0 } },
    } : territory),
  }, overlord.id, "wood", 1), /Insufficient settlement gold/);

  // D3: one Unity campaign work hour maps to 60 game-clock seconds at 1x.
  assert.equal(CAMPAIGN_WORK_HOUR_GAME_SECONDS, 60);
  assert.deepEqual([1, 2, 3, 4, 5].map(getBuildingConstructionDurationSeconds),
    [60, 120, 300, 600, 1200]);
  assert.throws(() => getBuildingConstructionDurationSeconds(0), /positive safe integer/);
  assert.deepEqual([1, 2, 3, 4, 5].map((level) => BUILDING_QUEUE_RULES.lumber_mill(level).durationSeconds),
    [60, 120, 300, 600, 1200], "actual building queue rules must use the approved work-hour conversion");
  const capitalId = initial.territories.find((territory) =>
    territory.ownerFactionId === overlord.id && territory.kind === "capital")?.id;
  assert.ok(capitalId, "fixture requires a capital");
  const capitalBefore = initial.territories.find((territory) => territory.id === capitalId);
  const capitalBuild = enqueueBuilding(initial, overlord.id, "lumber_mill", "capital-build-test", capitalId);
  assert.equal(capitalBuild.territories.find((territory) => territory.id === capitalId)
    .economyState.buildingQueue[0]?.remainingSeconds,
    60, "capital construction command must resolve against the capital-local queue");

  // D6: schema-v3 faction data is projected to the capital only. Other
  // settlements must not receive invented buildings, queues, or local stock.
  const extraSettlement = initial.territories.find((territory) =>
    territory.ownerFactionId === null && territory.kind === "village");
  assert.ok(extraSettlement, "fixture requires an unowned village");
  const ownedVillageState = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === extraSettlement.id ? {
      ...territory,
      ownerFactionId: overlord.id,
      economyState: { ...territory.economyState, resources: {
        ...territory.economyState.resources, wood: 500, stone: 500,
      } },
    } : territory),
  };
  const nonCapitalBuild = enqueueBuilding(ownedVillageState, overlord.id, "lumber_mill",
    "non-capital-build-test", extraSettlement.id);
  assert.equal(nonCapitalBuild.territories.find((territory) => territory.id === extraSettlement.id)
    .economyState.buildingQueue.length, 1,
    "owned non-capital settlements must have their own independent construction queue");
  const capitalAfterNonCapitalBuild = nonCapitalBuild.territories.find((territory) =>
    territory.ownerFactionId === overlord.id && territory.kind === "capital");
  assert.equal(capitalAfterNonCapitalBuild.economyState.resources.wood,
    capitalBefore.economyState.resources.wood,
    "non-capital construction must not debit the capital settlement stockpile");
  const projectionState = {
    ...initial,
    territories: initial.territories.map((territory) => {
      if (territory.id === extraSettlement.id) return { ...territory, ownerFactionId: overlord.id };
      if (territory.id === capitalId) return {
        ...territory,
        combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, lumber_mill: 2 } },
        economyState: { ...territory.economyState, buildingQueue: [{ id: "capital-build", buildingType: "farm",
          targetLevel: 1, remainingSeconds: 30 }] },
      };
      return territory;
    }),
    factions: initial.factions.map((faction) => faction.id === overlord.id ? {
      ...faction,
      buildings: { ...faction.buildings, lumber_mill: 2 },
      queues: { ...faction.queues, buildings: [{ id: "capital-build", buildingType: "farm",
        targetLevel: 1, remainingSeconds: 30 }] },
    } : faction),
  };
  const projections = projectSettlements(projectionState);
  const capitalProjection = projections.find((settlement) =>
    settlement.ownerFactionId === overlord.id && settlement.isCapital);
  const villageProjection = getSettlementProjection(projectionState, extraSettlement.id);
  assert.equal(capitalProjection?.compatibilityMode, "settlement_local");
  assert.equal(capitalProjection?.buildingLevels.lumber_mill, 2);
  assert.equal(capitalProjection?.buildingQueue.length, 1);
  assert.equal(capitalProjection?.sharedFactionResources?.gold, overlord.resources.gold);
  assert.equal(villageProjection?.compatibilityMode, "settlement_local");
  assert.deepEqual(villageProjection?.buildingLevels, {});
  assert.equal(villageProjection?.buildingQueue.length, 0);
  assert.equal(villageProjection?.sharedFactionResources, null);
  assert.equal(initial.territories.find((territory) => territory.id === extraSettlement.id)?.ownerFactionId,
    null, "projection setup must not mutate the original schema-v3 state");

  const legacyRelation = { tributeRate: 0.1 };
  assert.equal(getVassalPolicy(legacyRelation), "generous", "legacy 10% rate must retain its policy meaning");
  assert.equal(getVassalState(39), "loyal");
  assert.equal(getVassalState(40), "restless");
  assert.equal(getVassalState(70), "disloyal");
  assert.equal(getVassalState(90), "rebellion");
  assert.equal(VASSAL_POLICY_RULES.tributeRate.generous, 0.1);
  assert.equal(VASSAL_POLICY_RULES.tributeRate.standard, 0.2);
  assert.equal(VASSAL_POLICY_RULES.tributeRate.harsh, 0.35);

  const withHistory = appendChronicle(initial, [
    { type: "vassalage_established", primaryFactionId: overlord.id, secondaryFactionId: vassal.id, data: {} },
    { type: "tribute_policy_changed", primaryFactionId: overlord.id, secondaryFactionId: vassal.id,
      data: { from: "standard", to: "harsh" } },
    { type: "vassalage_ended", primaryFactionId: overlord.id, secondaryFactionId: vassal.id,
      data: { reason: "independence" } },
  ]);
  const diplomaticHistory = queryChronicle(withHistory.chronicle, {
    categories: ["political", "economic"], factionId: overlord.id,
  });
  assert.equal(diplomaticHistory.length, 3, "persistent diplomacy history must include vassalage, policy, and independence");
  assert.match(describeChronicleEvent(diplomaticHistory[0]), new RegExp(vassal.name));
  assert.match(describeChronicleEvent(diplomaticHistory[1]), /harsh/);
  assert.match(describeChronicleEvent(diplomaticHistory[2]), /독립/);
  assert.equal(formatChronicleTime(diplomaticHistory[0].atSeconds), "1일 00:00");

  console.log("Phase 13 diplomacy visibility: PASS");
  console.log("Checks: D2 market exchange/no passive gold, D3 work-hour conversion, D6 capital-only schema-v3 projection, D9 capped war pressure, D10 prestige penalty, deterministic acceptance, legacy policy fallback, discontent thresholds, persistent political/economic history.");
} finally {
  await server.close();
}
