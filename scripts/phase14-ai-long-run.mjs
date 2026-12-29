import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { calculateSettlementEconomyRates, tickEconomy } = await load("/src/core/economy.ts");
  const { tickAIFactions, dispatchAILogistics, AI_FACTION_RULES } = await load("/src/core/aiFactions.ts");
  const { tickQueues } = await load("/src/core/queues.ts");
  const { executeFactionCommand } = await load("/src/core/factionCommand.ts");
  const { tickResourceTransports } = await load("/src/core/resourceTransport.ts");
  const { findMarchPath } = await load("/src/core/pathfinding.ts");
  const { setTerritoryOwner } = await load("/src/core/tileTerritory.ts");
  const { isGameState, getGameStateValidationReport, exportGameState, importGameState } = await load("/src/core/storage.ts");

  // AI uses the same legacy unlock, legacy-hall requirement, recruitment queue,
  // and march dispatch path as the player for special units.
  const specialFixture = createInitialState({ seed: "phase14-ai-special-unit" });
  const specialFaction = specialFixture.factions.find((faction) => faction.aiControlled);
  assert.ok(specialFaction, "special-unit fixture requires an AI faction");
  const specialCapital = specialFixture.territories.find((territory) =>
    territory.ownerFactionId === specialFaction.id && territory.kind === "capital");
  assert.ok(specialCapital, "special-unit fixture requires an AI capital");
  const specialState = {
    ...specialFixture,
    factions: specialFixture.factions.map((faction) => faction.id === specialFaction.id
      ? { ...faction, legacyProgress: { ...faction.legacyProgress, houseLegacyLevels: {
        ...faction.legacyProgress.houseLegacyLevels, house_01: 1, house_02: 1,
      } }, nextAiDecisionAt: 0 }
      : faction),
    territories: specialFixture.territories.map((territory) => territory.id === specialCapital.id
      ? { ...territory,
        economyState: { ...territory.economyState, resources: { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 }, storageCapacity: { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 }, buildingQueue: [{ id: "ai-special-fixture-build", buildingType: "farm", targetLevel: 2, remainingSeconds: 1000 }], unitQueue: [] },
        combatState: { ...territory.combatState, localBuildings: { barracks: 1, legacy_hall: 1 },
          localGarrison: { ...territory.combatState.localGarrison, house_special_01: 40 } },
      }
      : territory),
  };
  const specialAiTick = tickAIFactions(specialState, 0);
  assert.ok(specialAiTick.events.some((event) => event.kind === "ai_training_queued"
    && event.factionId === specialFaction.id && event.unitType === "house_special_02"),
  "AI must prioritize an unlocked special unit whose combat role is missing from its garrison");
  const specialMarch = specialAiTick.state.marches.find((march) => march.factionId === specialFaction.id);
  assert.ok(specialMarch, "AI expansion must dispatch unlocked special units from the local garrison");
  const specialTarget = specialState.territories.find((territory) =>
    territory.position.x === specialMarch.destination.x && territory.position.y === specialMarch.destination.y);
  assert.ok(specialTarget, "special-unit march must target a canonical territory");
  const specialDefenders = Object.values(specialTarget.combatState?.localGarrison ?? {})
    .reduce((sum, count) => sum + (count ?? 0), 0);
  const expectedSpecialForce = Math.max(20, specialDefenders * 2);
  assert.equal(specialMarch.units.house_special_01, expectedSpecialForce,
    "AI must apply the same expansion force rule to unlocked special units");
  assert.equal(specialAiTick.state.territories.find((territory) => territory.id === specialCapital.id)
    .combatState.localGarrison.house_special_01, 40 - expectedSpecialForce,
    "special-unit dispatch must debit the local capital garrison");


  // A captured AI village must be able to develop and recruit from its own
  // settlement-local queues when the capital's corresponding queue is busy.
  const aiVillageFixture = (seed, now, villageBuildings) => {
    const base = createInitialState({ seed });
    const ai = base.factions.find((faction) => faction.aiControlled);
    const capital = base.territories.find((territory) =>
      territory.ownerFactionId === ai.id && territory.kind === "capital");
    const neutralVillage = base.territories.find((territory) =>
      territory.ownerFactionId === null && territory.kind === "village");
    assert.ok(ai && capital && neutralVillage,
      "AI village development fixture requires an AI capital and neutral village");
    const busyQueue = [{ id: "ai-village-fixture-busy", unitType: "spearman",
      quantity: 1, remainingSeconds: 999999 }];
    return {
      ...base,
      elapsedSeconds: now,
      factions: base.factions.map((faction) => faction.id === ai.id
        ? { ...faction, nextAiDecisionAt: now }
        : faction),
      territories: base.territories.map((territory) => {
        if (territory.id === capital.id) {
          return {
            ...territory,
            economyState: {
              ...territory.economyState,
              resources: { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 },
              storageCapacity: { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 },
              buildingQueue: [{ id: "ai-village-fixture-capital-build", buildingType: "farm",
                targetLevel: 2, remainingSeconds: 999999 }],
              unitQueue: now === 0 ? busyQueue : [],
            },
            combatState: { ...territory.combatState,
              localBuildings: { ...territory.combatState.localBuildings, barracks: 1 } },
          };
        }
        if (territory.id === neutralVillage.id) {
          return {
            ...territory,
            ownerFactionId: ai.id,
            economyState: {
              ...territory.economyState,
              resources: { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 },
              storageCapacity: { wood: 100000, stone: 100000, iron: 100000, food: 100000, gold: 100000 },
              buildingQueue: [],
              unitQueue: [],
            },
            combatState: { ...territory.combatState,
              localBuildings: { ...villageBuildings },
              localGarrison: {},
            },
          };
        }
        return territory;
      }),
      aiFactionId: ai.id,
      villageId: neutralVillage.id,
    };
  };

  const aiMarketFixture = aiVillageFixture("phase14-ai-market-build", 300, { barracks: 1 });
  const aiMarketTick = tickAIFactions(aiMarketFixture, 0);
  const aiMarketVillage = aiMarketTick.state.territories.find((territory) =>
    territory.id === aiMarketFixture.villageId);
  assert.equal(aiMarketVillage?.economyState.buildingQueue[0]?.buildingType, "trading_post",
    "AI with multiple owned settlements and no existing or queued market must establish logistics through the shared building command");

  const villageBuildFixture = aiVillageFixture("phase14-ai-village-build", 300, {});
  const villageBuildTick = tickAIFactions(villageBuildFixture, 0);
  const villageBuild = villageBuildTick.state.territories.find((territory) =>
    territory.id === villageBuildFixture.villageId);
  assert.equal(villageBuild.economyState.buildingQueue[0]?.buildingType, "barracks",
    "AI must build a barracks in its captured village through the shared validated building command");
  const villageBuildDuration = villageBuild.economyState.buildingQueue[0].remainingSeconds;
  const capitalBeforeVillageBuild = villageBuildTick.state.territories.find((territory) =>
    territory.id === villageBuildFixture.territories.find((item) =>
      item.ownerFactionId === villageBuildFixture.aiFactionId && item.kind === "capital").id);
  const completedVillageBuild = tickQueues(villageBuildTick.state, villageBuildDuration);
  const builtVillage = completedVillageBuild.state.territories.find((territory) =>
    territory.id === villageBuildFixture.villageId);
  const capitalAfterVillageBuild = completedVillageBuild.state.territories.find((territory) =>
    territory.id === capitalBeforeVillageBuild.id);
  assert.equal(builtVillage.combatState.localBuildings.barracks, 1,
    "completed AI village construction must apply the barracks to that village's local buildings");
  assert.equal(capitalAfterVillageBuild.combatState.localBuildings.barracks,
    capitalBeforeVillageBuild.combatState.localBuildings.barracks,
    "completing a village building must not change the capital's building levels");
  assert.ok(completedVillageBuild.completions.some((completion) =>
    completion.settlementId === villageBuildFixture.villageId
      && completion.completedBuildings.some((entry) => entry.buildingType === "barracks")),
  "AI village construction completion must identify the correct local settlement");

  const villageRecruitFixture = aiVillageFixture("phase14-ai-village-recruit", 0, { barracks: 1 });
  const villageRecruitTick = tickAIFactions(villageRecruitFixture, 0);
  const villageRecruit = villageRecruitTick.state.territories.find((territory) =>
    territory.id === villageRecruitFixture.villageId);
  assert.equal(villageRecruit.economyState.unitQueue[0]?.unitType, "spearman",
    "AI must recruit spearmen in its captured village through the shared validated training command");
  const villageRecruitEntry = villageRecruit.economyState.unitQueue[0];
  const capitalBeforeVillageRecruit = villageRecruitTick.state.territories.find((territory) =>
    territory.id === villageRecruitFixture.territories.find((item) =>
      item.ownerFactionId === villageRecruitFixture.aiFactionId && item.kind === "capital").id);
  const completedVillageRecruit = tickQueues(villageRecruitTick.state, villageRecruitEntry.remainingSeconds);
  const recruitedVillage = completedVillageRecruit.state.territories.find((territory) =>
    territory.id === villageRecruitFixture.villageId);
  const capitalAfterVillageRecruit = completedVillageRecruit.state.territories.find((territory) =>
    territory.id === capitalBeforeVillageRecruit.id);
  assert.equal(recruitedVillage.combatState.localGarrison.spearman, villageRecruitEntry.quantity,
    "completed AI village recruitment must add the trained spearmen to that village's local garrison");
  assert.deepEqual(capitalAfterVillageRecruit.combatState.localGarrison,
    capitalBeforeVillageRecruit.combatState.localGarrison,
    "completing village recruitment must not add troops to the capital garrison");
  assert.ok(completedVillageRecruit.completions.some((completion) =>
    completion.settlementId === villageRecruitFixture.villageId
      && completion.completedUnits.some((entry) => entry.unitType === "spearman")),
  "AI village recruitment completion must identify the correct local settlement");

  // End-to-end AI outpost logistics: capital market -> captured village stockpile
  // -> local recruitment queues -> autonomous expansion dispatch.
  const logisticsBase = createInitialState({ seed: "phase14-ai-village-logistics-war" });
  const logisticsAi = logisticsBase.factions.find((faction) => faction.aiControlled);
  const logisticsCapital = logisticsBase.territories.find((territory) =>
    territory.ownerFactionId === logisticsAi.id && territory.kind === "capital");
  const logisticsNeutrals = logisticsBase.territories
    .filter((territory) => territory.ownerFactionId === null && territory.kind === "village")
    .sort((a, b) => a.id.localeCompare(b.id));
  const logisticsVillageTemplate = logisticsNeutrals.find((candidate) =>
    findMarchPath(logisticsBase, logisticsCapital.position, candidate.position) !== null
      && logisticsNeutrals.some((target) => target.id !== candidate.id
        && findMarchPath(logisticsBase, candidate.position, target.position) !== null));
  assert.ok(logisticsAi && logisticsCapital && logisticsVillageTemplate,
    "AI logistics-war fixture requires a reachable captured village and a second expansion target");
  const logisticsOwned = setTerritoryOwner(logisticsBase, logisticsVillageTemplate.id, logisticsAi.id);
  const logisticsState = {
    ...logisticsOwned,
    factions: logisticsOwned.factions.map((faction) => faction.id === logisticsAi.id
      ? { ...faction, nextAiDecisionAt: 0 }
      : faction.aiControlled ? { ...faction, nextAiDecisionAt: 999999 } : faction),
    territories: logisticsOwned.territories.map((territory) => {
      if (territory.id === logisticsCapital.id) return {
        ...territory,
        economyState: {
          ...territory.economyState,
          resources: { wood: 1000, stone: 1000, iron: 1000, food: 1000, gold: 1000 },
          storageCapacity: { wood: 1000, stone: 1000, iron: 1000, food: 1000, gold: 1000 },
          buildingQueue: [{ id: "ai-logistics-capital-build-busy", buildingType: "farm",
            targetLevel: 1, remainingSeconds: 999999 }],
          unitQueue: [{ id: "ai-logistics-capital-training-busy", unitType: "spearman",
            quantity: 1, remainingSeconds: 999999 }],
        },
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, barracks: 1, trading_post: 1 },
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } },
      };
      if (territory.id === logisticsVillageTemplate.id) return {
        ...territory,
        economyState: {
          ...territory.economyState,
          resources: { wood: 0, stone: 800, iron: 0, food: 0, gold: 800 },
          storageCapacity: { wood: 800, stone: 800, iron: 800, food: 800, gold: 800 },
          buildingQueue: [{ id: "ai-logistics-village-build-busy", buildingType: "farm",
            targetLevel: 1, remainingSeconds: 999999 }],
          unitQueue: [],
        },
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, barracks: 1 },
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } },
      };
      // This scenario isolates the local recruitment-to-dispatch pipeline.
      // A separate defended-village test covers the 2x force requirement.
      if (territory.ownerFactionId === null && territory.kind === "village") return {
        ...territory,
        combatState: { ...territory.combatState,
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } },
      };
      return territory;
    }),
  };
  assert.equal(isGameState(logisticsState), true,
    "AI logistics-war fixture must satisfy canonical state validation");
  let suppliedVillageState = logisticsState;
  for (const expectedResource of ["food", "iron", "wood"]) {
    const convoy = dispatchAILogistics(suppliedVillageState, logisticsAi.id,
      suppliedVillageState.elapsedSeconds);
    assert.equal(convoy.event?.kind, "ai_resource_transport_dispatched",
      "AI must use its market logistics to supply an owned captured village");
    assert.equal(convoy.event.resource, expectedResource,
      "AI logistics must prioritize the captured village's largest local resource deficit deterministically");
    suppliedVillageState = convoy.state;
    const activeConvoy = suppliedVillageState.resourceTransports.find((item) =>
      item.id === convoy.event.transportId);
    assert.ok(activeConvoy, "AI supply convoy must enter the canonical transport queue");
    const convoySave = exportGameState(suppliedVillageState);
    const restoredConvoyState = importGameState(convoySave);
    assert.deepEqual(JSON.parse(JSON.stringify(restoredConvoyState)), JSON.parse(JSON.stringify(suppliedVillageState)),
      "portable save/load must preserve an in-flight AI captured-village supply convoy and its local stockpiles");
    suppliedVillageState = tickResourceTransports(restoredConvoyState, activeConvoy.remainingSeconds);
    assert.ok(suppliedVillageState.territories.find((territory) =>
      territory.id === logisticsVillageTemplate.id).economyState.resources[expectedResource] > 0,
    "AI convoy arrival must credit the captured village's own local stockpile");
  }
  const firstVillageRecruitment = tickAIFactions(suppliedVillageState, 0);
  let suppliedVillage = firstVillageRecruitment.state.territories.find((territory) =>
    territory.id === logisticsVillageTemplate.id);
  assert.equal(suppliedVillage.economyState.unitQueue[0]?.unitType, "spearman",
    "AI must convert resources delivered by its own logistics into captured-village recruitment");
  const queuedRecruitmentSave = exportGameState(firstVillageRecruitment.state);
  const restoredRecruitmentState = importGameState(queuedRecruitmentSave);
  assert.deepEqual(JSON.parse(JSON.stringify(restoredRecruitmentState)),
    JSON.parse(JSON.stringify(firstVillageRecruitment.state)),
    "portable save/load must preserve AI captured-village recruitment queues and the settlement-local garrison");
  suppliedVillageState = tickQueues(restoredRecruitmentState,
    suppliedVillage.economyState.unitQueue[0].remainingSeconds).state;
  assert.equal(suppliedVillageState.territories.find((territory) =>
    territory.id === logisticsVillageTemplate.id).combatState.localGarrison.spearman,
  AI_FACTION_RULES.trainingBatchSize,
  "completed AI recruitment must place troops in the captured village garrison");
  const secondVillageRecruitment = tickAIFactions(suppliedVillageState,
    AI_FACTION_RULES.decisionIntervalSeconds);
  suppliedVillage = secondVillageRecruitment.state.territories.find((territory) =>
    territory.id === logisticsVillageTemplate.id);
  assert.equal(suppliedVillage.economyState.unitQueue[0]?.unitType, "spearman",
    "AI must continue recruiting from the same captured village after the first batch");
  suppliedVillageState = tickQueues(secondVillageRecruitment.state,
    suppliedVillage.economyState.unitQueue[0].remainingSeconds).state;
  const thirdVillageDecision = tickAIFactions(suppliedVillageState,
    AI_FACTION_RULES.decisionIntervalSeconds * 2);
  const villageWarMarch = thirdVillageDecision.state.marches.find((march) =>
    march.factionId === logisticsAi.id);
  assert.ok(villageWarMarch,
    "AI must turn locally recruited captured-village troops into an autonomous expansion march");
  assert.deepEqual(villageWarMarch.origin, logisticsVillageTemplate.position,
    "AI expansion must depart from the captured village that produced the troops");
  assert.equal(villageWarMarch.units.spearman, 5,
    "AI must dispatch the configured share of the captured village's accumulated local garrison");
  assert.equal(isGameState(thirdVillageDecision.state), true,
    "AI logistics, local recruitment and expansion must preserve canonical GameState validity");

  // A captured AI outpost with local production must sustain its own garrison
  // over repeated economy periods; stockpiles are never pooled with the capital.
  const sustainabilityBase = createInitialState({ seed: "phase14-ai-village-sustainability" });
  const sustainabilityAi = sustainabilityBase.factions.find((faction) => faction.aiControlled);
  const sustainabilityVillage = sustainabilityBase.territories.find((territory) =>
    territory.ownerFactionId === null && territory.kind === "village");
  assert.ok(sustainabilityAi && sustainabilityVillage,
    "sustainability fixture requires an AI faction and neutral village");
  const sustainabilityOwned = setTerritoryOwner(sustainabilityBase, sustainabilityVillage.id, sustainabilityAi.id);
  const sustainabilityState = {
    ...sustainabilityOwned,
    territories: sustainabilityOwned.territories.map((territory) => territory.id === sustainabilityVillage.id
      ? {
        ...territory,
        economyState: {
          ...territory.economyState,
          resources: { wood: 100, stone: 100, iron: 100, food: 100, gold: 100 },
          storageCapacity: { wood: 5000, stone: 5000, iron: 5000, food: 5000, gold: 5000 },
          buildingQueue: [],
          unitQueue: [],
        },
        combatState: {
          ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings,
            lumber_mill: 1, quarry: 1, iron_mine: 1, farm: 1 },
          localGarrison: { spearman: 5 },
        },
      }
      : territory),
  };
  const sustainabilityRates = calculateSettlementEconomyRates(sustainabilityState, sustainabilityVillage.id);
  assert.ok(sustainabilityRates.food > 0,
    "a locally farmed AI village must cover the upkeep of its five-spearman garrison");
  for (const resource of ["wood", "stone", "iron", "food"]) {
    assert.ok(sustainabilityRates[resource] > 0,
      "captured-village local production must remain net-positive for " + resource);
  }
  const firstSixHours = tickEconomy(sustainabilityState, 6 * 3600).state;
  const savedSustainabilityState = importGameState(exportGameState(firstSixHours));
  const secondSixHours = tickEconomy(savedSustainabilityState, 6 * 3600).state;
  const uninterruptedTwelveHours = tickEconomy(firstSixHours, 6 * 3600).state;
  assert.deepEqual(JSON.parse(JSON.stringify(secondSixHours)), JSON.parse(JSON.stringify(uninterruptedTwelveHours)),
    "AI village production and upkeep must continue identically after a six-hour save/load boundary");
  const sustainedVillage = secondSixHours.territories.find((territory) =>
    territory.id === sustainabilityVillage.id);
  for (const resource of ["wood", "stone", "iron", "food"]) {
    assert.ok(sustainedVillage.economyState.resources[resource] > 100,
      "AI captured-village " + resource + " stockpile must grow over twelve hours after save/load");
  }
  assert.equal(isGameState(secondSixHours), true,
    "twelve-hour AI outpost economy must preserve canonical GameState validity");

  const runScenario = () => {
    let state = createInitialState({ seed: "phase14-ai-long-run" });
    let aiEventCount = 0;
    const startedAt = performance.now();
    let firstExpansionDispatchTick = null;

    for (let tick = 0; tick < 96; tick += 1) {
      const result = tickSimulation(state, { dtSeconds: 300, speed: 1 });
      state = result.state;
      aiEventCount += result.aiEvents.length;
      if (firstExpansionDispatchTick === null && state.marches.some((march) => march.id.startsWith("ai-expansion-"))) firstExpansionDispatchTick = tick + 1;
      if (!isGameState(state)) console.error("Invalid AI tick", getGameStateValidationReport(state), JSON.stringify({ tick, elapsedSeconds: state.elapsedSeconds, factions: state.factions.map((f) => ({ id: f.id, rank: f.rank, nextAiDecisionAt: f.nextAiDecisionAt })), territories: state.territories.filter((t) => t.ownerFactionId && Object.keys(t.combatState.localGarrison).length).map((t) => ({ id: t.id, owner: t.ownerFactionId, garrison: t.combatState.localGarrison, unitQueue: t.economyState.unitQueue, buildingQueue: t.economyState.buildingQueue })), marches: state.marches }));
      assert.equal(isGameState(state), true, "GameState must remain valid after every AI simulation tick");
      for (const territory of state.territories) {
        for (const [resource, amount] of Object.entries(territory.economyState.resources)) {
          assert.ok(Number.isFinite(amount) && amount >= 0,
            "settlement resource balance must remain finite and non-negative: " + territory.id + "/" + resource);
        }
      }
      const marchIds = state.marches.map((march) => march.id);
      assert.equal(new Set(marchIds).size, marchIds.length, "active march IDs must remain unique");
      state.chronicle.forEach((event, index) => {
        assert.equal(event.seq, index + 1, "chronicle sequence must remain contiguous");
      });
    }

    assert.ok(aiEventCount > 0, "long-run scenario must exercise autonomous AI decisions");
    assert.ok(firstExpansionDispatchTick !== null && firstExpansionDispatchTick <= 60,
      "autonomous AI must dispatch a neutral expansion within five hours; first dispatch tick=" + firstExpansionDispatchTick);
    const aiFactionIds = new Set(state.factions.filter((faction) => faction.aiControlled).map((faction) => faction.id));
    const aiCapturedVillage = state.territories.some((territory) =>
      territory.kind === "village" && territory.ownerFactionId !== null && aiFactionIds.has(territory.ownerFactionId));
    const aiCaptureChronicle = state.chronicle.some((event) =>
      event.type === "territory_captured" && aiFactionIds.has(event.primaryFactionId));
    const aiDiagnostics = [...aiFactionIds].map((factionId) => {
      const capital = state.territories.find((territory) =>
        territory.ownerFactionId === factionId && territory.kind === "capital");
      return {
        factionId,
        capitalId: capital?.id,
        garrison: capital?.combatState?.localGarrison,
        buildings: capital?.combatState?.localBuildings,
        buildingQueue: capital?.economyState?.buildingQueue,
        unitQueue: capital?.economyState?.unitQueue,
        resources: capital?.economyState?.resources,
        ownedVillages: state.territories.filter((territory) =>
          territory.kind === "village" && territory.ownerFactionId === factionId).map((territory) => territory.id),
        marches: state.marches.filter((march) => march.factionId === factionId).map((march) => ({
          id: march.id, destination: march.destination, remainingSeconds: march.remainingSeconds,
          units: march.units,
        })),
        nextAiDecisionAt: state.factions.find((faction) => faction.id === factionId)?.nextAiDecisionAt,
      };
    });
    if (!aiCapturedVillage) {
      const factionId = [...aiFactionIds][0];
      const capital = state.territories.find(t => t.ownerFactionId === factionId && t.kind === "capital");
      const probe = executeFactionCommand(state, { type: "EnqueueUnitTraining", factionId, unitType: "spearman", quantity: 1, queueId: "ai-expansion-diagnostic", settlementId: capital.id });
      console.error("Expansion recruitment diagnostic:", probe.ok ? "accepted" : probe.detail);
    }
    assert.ok(aiCapturedVillage,
      "autonomous AI must complete at least one neutral village expansion during the eight-hour capture window; diagnostics="
        + JSON.stringify({ elapsedSeconds: state.elapsedSeconds, aiEventCount, aiDiagnostics }));
    assert.ok(aiCaptureChronicle,
      "AI expansion must be recorded in the canonical territory-captured chronicle");
    return { state, aiEventCount, elapsedMs: performance.now() - startedAt,
      aiOwnedVillages: state.territories.filter((territory) =>
        territory.kind === "village" && territory.ownerFactionId !== null && aiFactionIds.has(territory.ownerFactionId)).length };
  };

  const first = runScenario();
  const second = runScenario();
  assert.deepEqual(JSON.parse(JSON.stringify(first.state)), JSON.parse(JSON.stringify(second.state)),
    "same seed and same tick inputs must produce identical long-run AI simulation state");

  // Balance audit uses the actual one-hour turn size, not five-minute
  // substeps. Each seed runs independently for a full 24-turn campaign.
  for (const seed of ["balance-long-1", "balance-long-2", "balance-long-3"]) {
    let campaign = createInitialState({ seed });
    let captures = 0;
    let battles = 0;
    let decisions = 0;
    for (let turn = 1; turn <= 24; turn++) {
      const step = tickSimulation(campaign, { dtSeconds: 3600, speed: 1 });
      campaign = step.state;
      captures += step.resolvedBattles.filter(b => b.captured).length;
      battles += step.resolvedBattles.length;
      decisions += step.aiEvents.length;
      assert.equal(campaign.elapsedSeconds, turn * 3600);
      assert.equal(isGameState(campaign), true, seed + " invalid at turn " + turn);
      for (const territory of campaign.territories) {
        if (!territory.economyState) continue;
        for (const [resource, amount] of Object.entries(territory.economyState.resources)) {
          assert.ok(Number.isFinite(amount) && amount >= 0 &&
            amount <= territory.economyState.storageCapacity[resource],
            seed + " turn " + turn + " invalid resource " + resource);
        }
      }
    }
    const aiIds = new Set(campaign.factions.filter(f => f.aiControlled).map(f => f.id));
    const villages = campaign.territories.filter(t => t.kind === "village" && aiIds.has(t.ownerFactionId)).length;
    console.log(`24-turn balance seed=${seed} AI events=${decisions} battles=${battles} captures=${captures} final AI villages=${villages}`);
    assert.ok(decisions > 0, seed + " must exercise autonomous AI decisions");
  }

  // Resume the autonomous campaign from a portable save. Both the original
  // in-memory state and the restored state must make identical AI decisions,
  // marches, captures, economy updates, and Chronicle entries after loading.
  const aiPortableSave = exportGameState(first.state);
  let uninterrupted = first.state;
  let resumed = importGameState(aiPortableSave);
  assert.deepEqual(JSON.parse(JSON.stringify(resumed)), JSON.parse(JSON.stringify(uninterrupted)),
    "portable save/load must preserve the complete long-run AI campaign state");
  for (let tick = 0; tick < 20; tick += 1) {
    uninterrupted = tickSimulation(uninterrupted, { dtSeconds: 300, speed: 1 }).state;
    resumed = tickSimulation(resumed, { dtSeconds: 300, speed: 1 }).state;
    assert.deepEqual(JSON.parse(JSON.stringify(resumed)), JSON.parse(JSON.stringify(uninterrupted)),
      "AI campaign must continue deterministically after portable save/load at resume tick " + tick);
    assert.equal(isGameState(resumed), true,
      "resumed AI campaign must remain a valid GameState at tick " + tick);
  }

  console.log("Phase 14 AI long-run reliability: PASS");
  console.log("Ticks per run: 96 (five-hour dispatch checkpoint, eight-hour capture window); AI events: " + first.aiEventCount + "; AI-owned villages: " + first.aiOwnedVillages + "; measured runtime: " + first.elapsedMs.toFixed(1) + "ms.");
  console.log("Checks: per-tick state validity, finite economy, unique marches, chronicle sequence, deterministic replay, AI portable save/resume continuity.");
} finally {
  await server.close();
}
