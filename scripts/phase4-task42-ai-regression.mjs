import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const { createInitialState } = await server.ssrLoadModule("/src/core/newGame.ts");
  const { AI_FACTION_RULES, initializeAIFactions, establishVassalage, requestJointAttack, tickAIFactions,
    calculateVassalAcceptanceScore, getVassalState, setVassalTributePolicy, getVassalDecisionRoll,
    chooseAICombatOrder } =
    await server.ssrLoadModule("/src/core/aiFactions.ts");
  const { tickSimulation } = await server.ssrLoadModule("/src/core/simulation.ts");
  const { tickMarches, dispatchMarch, dispatchMarchToTerritory } = await server.ssrLoadModule("/src/core/march.ts");
  const { findMarchPath } = await server.ssrLoadModule("/src/core/pathfinding.ts");
  const { enqueueBuilding, enqueueUnitTraining, tickQueues, UNIT_QUEUE_RULES } = await server.ssrLoadModule("/src/core/queues.ts");
  const { calculateEconomyRates } = await server.ssrLoadModule("/src/core/economy.ts");
  const { isGameState, getGameStateValidationReport } = await server.ssrLoadModule("/src/core/storage.ts");
  const { checkCoronationEligibility, performCoronation, getWorldRegionId,
    checkGrandLordPromotionEligibility, performGrandLordPromotion } = await server.ssrLoadModule("/src/core/kingdom.ts");
  const { createGameStore } = await server.ssrLoadModule("/src/core/store.ts");
  const { executeFactionCommand } = await server.ssrLoadModule("/src/core/factionCommand.ts");
  const { generateWorld } = await server.ssrLoadModule("/src/core/worldGen.ts");
  const { setTerritoryOwner, getTileControlComponents } = await server.ssrLoadModule("/src/core/tileTerritory.ts");

  const initial = createInitialState({ seed: "phase4-task42-ai-regression" });
  const player = initial.factions.find((f) => !f.aiControlled);
  const aiFactions = initial.factions.filter((f) => f.aiControlled);
  assert.ok(player, "new game must have a human-controlled faction");
  assert.ok(aiFactions.length > 0, "new game must initialize independent AI factions");
  assert.ok(aiFactions.every((f) => f.nextAiDecisionAt === 0), "AI decisions must be due at game start");

  const firstTick = tickSimulation(initial, { dtSeconds: 1 });
  assert.ok(firstTick.aiEvents.some((event) => event.kind === "ai_building_queued"),
    "central simulation tick must invoke autonomous AI decisions");
  assert.ok(firstTick.state.territories.some((territory) => territory.ownerFactionId
    && territory.kind === "capital" && territory.economyState
    && (territory.economyState.buildingQueue.length > 0 || territory.economyState.unitQueue.length > 0)),
    "AI factions must enqueue autonomous production in their own capital queues");

  // AI economy/building/recruitment must use the same validated queue reducers as the player.
  const queueAi = aiFactions[0];
  const queueAiCapital = initial.territories.find((territory) =>
    territory.ownerFactionId === queueAi.id && territory.kind === "capital");
  assert.ok(queueAiCapital, "AI queue fixture requires an owned capital");
  const aiBuildingExpected = enqueueBuilding(initial, queueAi.id, "barracks",
    `ai-building-${queueAi.id}-0-${queueAiCapital.id}`, queueAiCapital.id);
  const aiBuildingActual = tickAIFactions(initial, 0).state.factions.find((faction) => faction.id === queueAi.id);
  const aiBuildingExpectedFaction = aiBuildingExpected.factions.find((faction) => faction.id === queueAi.id);
  const expectedBuildingCapital = aiBuildingExpected.territories.find((territory) => territory.id === queueAiCapital.id);
  const actualBuildingCapital = tickAIFactions(initial, 0).state.territories.find((territory) => territory.id === queueAiCapital.id);
  assert.deepEqual(actualBuildingCapital.economyState.buildingQueue, expectedBuildingCapital.economyState.buildingQueue,
    "AI construction must use the same settlement queue slot, cost, duration and target validation as the player reducer");
  assert.deepEqual(actualBuildingCapital.economyState.resources, expectedBuildingCapital.economyState.resources,
    "AI construction must pay from the same local stockpile as the player reducer");

  const trainingFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === queueAiCapital.id ? {
      ...territory,
      combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, barracks: 1 } },
      economyState: { ...territory.economyState, buildingQueue: [{ id: "ai-existing-build",
        buildingType: "farm", targetLevel: 1, remainingSeconds: 300 }] },
    } : territory),
  };
  const aiTrainingExpected = enqueueUnitTraining(trainingFixture, queueAi.id, "spearman", 5,
    `ai-training-${queueAi.id}-0-${queueAiCapital.id}`, queueAiCapital.id);
  const aiTrainingActual = tickAIFactions(trainingFixture, 0).state.factions.find((faction) => faction.id === queueAi.id);
  const aiTrainingExpectedFaction = aiTrainingExpected.factions.find((faction) => faction.id === queueAi.id);
  const expectedTrainingCapital = aiTrainingExpected.territories.find((territory) => territory.id === queueAiCapital.id);
  const actualTrainingCapital = tickAIFactions(trainingFixture, 0).state.territories.find((territory) => territory.id === queueAiCapital.id);
  assert.deepEqual(actualTrainingCapital.economyState.unitQueue, expectedTrainingCapital.economyState.unitQueue,
    "AI recruitment must use the same quantity, building, queue and affordability validation as the player reducer");
  assert.deepEqual(actualTrainingCapital.economyState.resources, expectedTrainingCapital.economyState.resources,
    "AI recruitment must pay the exact same local resource cost as the player reducer");

  const unaffordableTrainingFixture = {
    ...trainingFixture,
    territories: trainingFixture.territories.map((territory) => territory.id === queueAiCapital.id ? {
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, wood: 0, iron: 0, food: 0 } },
    } : territory),
  };
  const unaffordableTraining = tickAIFactions(unaffordableTrainingFixture, 0)
    .state.factions.find((faction) => faction.id === queueAi.id);
  const unaffordableCapital = unaffordableTrainingFixture.territories.find((territory) => territory.id === queueAiCapital.id);
  assert.equal(unaffordableCapital.economyState.unitQueue.length, 0,
    "AI must not bypass player recruitment affordability validation");
  assert.equal(unaffordableCapital.economyState.resources.wood, 0,
    "rejected AI recruitment must not create or debit local resources");



  // Captured settlements must participate in the same autonomous AI economy
  // and recruitment loop as the capital, using only their own local queues
  // and stockpiles.
  const neutralVillageTemplates = initial.territories
    .filter((territory) => territory.ownerFactionId === null && territory.kind === "village")
    .sort((a, b) => a.id.localeCompare(b.id));
  // The dispatch regression needs a second neutral settlement reachable from
  // the captured village. A first-by-ID village can sit on a disconnected
  // island, which correctly leaves the AI with no legal expansion target.
  const neutralVillageTemplate = neutralVillageTemplates.find((candidate) =>
    neutralVillageTemplates.some((target) => target.id !== candidate.id
      && findMarchPath(initial, candidate.position, target.position) !== null));
  assert.ok(neutralVillageTemplate,
    "captured-village fixture requires a neutral village with another reachable neutral target");
  const capturedVillageId = neutralVillageTemplate.id;
  // Ownership changes must update both the settlement record and the canonical world-tile control map.
  const capturedVillageOwnedState = setTerritoryOwner(initial, capturedVillageId, queueAi.id);
  const capturedVillageOwnedTemplate = capturedVillageOwnedState.territories
    .find((territory) => territory.id === capturedVillageId);
  assert.ok(capturedVillageOwnedTemplate, "captured village must remain present after ownership transfer");
  const capturedVillageBase = {
    ...capturedVillageOwnedTemplate,
    ownerFactionId: queueAi.id,
    combatState: {
      ...queueAiCapital.combatState,
      localBuildings: { ...queueAiCapital.combatState.localBuildings, barracks: 0 },
      localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 },
    },
    economyState: {
      ...queueAiCapital.economyState,
      resources: { ...queueAiCapital.economyState.storageCapacity },
      buildingQueue: [],
      unitQueue: [],
    },
  };
  const capturedVillageBuildFixture = {
    ...capturedVillageOwnedState,
    // Odd decision slots run the AI construction branch; even slots prioritize recruitment.
    elapsedSeconds: AI_FACTION_RULES.decisionIntervalSeconds,
    territories: [
      ...capturedVillageOwnedState.territories.map((territory) => {
        if (territory.id === queueAiCapital.id) return {
          ...territory,
          combatState: { ...territory.combatState,
            localBuildings: { ...territory.combatState.localBuildings, barracks: 1 } },
          economyState: {
            ...territory.economyState,
            buildingQueue: [{ id: "ai-capital-build-slot-occupied",
              buildingType: "farm", targetLevel: 1, remainingSeconds: 300 }],
          },
        };
        return territory.id === capturedVillageId ? capturedVillageBase : territory;
      }),
    ],
  };
  assert.equal(isGameState(capturedVillageBuildFixture), true,
    `captured-village build fixture must satisfy canonical game-state validation before AI decisions: ${JSON.stringify(getGameStateValidationReport(capturedVillageBuildFixture))}`);
  const capturedVillageDirectBuild = executeFactionCommand(capturedVillageBuildFixture, {
    type: "EnqueueBuilding",
    factionId: queueAi.id,
    buildingType: "barracks",
    queueId: `ai-building-${queueAi.id}-${Math.floor(capturedVillageBuildFixture.elapsedSeconds)}-${capturedVillageId}`,
    settlementId: capturedVillageId,
  });
  assert.equal(capturedVillageDirectBuild.ok, true,
    `captured-village construction must be accepted by the shared command path: ${capturedVillageDirectBuild.ok ? "" : capturedVillageDirectBuild.detail}`);
  const capturedVillageBuildTick = tickAIFactions(capturedVillageBuildFixture, 0);
  const capturedVillageAfterBuild = capturedVillageBuildTick.state.territories
    .find((territory) => territory.id === capturedVillageId);
  assert.equal(capturedVillageAfterBuild.economyState.buildingQueue[0]?.buildingType, "barracks",
    "AI must build barracks in an owned captured village when the capital queue is occupied");
  assert.ok(capturedVillageBuildTick.events.some((event) =>
    event.kind === "ai_building_queued" && event.factionId === queueAi.id
      && event.buildingType === "barracks"),
  "captured-village construction must emit the ordinary AI building event");
  assert.equal(capturedVillageAfterBuild.combatState.localBuildings.barracks, 0,
    "AI construction must remain queued until the local building timer completes");
  const directCapturedVillageBuild = capturedVillageDirectBuild.state.territories
    .find((territory) => territory.id === capturedVillageId);
  assert.deepEqual(capturedVillageAfterBuild.economyState.buildingQueue,
    directCapturedVillageBuild.economyState.buildingQueue,
    "AI captured-village construction must create the identical queue entry as the direct shared player command");
  assert.deepEqual(capturedVillageAfterBuild.economyState.resources,
    directCapturedVillageBuild.economyState.resources,
    "AI captured-village construction must debit exactly the same local resources as the direct shared player command");
  assert.deepEqual(
    capturedVillageAfterBuild.economyState.resources,
    { ...capturedVillageBase.economyState.resources,
      wood: capturedVillageBase.economyState.resources.wood - (queueAiCapital.economyState.resources.wood - aiBuildingExpected.territories
        .find((territory) => territory.id === queueAiCapital.id).economyState.resources.wood),
      stone: capturedVillageBase.economyState.resources.stone - (queueAiCapital.economyState.resources.stone - aiBuildingExpected.territories
        .find((territory) => territory.id === queueAiCapital.id).economyState.resources.stone) },
    "captured-village construction must debit its own stockpile rather than the capital's resources");

  const capturedVillageRecruitFixture = {
    ...capturedVillageOwnedState,
    elapsedSeconds: 300,
    factions: initial.factions.map((faction) => faction.id === queueAi.id
      ? { ...faction, nextAiDecisionAt: 300 } : faction),
    territories: [
      ...capturedVillageOwnedState.territories.map((territory) => territory.id === queueAiCapital.id ? {
        ...territory,
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, barracks: 1 } },
        economyState: { ...territory.economyState,
          buildingQueue: [{ id: "ai-capital-build-slot-busy",
            buildingType: "farm", targetLevel: 1, remainingSeconds: 300 }],
          unitQueue: [{ id: "ai-capital-training-slot-busy",
            unitType: "spearman", quantity: 1, remainingSeconds: 300 }],
        },
      } : territory.id === capturedVillageId ? {
        ...capturedVillageBase,
        combatState: { ...capturedVillageBase.combatState,
          localBuildings: { ...capturedVillageBase.combatState.localBuildings, barracks: 1 } },
        economyState: { ...capturedVillageBase.economyState,
          buildingQueue: [{ id: "ai-village-build-slot-busy",
            buildingType: "farm", targetLevel: 1, remainingSeconds: 300 }],
        },
      } : territory),
    ],
  };
  const capturedVillageTrainingCommand = executeFactionCommand(capturedVillageRecruitFixture, {
    type: "EnqueueUnitTraining",
    factionId: queueAi.id,
    unitType: "spearman",
    quantity: 5,
    queueId: `ai-training-${queueAi.id}-300-${capturedVillageId}`,
    settlementId: capturedVillageId,
  });
  assert.equal(capturedVillageTrainingCommand.ok, true,
    `captured-village recruitment must be accepted by the shared player/AI command path: ${capturedVillageTrainingCommand.ok ? "" : capturedVillageTrainingCommand.detail}`);
  const capturedVillageTrainingExpected = capturedVillageTrainingCommand.state;
  const capturedVillageTrainingTick = tickAIFactions(capturedVillageRecruitFixture, 0);
  const capturedVillageAfterTraining = capturedVillageTrainingTick.state.territories
    .find((territory) => territory.id === capturedVillageId);
  const expectedCapturedVillageTraining = capturedVillageTrainingExpected.territories
    .find((territory) => territory.id === capturedVillageId);
  assert.deepEqual(capturedVillageAfterTraining.economyState.unitQueue,
    expectedCapturedVillageTraining.economyState.unitQueue,
    "AI must recruit in an owned captured village when the capital recruitment queue is occupied");
  assert.deepEqual(capturedVillageAfterTraining.economyState.resources,
    expectedCapturedVillageTraining.economyState.resources,
    "captured-village recruitment must use the same validated local costs as the player reducer");
  assert.ok(capturedVillageTrainingTick.events.some((event) =>
    event.kind === "ai_training_queued" && event.factionId === queueAi.id
      && event.unitType === "spearman" && event.quantity === AI_FACTION_RULES.trainingBatchSize),
  "captured-village recruitment must emit the standard AI training event");
  assert.equal(capturedVillageTrainingTick.state.territories
    .find((territory) => territory.id === queueAiCapital.id).economyState.resources.wood,
    capturedVillageRecruitFixture.territories.find((territory) =>
      territory.id === queueAiCapital.id).economyState.resources.wood,
  "recruitment in the captured village must not debit the capital stockpile");
  assert.equal(isGameState(capturedVillageTrainingTick.state), true,
    "AI captured-village construction and recruitment must preserve valid game state");

  // Autonomous expansion must select the strongest local garrison, including captured villages,
  // and dispatch through the same validated march command used by the player.
  const capturedVillageMarchFixture = {
    ...capturedVillageOwnedState,
    territories: capturedVillageOwnedState.territories.map((territory) => {
      // Isolate local recruitment and dispatch from neutral-defense strength.
      // Defended targets are covered by the separate force-threshold regression.
      if (territory.ownerFactionId === null && territory.kind === "village") return {
        ...territory,
        combatState: { ...territory.combatState,
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } },
      };
      if (territory.id === queueAiCapital.id) return {
        ...territory,
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, barracks: 1 },
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 },
        },
        economyState: { ...territory.economyState,
          resources: { ...territory.economyState.resources,
            food: territory.economyState.storageCapacity.food } },
      };
      if (territory.id === capturedVillageId) return {
        ...territory,
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, barracks: 1 },
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 },
        },
        economyState: {
          ...territory.economyState,
          // A neutral village starts with no stockpile. Supply only the exact
          // local resources needed for this test's ten-spearman recruitment.
          resources: {
            ...territory.economyState.resources,
            wood: Math.max(territory.economyState.resources.wood,
              (UNIT_QUEUE_RULES.spearman.cost.wood ?? 0) * 10),
            iron: Math.max(territory.economyState.resources.iron,
              (UNIT_QUEUE_RULES.spearman.cost.iron ?? 0) * 10),
            food: Math.max(territory.economyState.resources.food,
              (UNIT_QUEUE_RULES.spearman.cost.food ?? 0) * 10),
          },
        },
      };
      return territory;
    }),
  };
  // Recruit the march force through the shared validated command, complete its local queue,
  // then verify autonomous AI expansion uses those newly trained troops.
  const capturedVillageMarchRecruitment = executeFactionCommand(capturedVillageMarchFixture, {
    type: "EnqueueUnitTraining",
    factionId: queueAi.id,
    unitType: "spearman",
    quantity: 10,
    queueId: `ai-march-training-${queueAi.id}-${capturedVillageId}`,
    settlementId: capturedVillageId,
  });
  assert.equal(capturedVillageMarchRecruitment.ok, true,
    `captured-village march troops must be recruited through the shared command path: ${capturedVillageMarchRecruitment.ok ? "" : capturedVillageMarchRecruitment.detail}`);
  const capturedVillageMarchTraining = capturedVillageMarchRecruitment.state.territories
    .find((territory) => territory.id === capturedVillageId).economyState.unitQueue[0];
  assert.ok(capturedVillageMarchTraining, "newly recruited AI march force must have a local training queue entry");
  const capturedVillageMarchRecruitmentCompletion = tickQueues(
    capturedVillageMarchRecruitment.state, capturedVillageMarchTraining.remainingSeconds);
  assert.equal(capturedVillageMarchRecruitmentCompletion.state.territories
    .find((territory) => territory.id === capturedVillageId).combatState.localGarrison.spearman, 10,
  "completed local recruitment must place all newly trained spearmen in the captured village garrison");
  assert.equal(isGameState(capturedVillageMarchRecruitmentCompletion.state), true,
    "completed captured-village recruitment must preserve canonical game-state validity");

  // Keep this baseline regression independent from the separately validated optional temperament mode.
  const capturedVillageMarchTick = tickAIFactions(capturedVillageMarchRecruitmentCompletion.state, 0, { enabled: false });
  assert.equal(isGameState(capturedVillageMarchFixture), true,
    "AI captured-village dispatch fixture must satisfy canonical game-state validation");
  const capturedVillageMarch = capturedVillageMarchTick.state.marches
    .find((march) => march.factionId === queueAi.id);
  assert.ok(capturedVillageMarch,
    "AI must autonomously dispatch an expansion march from its captured settlement garrison");
  const capturedVillageMarchTarget = capturedVillageMarchTick.state.territories.find((territory) =>
    territory.position.x === capturedVillageMarch.destination.x
      && territory.position.y === capturedVillageMarch.destination.y);
  assert.ok(capturedVillageMarchTarget, "AI march destination must resolve to a canonical settlement");
  const directAiMarchCommand = executeFactionCommand(capturedVillageMarchRecruitmentCompletion.state, {
    type: "DispatchMarch",
    factionId: queueAi.id,
    marchId: capturedVillageMarch.id,
    targetTerritoryId: capturedVillageMarchTarget.id,
    originTerritoryId: capturedVillageId,
    units: capturedVillageMarch.units,
    combatOrder: capturedVillageMarch.combatOrder,
  });
  assert.equal(directAiMarchCommand.ok, true,
    "AI autonomous dispatch must be accepted by the same validated command as a player dispatch");
  assert.deepEqual(capturedVillageMarch,
    directAiMarchCommand.state.marches.find((march) => march.id === capturedVillageMarch.id),
    "AI and direct shared-command dispatch must produce an identical march record");
  assert.equal(capturedVillageMarchTick.state.territories.find((territory) =>
    territory.id === capturedVillageId).combatState.localGarrison.spearman,
    directAiMarchCommand.state.territories.find((territory) =>
      territory.id === capturedVillageId).combatState.localGarrison.spearman,
    "AI and direct shared-command dispatch must debit the same local settlement garrison");
  assert.deepEqual(capturedVillageMarch.origin, capturedVillageOwnedTemplate.position,
    "AI must dispatch from the captured settlement with the strongest local garrison");
  const capturedVillageMarchOrigin = capturedVillageMarchTick.state.territories
    .find((territory) => territory.id === capturedVillageId);
  assert.equal(capturedVillageMarchOrigin.combatState.localGarrison.spearman, 5,
    "AI dispatch must debit half of the ten newly recruited spearmen from the captured village garrison");
  assert.equal(isGameState(capturedVillageMarchTick.state), true,
    "AI captured-village dispatch must preserve canonical tile ownership and valid game state");

  // Exercise the same end-to-end arrival/battle/return orchestration for an AI march.
  const aiMarchArrival = tickSimulation(capturedVillageMarchTick.state, {
    dtSeconds: capturedVillageMarch.remainingSeconds,
  });
  assert.ok(aiMarchArrival.resolvedBattles.some((battle) => battle.marchId === capturedVillageMarch.id),
    "AI expansion march arrival must enter the canonical battle resolver");
  const aiTarget = aiMarchArrival.state.territories.find((territory) =>
    territory.position.x === capturedVillageMarch.destination.x &&
    territory.position.y === capturedVillageMarch.destination.y);
  const aiSurvivors = 5 - aiMarchArrival.resolvedBattles.find((battle) =>
    battle.marchId === capturedVillageMarch.id).attackerLosses;
  if (aiTarget.ownerFactionId === capturedVillageMarch.factionId) {
    assert.equal(aiMarchArrival.state.marches.some((march) => march.id === capturedVillageMarch.id), false,
      "successful AI conquest must consume the march");
    assert.equal(aiTarget.combatState.localGarrison.spearman ?? 0, aiSurvivors,
      "AI conquest survivors must station at the destination");
    assert.equal(aiMarchArrival.state.territories.find((territory) => territory.id === capturedVillageId)
      .combatState.localGarrison.spearman, 5);
  } else if (aiSurvivors > 0) {
    const returning = aiMarchArrival.state.marches.find((march) => march.id === capturedVillageMarch.id);
    assert.equal(returning?.status, "returning");
    const returned = tickMarches(aiMarchArrival.state, returning.remainingSeconds);
    assert.equal(returned.state.territories.find((territory) => territory.id === capturedVillageId)
      .combatState.localGarrison.spearman, 5 + aiSurvivors);
    assert.equal(isGameState(returned.state), true);
  }
  assert.equal(isGameState(aiMarchArrival.state), true,
    "AI battle and conquest flow must preserve canonical save-valid state");

  const factions = initial.factions.map((f) => f.id === player.id ? { ...f, isKing: true } : f);
  const hostile = initial.factions.find((f) => f.id !== player.id);
  assert.ok(hostile, "fixture needs a hostile faction");
  const playerCapital = initial.territories.find((t) => t.ownerFactionId === player.id && t.kind === "capital");
  const hostileCapital = initial.territories.find((t) => t.ownerFactionId === hostile.id && t.kind === "capital");
  assert.ok(playerCapital && hostileCapital, "fixture needs both capitals");
  const territories = initial.territories.map((t) => {
    const withUnits = t.kind === "capital" ? {
      ...t,
      combatState: { ...t.combatState, localGarrison: {
        spearman: t.ownerFactionId === player.id ? 100 : 20,
        archer: 0, cavalry: 0, ram: 0, catapult: 0,
      } },
    } : t;
    return withUnits.id === hostileCapital.id
      ? { ...withUnits, position: { x: playerCapital.position.x + 1, y: playerCapital.position.y } }
      : withUnits;
  });
  let vassalState = { ...initial, factions, territories };
  assert.ok(calculateVassalAcceptanceScore(vassalState, player.id, hostile.id) >= 100,
    "strong adjacent vassal candidate must meet the provisional acceptance threshold");
  vassalState = establishVassalage(vassalState, player.id, hostile.id);
  vassalState = {
    ...vassalState,
    territories: vassalState.territories.map((territory) => territory.ownerFactionId === hostile.id
      && territory.kind === "capital" ? {
        ...territory,
        combatState: { ...territory.combatState, localBuildings: { ...territory.combatState.localBuildings, lumber_mill: 10 } },
      } : territory),
    vassalRelations: vassalState.vassalRelations.map((relation) => ({
      ...relation, nextTributeAt: 0,
    })),
  };
  const tribute = tickAIFactions(vassalState, 0);
  assert.ok(tribute.events.some((event) => event.kind === "tribute_paid"),
    "vassal must pay tribute when its interval is due");
  const overlordCapitalBeforeTribute = vassalState.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  const overlordCapitalAfterTribute = tribute.state.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(overlordCapitalAfterTribute.economyState.resources.wood
    > overlordCapitalBeforeTribute.economyState.resources.wood,
    "tribute must transfer resources into the overlord's local capital stockpile");

  const target = initial.territories.find((t) => t.ownerFactionId !== null
    && t.ownerFactionId !== player.id && t.ownerFactionId !== hostile.id);
  assert.ok(target, "fixture needs a third-party hostile territory");
  const defendedTargetState = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === target.id ? {
      ...territory,
      combatState: { ...territory.combatState, localGarrison: { spearman: 100 } },
    } : territory),
  };
  assert.equal(chooseAICombatOrder(defendedTargetState, player.id, target.id, { spearman: 40 }), "raid",
    "AI should raid when its committed force is materially weaker than local defenders");
  assert.equal(chooseAICombatOrder(defendedTargetState, player.id, target.id, { spearman: 80 }), "skirmish",
    "AI should skirmish when its committed force is near local defender strength");
  assert.equal(chooseAICombatOrder(defendedTargetState, player.id, target.id, { spearman: 150 }), "assault",
    "AI should assault when its committed force clearly exceeds local defenders");
  const neutralTarget = initial.territories.find((territory) => territory.ownerFactionId === null
    && territory.kind === "village");
  assert.ok(neutralTarget, "fixture needs a neutral village for AI order selection");
  assert.equal(chooseAICombatOrder(initial, player.id, neutralTarget.id, { spearman: 1 }), "assault",
    "AI should use assault to capture neutral villages");
  const ordered = requestJointAttack(vassalState, player.id, target.id);
  const joint = tickAIFactions(ordered, 0);
  assert.ok(joint.events.some((event) => event.kind === "joint_attack_dispatched"),
    "vassal must dispatch troops after a joint-attack order");
  assert.ok(joint.state.marches.some((march) => march.factionId === hostile.id
    && march.destination.x === target.position.x && march.destination.y === target.position.y),
    "joint-attack march must target the requested territory");


  assert.ok(isGameState(joint.state), "AI/vassal state must remain serializable and valid");

  // Phase 6.3: policy rates, hourly discontent boundaries, policy commands and old-save defaults.
  assert.equal(getVassalState(39), "loyal", "discontent 39 must remain loyal");
  assert.equal(getVassalState(40), "restless", "discontent 40 must become restless");
  assert.equal(getVassalState(70), "disloyal", "discontent 70 must become disloyal");
  assert.equal(getVassalState(90), "rebellion", "discontent 90 must become rebellion");
  const policyFixture = {
    ...vassalState,
    factions: vassalState.factions.map((f) => f.id === player.id ? { ...f, isKing: true } : f),
    territories: vassalState.territories.map((territory) => {
      if (territory.ownerFactionId === hostile.id && territory.kind === "capital") return {
        ...territory,
        economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, wood: 100 } },
        combatState: { ...territory.combatState,
          localGarrison: { spearman: 20, archer: 0, cavalry: 0, ram: 0, catapult: 0 },
          localBuildings: { ...territory.combatState.localBuildings, lumber_mill: 10 } },
      };
      if (territory.ownerFactionId === player.id && territory.kind === "capital") return {
        ...territory,
        combatState: { ...territory.combatState,
          localGarrison: { spearman: 100, archer: 0, cavalry: 0, ram: 0, catapult: 0 } },
      };
      return territory;
    }),
    vassalRelations: vassalState.vassalRelations.map((relation) => ({
      ...relation, tributePolicy: "standard", tributeRate: 0.2, discontent: 39, nextTributeAt: 0,
    })),
  };
  const policyTick = tickAIFactions(policyFixture, 0);
  const policyRelation = policyTick.state.vassalRelations.find((r) => r.vassalFactionId === hostile.id);
  assert.equal(policyRelation.discontent, 39, "standard policy must preserve discontent when the overlord is strong");
  assert.equal(policyRelation.tributePolicy, "standard", "hourly tick must persist the active policy");
  const overlordStockpileBeforePolicy = policyFixture.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  const overlordStockpileAfterPolicy = policyTick.state.territories.find((territory) =>
    territory.ownerFactionId === player.id && territory.kind === "capital");
  assert.ok(overlordStockpileAfterPolicy.economyState.resources.wood
    > overlordStockpileBeforePolicy.economyState.resources.wood,
    "standard policy must transfer a share of hourly production into the local stockpile");
  const harshPolicy = setVassalTributePolicy(policyFixture, player.id, hostile.id, "harsh");
  assert.equal(harshPolicy.vassalRelations[0].tributeRate, 0.35, "harsh policy must set a 35% rate");
  assert.equal(harshPolicy.vassalRelations[0].discontent, 39, "changing policy must not erase existing discontent");
  const weakOverlordFixture = {
    ...policyFixture,
    territories: policyFixture.territories.map((territory) =>
      territory.ownerFactionId === player.id && territory.kind === "capital"
        ? { ...territory, combatState: { ...territory.combatState,
          localGarrison: { ...territory.combatState.localGarrison, spearman: 10 } } }
        : territory),
    vassalRelations: policyFixture.vassalRelations.map((r) => ({
      ...r, tributePolicy: "harsh", tributeRate: 0.35, nextTributeAt: 0,
    })),
  };
  const harshTick = tickAIFactions(weakOverlordFixture, 0);
  assert.equal(harshTick.state.vassalRelations[0].discontent, 46,
    "harsh policy adds 3 discontent and a weaker overlord adds 4 per game hour");
  assert.equal(isGameState(harshTick.state), true, "policy and discontent fields must pass save validation");
  const policyStore = createGameStore(policyFixture);
  assert.equal(policyStore.dispatch({ type: "SetVassalTributePolicy",
    overlordFactionId: player.id, vassalFactionId: hostile.id, policy: "generous" }).ok, true,
    "store must expose vassal tribute policy changes");
  assert.equal(policyStore.getSnapshot().vassalRelations[0].tributePolicy, "generous",
    "store policy command must persist the selected policy");
  const legacyRelationState = {
    ...vassalState,
    vassalRelations: vassalState.vassalRelations.map(({ tributePolicy, discontent, ...r }) => r),
  };
  assert.equal(isGameState(legacyRelationState), true,
    "older vassal saves without policy/discontent must remain valid");

  // Phase 6.4: deterministic refusal, independence and rebellion.
  const roll = getVassalDecisionRoll("seed-alpha", hostile.id, 12, "independence");
  assert.equal(roll, getVassalDecisionRoll("seed-alpha", hostile.id, 12, "independence"));
  assert.notEqual(roll, getVassalDecisionRoll("seed-beta", hostile.id, 12, "independence"));
  assert.ok(roll >= 0 && roll < 1);
  const independenceSeed = Array.from({length:1000},(_,i)=>"independence-"+i)
    .find(seed=>getVassalDecisionRoll(seed,hostile.id,1,"independence")<0.15);
  const independenceFixture = {...policyFixture,worldSeed:independenceSeed,
    factions:policyFixture.factions.map(f=>f.id===hostile.id?{...f,aiControlled:false}:f),
    vassalRelations:policyFixture.vassalRelations.map(r=>({...r,tributePolicy:"harsh",discontent:67,nextTributeAt:3600}))};
  const independent = tickAIFactions(independenceFixture,3600);
  assert.equal(independent.state.vassalRelations.length,0);
  assert.ok(independent.events.some(e=>e.kind==="vassal_independence"));
  assert.equal(independent.state.territories.find(t=>t.ownerFactionId===hostile.id && t.kind==="capital")
    .combatState.localGarrison.spearman,20, "independence must not alter the vassal's local garrison");

  const rebellionFixture = {...policyFixture,vassalRelations:policyFixture.vassalRelations.map(r=>({
    ...r,tributePolicy:"harsh",discontent:87,nextTributeAt:3600}))};
  const rebelled = tickAIFactions(rebellionFixture,3600);
  assert.equal(rebelled.state.vassalRelations.length,0);
  assert.ok(rebelled.events.some(e=>e.kind==="vassal_rebellion"));
  assert.ok(rebelled.state.marches.some(m=>m.id.startsWith("vassal-rebellion-")));
  assert.ok(rebelled.state.territories.find(t=>t.ownerFactionId===hostile.id && t.kind==="capital")
    .combatState.localGarrison.spearman<20, "rebellion dispatch must debit the vassal's local garrison");

  const refusalSeed = Array.from({length:1000},(_,i)=>"refusal-"+i)
    .find(seed=>getVassalDecisionRoll(seed,hostile.id,0,"strike_refusal")<0.30);
  const refusalFixture = {...policyFixture,worldSeed:refusalSeed,
    factions:policyFixture.factions.map(f=>f.id===hostile.id?{...f,aiControlled:false}:f),
    vassalRelations:policyFixture.vassalRelations.map(r=>({...r,tributePolicy:"standard",discontent:40,
      pendingAttackTargetTerritoryId:target.id,nextTributeAt:7200}))};
  const refused = tickAIFactions(refusalFixture,1);
  assert.ok(refused.events.some(e=>e.kind==="vassal_strike_refused"));
  assert.equal(refused.state.marches.some(m=>m.factionId===hostile.id),false);

  // Grand-lord promotion: exact CORE SPEC thresholds, rank transition and legacy-save compatibility.
  const promotionFaction = {
    ...player,
    prestige: 300,
    legacyProgress: {
      houseLegacyLevels: { house_01: 1, house_02: 2 },
      imperialLegacyIds: [],
    },
  };
  const promotionTerritories = initial.territories.slice(0, 3).map((territory, index) => ({
    ...territory,
    ownerFactionId: player.id,
    kind: index === 0 ? "capital" : index === 1 ? "city" : "village",
  }));
  const promotionState = {
    ...initial,
    factions: initial.factions.map((f) => f.id === player.id ? promotionFaction : f),
    territories: promotionTerritories,
  };
  assert.equal(checkGrandLordPromotionEligibility(promotionState, player.id).eligible, true,
    "exact grand-lord thresholds must permit promotion");
  const promoted = performGrandLordPromotion(promotionState, player.id);
  assert.equal(promoted.factions.find((f) => f.id === player.id).rank, "grand_lord",
    "eligible faction must receive grand-lord rank");
  assert.equal(promoted.territories.find((territory) => territory.ownerFactionId === player.id
    && territory.kind === "capital").economyState.resources.gold,
    promotionState.territories.find((territory) => territory.ownerFactionId === player.id
      && territory.kind === "capital").economyState.resources.gold,
    "grand-lord promotion must not invent a settlement resource cost");
  assert.equal(isGameState(promoted), true, "grand-lord rank must pass save-state validation");

  const belowPromotion = {
    ...promotionState,
    factions: promotionState.factions.map((f) => f.id === player.id
      ? { ...f, prestige: 299 }
      : f),
  };
  assert.equal(checkGrandLordPromotionEligibility(belowPromotion, player.id).eligible, false,
    "one point below grand-lord prestige threshold must block promotion");
  assert.throws(() => performGrandLordPromotion(belowPromotion, player.id), /requirements not met/,
    "ineligible faction must not be promoted");
  assert.throws(() => performGrandLordPromotion({
    ...promotionState,
    factions: promotionState.factions.map((f) => f.id === player.id ? { ...f, isKing: true, rank: "king" } : f),
  }, player.id), /crowned king/,
  "a crowned king must not be demoted through grand-lord promotion");

  const store = createGameStore(promotionState);
  const commandResult = store.dispatch({ type: "PromoteToGrandLord", factionId: player.id });
  assert.equal(commandResult.ok, true, "store must expose the grand-lord promotion command");
  assert.equal(store.getSnapshot().factions.find((f) => f.id === player.id).rank, "grand_lord",
    "store command must persist the rank transition");

  // Old saves omit rank; validation must continue to treat the field as optional.
  const legacyRankState = {
    ...initial,
    factions: initial.factions.map(({ rank, ...f }) => f),
  };
  assert.equal(isGameState(legacyRankState), true, "legacy saves without rank must remain valid");

  const world = generateWorld(initial.worldSeed);
  const regionA = getWorldRegionId(1, 1, world.width, world.height);
  const regionB = getWorldRegionId(world.width - 2, world.height - 2, world.width, world.height);
  const coronationTerritories = initial.territories.slice(0, 8).map((territory, index) => ({
    ...territory,
    ownerFactionId: player.id,
    position: index < 4
      ? { x: 1 + index, y: 1 }
      : { x: world.width - 2 - (index - 4), y: world.height - 2 },
    kind: index === 0 ? "capital" : "village",
  }));
  assert.notEqual(regionA, regionB, "coronation fixture must span two regions");
  const coronationFaction = {
    ...player,
    prestige: 1200,
    legacyProgress: {
      houseLegacyLevels: Object.fromEntries(Array.from({ length: 5 }, (_, i) => ["house_" + String(i + 1).padStart(2, "0"), 1])),
      imperialLegacyIds: ["imperial_legacy_01", "imperial_legacy_02"],
    },
  };
  const coronationState = {
    ...initial,
    factions: initial.factions.map((f) => f.id === player.id ? coronationFaction : f),
    territories: coronationTerritories,
  };
  const eligibility = checkCoronationEligibility(coronationState, player.id);
  assert.equal(eligibility.eligible, true, "CORE SPEC thresholds must permit coronation at exact limits");
  const crowned = performCoronation(coronationState, player.id);
  assert.equal(crowned.factions.find((f) => f.id === player.id).isKing, true,
    "eligible faction must be crowned");
  assert.equal(crowned.territories.find((territory) => territory.ownerFactionId === player.id
    && territory.kind === "capital").economyState.resources.gold,
    coronationState.territories.find((territory) => territory.ownerFactionId === player.id
      && territory.kind === "capital").economyState.resources.gold,
    "CORE SPEC coronation does not define an undocumented settlement resource cost");
  const belowPrestige = {
    ...coronationState,
    factions: coronationState.factions.map((f) => f.id === player.id ? { ...f, prestige: 1199 } : f),
  };
  assert.equal(checkCoronationEligibility(belowPrestige, player.id).eligible, false,
    "one point below the prestige threshold must block coronation");
  // Rank-based governance: lords cannot rule vassals; grand lords may hold three;
  // kings retain the existing eight-vassal limit. Grand lords may issue joint attacks.
  const grandLord = {
    ...promotionFaction,
    rank: "grand_lord",
    isKing: false,
  };
  const grandLordVassal = { ...hostile };
  const thirdFaction = initial.factions.find((f) => f.id !== player.id && f.id !== hostile.id);
  assert.ok(thirdFaction, "fixture needs another faction for grand-lord vassalage");
  const grandLordState = {
    ...initial,
    factions: initial.factions.map((f) => f.id === player.id ? grandLord
      : f.id === hostile.id ? grandLordVassal : f),
    territories: [
      ...initial.territories.filter((t) => t.id !== hostileCapital.id && t.id !== playerCapital.id),
      { ...playerCapital, combatState: { ...playerCapital.combatState,
        localGarrison: { spearman: 100, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } },
      { ...hostileCapital, position: { x: playerCapital.position.x + 1, y: playerCapital.position.y },
        combatState: { ...hostileCapital.combatState,
          localGarrison: { spearman: 20, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } },
    ],
  };
  assert.ok(calculateVassalAcceptanceScore(grandLordState, player.id, hostile.id) >= 100,
    "grand-lord rank bonus must contribute to acceptance score");
  let grandLordWithVassal = establishVassalage(grandLordState, player.id, hostile.id);
  assert.equal(grandLordWithVassal.vassalRelations.at(-1).overlordFactionId, player.id,
    "grand lord must be allowed to establish a direct vassal");
  assert.throws(() => establishVassalage(initial, player.id, hostile.id),
    /grand lord or king/, "ordinary lord must not establish vassalage");
  const grandLordAttackTarget = initial.territories.find((t) =>
    t.ownerFactionId !== null && t.ownerFactionId !== player.id && t.ownerFactionId !== hostile.id);
  assert.ok(grandLordAttackTarget, "fixture needs a hostile joint-attack target");
  const grandLordOrder = requestJointAttack(grandLordWithVassal, player.id, grandLordAttackTarget.id);
  assert.ok(grandLordOrder.vassalRelations.some((r) =>
    r.overlordFactionId === player.id && r.pendingAttackTargetTerritoryId === grandLordAttackTarget.id),
    "grand lord must be allowed to issue a joint-attack order");
  assert.throws(() => requestJointAttack(initial, hostile.id, grandLordAttackTarget.id),
    /grand lord or king/, "ordinary lord must not issue joint-attack orders");

  const threeVassalRelations = Array.from({ length: 3 }, (_, index) => ({
    overlordFactionId: player.id, vassalFactionId: "sub-vassal-" + index,
    tributeRate: 0.1, tributeIntervalSeconds: 3600, nextTributeAt: 3600,
  }));
  const atGrandLordCap = { ...grandLordState, vassalRelations: threeVassalRelations };
  assert.throws(() => establishVassalage(atGrandLordCap, player.id, hostile.id),
    /at most 3 direct vassals/, "grand lord must be limited to three direct vassals");
  assert.equal(isGameState(grandLordWithVassal), true,
    "grand-lord direct vassal relation must remain serializable");

  // Phase 7.4: deterministic cardinal routes and caller-supplied terrain-entry costs.
  const landTerrain = (tile) => tile && tile.terrain !== "ocean" && tile.terrain !== "shallow_water";
  let routeFixture = null;
  for (let y = 0; y < initial.worldHeight - 1 && !routeFixture; y += 1) {
    for (let x = 0; x < initial.worldWidth - 2; x += 1) {
      if ([[x,y],[x+1,y],[x+2,y],[x,y+1],[x+1,y+1],[x+2,y+1]]
        .every(([tx,ty]) => landTerrain(initial.worldTiles.find((tile) => tile.x === tx && tile.y === ty)))) {
        routeFixture = { origin: { x, y }, destination: { x: x + 2, y }, expensive: { x: x + 1, y } };
        break;
      }
    }
  }
  assert.ok(routeFixture, "continental map must contain a small traversable land route fixture");
  const plainRoute = findMarchPath(initial, routeFixture.origin, routeFixture.destination);
  assert.ok(plainRoute && plainRoute.length > 1, "land route must be found");
  assert.equal(plainRoute[0], routeFixture.origin.x + "," + routeFixture.origin.y);
  assert.equal(plainRoute.at(-1), routeFixture.destination.x + "," + routeFixture.destination.y);
  assert.deepEqual(plainRoute, findMarchPath(initial, routeFixture.origin, routeFixture.destination), "march routes must be deterministic");
  const weightedState = { ...initial, worldTiles: initial.worldTiles.map((tile) =>
    tile.x === routeFixture.expensive.x && tile.y === routeFixture.expensive.y ? { ...tile, terrain: "desert" } : tile) };
  const weightedRoute = findMarchPath(weightedState, routeFixture.origin, routeFixture.destination, { desert: 100 });
  assert.ok(!weightedRoute.includes(routeFixture.expensive.x + "," + routeFixture.expensive.y),
    "high-cost terrain must be avoided when a cheaper route exists");
  const pathPlayer = initial.factions.find((faction) => faction.id === "player");
  const pathTarget = initial.territories.find((territory) => territory.kind === "village");
  const pathState = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === playerCapital.id
      ? { ...territory, combatState: { ...territory.combatState, localGarrison: { spearman: 100 } } }
      : territory),
  };
  const pathDispatched = dispatchMarch(pathState, { id: "pathfinding-test", factionId: pathPlayer.id, destination: pathTarget.position, units: { spearman: 1 } });
  const canonicalDispatch = dispatchMarchToTerritory(pathState, {
    id: "pathfinding-test",
    factionId: pathPlayer.id,
    targetTerritoryId: pathTarget.id,
    units: { spearman: 1 },
  });
  assert.deepEqual(canonicalDispatch, pathDispatched,
    "territory-targeted player/AI dispatch must produce the same validated state as the canonical march reducer");
  const playerDispatchStore = createGameStore(pathState);
  assert.equal(playerDispatchStore.dispatch({
    type: "DispatchMarch",
    factionId: pathPlayer.id,
    targetTerritoryId: pathTarget.id,
    units: { spearman: 1 },
    marchId: "pathfinding-test",
  }).ok, true, "player dispatch command must use the shared territory-targeted dispatcher");
  assert.deepEqual(playerDispatchStore.getSnapshot(), canonicalDispatch,
    "player store and AI command helper must produce byte-equivalent march state");
  assert.ok(pathDispatched.marches[0].pathTileKeys.length > 0, "new marches must persist their tile route");
  assert.equal(pathDispatched.marches[0].remainingSeconds,
    (pathDispatched.marches[0].pathTileKeys.length - 1) / 6 * 3600,
    "march duration must use cardinal tile-path distance and the slowest deployed unit speed");
  // Settlement-local garrisons are the source for dispatch, return and food upkeep.
  const ownedOutpost = initial.territories.find((territory) => territory.kind === "village");
  const secondTarget = initial.territories.find((territory) =>
    territory.kind === "village" && territory.id !== ownedOutpost.id);
  assert.ok(ownedOutpost && secondTarget, "settlement-local march test needs two villages");
  const localGarrisonOwnedState = setTerritoryOwner(initial, ownedOutpost.id, pathPlayer.id);
  const localGarrisonState = {
    ...localGarrisonOwnedState,
    territories: localGarrisonOwnedState.territories.map((territory) => territory.id === ownedOutpost.id
      ? { ...territory,
        combatState: { ...territory.combatState, localGarrison: { spearman: 7 } } }
      : territory),
  };
  assert.equal(isGameState(localGarrisonState), true,
    "settlement-local garrison fixture must preserve canonical tile ownership");
  assert.equal(calculateEconomyRates(localGarrisonState)[pathPlayer.id].food, -12,
    "upkeep must include capital and non-capital local garrisons exactly once");
  const outpostDispatch = dispatchMarchToTerritory(localGarrisonState, {
    id: "outpost-origin-march",
    factionId: pathPlayer.id,
    targetTerritoryId: secondTarget.id,
    originTerritoryId: ownedOutpost.id,
    units: { spearman: 2 },
  });
  assert.equal(outpostDispatch.territories.find((territory) => territory.id === ownedOutpost.id)
    .combatState.localGarrison.spearman, 5,
  "dispatch must debit the selected settlement's local garrison");
  assert.equal(calculateEconomyRates(outpostDispatch)[pathPlayer.id].food, -12,
    "marching troops must remain included in upkeep without double-counting the capital mirror");
  const outboundTick = tickMarches(outpostDispatch, outpostDispatch.marches[0].remainingSeconds);
  const returnTick = tickMarches(outboundTick.state, outboundTick.state.marches[0].remainingSeconds);
  assert.equal(returnTick.state.territories.find((territory) => territory.id === ownedOutpost.id)
    .combatState.localGarrison.spearman, 7,
  "surviving troops must return to the same origin settlement");

  const disconnectedPathState = { ...initial, worldTiles: initial.worldTiles.filter((tile) =>
    tile.x === 0 && tile.y === 0 || tile.x === 2 && tile.y === 0) };
  assert.equal(findMarchPath(disconnectedPathState, { x: 0, y: 0 }, { x: 2, y: 0 }), null,
    "pathfinding must reject destinations disconnected from the tile graph");

  // Phase 7.2: captured settlements update exactly their tile; connectivity is deterministic.
  const neutralVillage = initial.territories.find((territory) => territory.kind === "village" && territory.ownerFactionId === null);
  assert.ok(neutralVillage, "tile capture fixture needs a neutral village");
  const capturedTileState = setTerritoryOwner(initial, neutralVillage.id, player.id);
  assert.equal(capturedTileState.worldTiles.find((tile) => tile.x === neutralVillage.position.x && tile.y === neutralVillage.position.y).ownerFactionId,
    player.id, "settlement capture must update the matching tile owner");
  assert.equal(capturedTileState.worldTiles.filter((tile) => tile.ownerFactionId === player.id).length,
    initial.worldTiles.filter((tile) => tile.ownerFactionId === player.id).length + 1,
    "capture must not implicitly expand ownership to neighboring tiles");
  const componentFixture = {
    ...capturedTileState,
    worldTiles: capturedTileState.worldTiles.map((tile) =>
      tile.x === 0 && tile.y === 0 || tile.x === 1 && tile.y === 0 || tile.x === 4 && tile.y === 4
        ? { ...tile, ownerFactionId: player.id } : tile),
  };
  const components = getTileControlComponents(componentFixture, player.id);
  assert.deepEqual(components, getTileControlComponents(componentFixture, player.id),
    "tile connectivity components must be deterministic");
  assert.ok(components.some((component) => component.length === 2),
    "cardinally adjacent owned tiles must form one component");
  assert.ok(components.some((component) => component.length === 1),
    "isolated owned tiles must remain a separate component without an invented penalty");
  assert.equal(isGameState(capturedTileState), true, "tile ownership transition must remain save-valid");

  console.log("PASS: AI, tribute, rank-based vassalage, grand-lord joint attack, promotion, coronation, tile capture and continuity");
} finally {
  await server.close();
}
