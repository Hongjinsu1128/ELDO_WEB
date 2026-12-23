import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { tickAIFactions } = await load("/src/core/aiFactions.ts");
  const { tickQueues } = await load("/src/core/queues.ts");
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
          localGarrison: { ...territory.combatState.localGarrison, house_special_01: 10 } },
      }
      : territory),
  };
  const specialAiTick = tickAIFactions(specialState, 0);
  assert.ok(specialAiTick.events.some((event) => event.kind === "ai_training_queued"
    && event.factionId === specialFaction.id && event.unitType === "house_special_02"),
  "AI must prioritize an unlocked special unit whose combat role is missing from its garrison");
  const specialMarch = specialAiTick.state.marches.find((march) => march.factionId === specialFaction.id);
  assert.ok(specialMarch && specialMarch.units.house_special_01 === 5,
    "AI expansion must dispatch unlocked special units from the local garrison");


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
    territory.ownerFactionId === villageRecruitFixture.territories.find((item) =>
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

  const runScenario = () => {
    let state = createInitialState({ seed: "phase14-ai-long-run" });
    let aiEventCount = 0;
    const startedAt = performance.now();

    for (let tick = 0; tick < 60; tick += 1) {
      const result = tickSimulation(state, { dtSeconds: 300, speed: 1 });
      state = result.state;
      aiEventCount += result.aiEvents.length;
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
    assert.ok(aiCapturedVillage,
      "autonomous AI must complete at least one neutral village expansion during the five-hour baseline run; diagnostics="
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
  console.log("Ticks per run: 60; AI events: " + first.aiEventCount + "; AI-owned villages: " + first.aiOwnedVillages + "; measured runtime: " + first.elapsedMs.toFixed(1) + "ms.");
  console.log("Checks: per-tick state validity, finite economy, unique marches, chronicle sequence, deterministic replay, AI portable save/resume continuity.");
} finally {
  await server.close();
}
