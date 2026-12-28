import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const { ALL_FAMILY_SPECIAL_UNITS, FAMILY_SPECIAL_UNITS, IMPERIAL_SPECIAL_UNITS,
    validateFamilySpecialUnits, getFamilyRegionModifiers, getRelicExcavationDurationSeconds } =
    await server.ssrLoadModule("/src/core/balance/familyUnits.ts");
  assert.equal(getRelicExcavationDurationSeconds({}), 3600,
    "ordinary victorious marches must excavate a relic in one game hour");
  assert.equal(getRelicExcavationDurationSeconds({ house_special_14: 1 }), 2880,
    "a victorious Barent S8 unit must reduce excavation time by exactly 20%");
  assert.equal(getRelicExcavationDurationSeconds({ house_special_14: 0 }), 3600,
    "a zero-count Barent unit must not accelerate excavation");
  assert.equal(getRelicExcavationDurationSeconds({ spearman: 10 }), 3600,
    "ordinary units must not receive the Barent excavation bonus");

  // Exercise the real simulation timer, claim path, and portable save round-trip.
  const seed = "s8-relic-excavation-regression";
  const { createInitialState } = await server.ssrLoadModule("/src/core/newGame.ts");
  const { tickSimulation } = await server.ssrLoadModule("/src/core/simulation.ts");
  const { serializeGameState, deserializeGameState, isGameState } =
    await server.ssrLoadModule("/src/core/storage.ts");
  const { generateContinentalWorld } = await server.ssrLoadModule("/src/core/worldGen.ts");
  const { tickAIFactions } = await server.ssrLoadModule("/src/core/aiFactions.ts");
  const { claimTerritoryLegacy } = await server.ssrLoadModule("/src/core/legacy.ts");
  const initialState = createInitialState({ seed });
  const unassignedVillage = initialState.territories.find((territory) => territory.kind === "village" && territory.ownerFactionId === null);
  assert.ok(unassignedVillage);
  const noLegacyState = { ...initialState, territories: initialState.territories.map((territory) =>
    territory.id === unassignedVillage.id ? { ...territory, houseLegacyId: "house_none" } : territory) };
  const noLegacyClaim = claimTerritoryLegacy(noLegacyState, "player", unassignedVillage.id);
  assert.equal(noLegacyClaim.claim, null, "an unassigned village must not award a family unit");
  assert.equal(noLegacyClaim.state.territories.find((territory) => territory.id === unassignedVillage.id).ownerFactionId, "player");
  const generatedLegacies = generateContinentalWorld(seed, { terrainRevision: "v3" });
  const houseIds = generatedLegacies.villages.map((village) => village.houseLegacyId).filter((id) => id !== "house_none");
  assert.equal(new Set(houseIds).size, houseIds.length, "house units must not appear in multiple villages");
  const imperialUnits = generatedLegacies.ruins.map((ruin) => ruin.imperialLegacy.specialUnitId).filter(Boolean);
  assert.equal(new Set(imperialUnits).size, imperialUnits.length, "imperial units must not appear in multiple ruins");
  const aiFaction = initialState.factions.find((faction) => faction.aiControlled);
  assert.ok(aiFaction, "the deterministic world must contain an AI faction");
  const aiCapital = initialState.territories.find((territory) =>
    territory.ownerFactionId === aiFaction.id && territory.kind === "capital");
  assert.ok(aiCapital, "the AI faction must have a capital settlement");
  const aiWithImperialLegacy = {
    ...initialState,
    factions: initialState.factions.map((faction) => faction.id !== aiFaction.id ? faction : {
      ...faction,
      nextAiDecisionAt: 0,
      legacyProgress: { ...faction.legacyProgress, imperialLegacyIds: ["imperial_legacy_02"] },
    }),
    territories: initialState.territories.map((territory) => territory.id !== aiCapital.id ? territory : {
      ...territory,
      economyState: { ...territory.economyState,
        resources: { wood: 1000, stone: 1000, iron: 1000, food: 1000, gold: 1000 },
        storageCapacity: { wood: 1000, stone: 1000, iron: 1000, food: 1000, gold: 1000 },
        buildingQueue: [{ id: "ai-building-hold", buildingType: "wall", targetLevel: 1, remainingSeconds: 3600 }],
        unitQueue: [],
      },
      combatState: { ...territory.combatState,
        localBuildings: { ...territory.combatState.localBuildings, legacy_hall: 1 },
        localGarrison: {},
      },
    }),
  };
  const aiTraining = tickAIFactions(aiWithImperialLegacy, 0);
  assert.ok(aiTraining.events.some((event) => event.kind === "ai_training_queued"
    && event.unitType === "imperial_aurelium_archer"),
  "AI must train the canonical imperial unit after acquiring imperial legacy 02");
  assert.ok(aiTraining.state.territories.find((territory) => territory.id === aiCapital.id)
    .economyState.unitQueue.some((entry) => entry.unitType === "imperial_aurelium_archer"),
  "AI imperial recruitment must use the same validated settlement training queue as player recruitment");

  // With both imperial legacies unlocked, the AI must diversify by role instead
  // of repeatedly filling the first lexically sorted special-unit slot.
  const aiWithBothImperialLegacies = {
    ...aiWithImperialLegacy,
    factions: aiWithImperialLegacy.factions.map((faction) => faction.id !== aiFaction.id ? faction : {
      ...faction,
      nextAiDecisionAt: 0,
      legacyProgress: { ...faction.legacyProgress,
        imperialLegacyIds: ["imperial_legacy_01", "imperial_legacy_02"] },
    }),
  };
  const firstImperialRecruitment = tickAIFactions(aiWithBothImperialLegacies, 0);
  const firstImperialUnit = firstImperialRecruitment.events.find((event) =>
    event.kind === "ai_training_queued")?.unitType;
  assert.ok(firstImperialUnit === "imperial_aurelium_guard_infantry"
    || firstImperialUnit === "imperial_aurelium_archer",
  "AI with both legacies must select one of its two unlocked imperial units");
  const secondImperialState = {
    ...firstImperialRecruitment.state,
    factions: firstImperialRecruitment.state.factions.map((faction) =>
      faction.id === aiFaction.id ? { ...faction, nextAiDecisionAt: 0 } : faction),
    territories: firstImperialRecruitment.state.territories.map((territory) =>
      territory.id !== aiCapital.id ? territory : {
        ...territory,
        economyState: { ...territory.economyState, unitQueue: [] },
        combatState: { ...territory.combatState,
          localGarrison: { [firstImperialUnit]: 5 } },
      }),
  };
  const secondImperialRecruitment = tickAIFactions(secondImperialState, 0);
  const secondImperialUnit = secondImperialRecruitment.events.find((event) =>
    event.kind === "ai_training_queued")?.unitType;
  assert.ok(secondImperialUnit && secondImperialUnit !== firstImperialUnit
    && ["imperial_aurelium_guard_infantry", "imperial_aurelium_archer"].includes(secondImperialUnit),
  "after one imperial role is represented, AI must recruit the other unlocked imperial role");

  const aiWithImperialGarrison = {
    ...aiWithImperialLegacy,
    factions: aiWithImperialLegacy.factions.map((faction) => faction.id !== aiFaction.id ? faction : {
      ...faction, nextAiDecisionAt: 0,
    }),
    territories: aiWithImperialLegacy.territories.map((territory) => territory.id !== aiCapital.id ? (territory.ownerFactionId === null && territory.kind === "village" ? { ...territory, combatState: { ...territory.combatState, localGarrison: {} } } : territory) : {
      ...territory,
      economyState: { ...territory.economyState,
        buildingQueue: [{ id: "ai-march-hold", buildingType: "wall", targetLevel: 1, remainingSeconds: 3600 }],
        unitQueue: [{ id: "ai-training-hold", unitType: "spearman", quantity: 1, remainingSeconds: 3600 }],
      },
      combatState: { ...territory.combatState,
        localGarrison: { imperial_aurelium_archer: 10 },
      },
    }),
  };
  const aiMarch = tickAIFactions(aiWithImperialGarrison, 0);
  assert.equal(aiMarch.state.marches.find((march) => march.factionId === aiFaction.id)?.units.imperial_aurelium_archer, 5,
    "AI expansion must dispatch unlocked imperial units through the shared validated march path");

  const generatedWorld = generateContinentalWorld(seed, { terrainRevision: "v3" });
  const generatedRuin = generatedWorld.ruins[0];
  assert.ok(generatedRuin, "the deterministic S8 fixture must contain an ancient ruin");
  const ruin = initialState.territories.find((territory) => territory.id === generatedRuin.id);
  assert.ok(ruin && ruin.kind === "ruin" && ruin.ownerFactionId === null);

  // End-to-end AI path: expansion chooses the only neutral ruin, wins its
  // guardian battle, excavates it, and receives the canonical imperial legacy.
  const neutralVillage = initialState.territories.find((territory) =>
    territory.kind === "village" && territory.ownerFactionId === null);
  assert.ok(neutralVillage, "the AI expansion fixture must also contain a neutral village");
  const aiRuinApproach = {
    ...initialState,
    factions: initialState.factions.map((faction) => faction.id !== aiFaction.id ? faction : {
      ...faction, nextAiDecisionAt: 0,
    }),
    territories: initialState.territories.map((territory) => {
      if (territory.id === ruin.id) return territory;
      if (territory.ownerFactionId !== null) return territory;
      // Keep neutral villages out of this relic-only fixture: the live AI
      // policy correctly expands to villages before ruins.
      return { ...territory, ownerFactionId: aiFaction.id };
    }).map((territory) => territory.id !== aiCapital.id ? territory : {
      ...territory,
      economyState: { ...territory.economyState,
        resources: { wood: 10000, stone: 10000, iron: 10000, food: 10000, gold: 10000 },
        storageCapacity: { wood: 10000, stone: 10000, iron: 10000, food: 10000, gold: 10000 },
        buildingQueue: [{ id: "ai-ruin-building-hold", buildingType: "wall", targetLevel: 1, remainingSeconds: 100000 }],
        unitQueue: [{ id: "ai-ruin-training-hold", unitType: "spearman", quantity: 1, remainingSeconds: 3600 }],
      },
      combatState: { ...territory.combatState,
        localBuildings: { ...territory.combatState.localBuildings, legacy_hall: 1 },
        localGarrison: { spearman: 1000 },
      },
    }),
  };
  const aiRuinDispatch = tickAIFactions(aiRuinApproach, 0);
  const aiRuinMarch = aiRuinDispatch.state.marches.find((march) => march.factionId === aiFaction.id);
  assert.ok(aiRuinMarch, "AI expansion must dispatch against its only available neutral ruin");
  assert.deepEqual(aiRuinMarch.destination, ruin.position,
    "AI expansion must select the neutral ruin as its target");
  const imperialDefinitions = generatedWorld.ruins.map((entry) => entry.imperialLegacy);
  const aiRuinArrival = tickSimulation(aiRuinDispatch.state, {
    dtSeconds: aiRuinMarch.remainingSeconds, imperialLegacies: imperialDefinitions,
  });
  const aiExcavation = aiRuinArrival.state.territories.find((territory) => territory.id === ruin.id);
  assert.equal(aiExcavation.relicExcavation?.factionId, aiFaction.id,
    "AI victory at a ruin must start excavation for the attacking AI faction");
  const aiRuinClaim = tickSimulation(aiRuinArrival.state, {
    dtSeconds: aiExcavation.relicExcavation.remainingSeconds, imperialLegacies: imperialDefinitions,
  });
  assert.equal(aiRuinClaim.state.territories.find((territory) => territory.id === ruin.id).ownerFactionId,
    aiFaction.id, "AI excavation completion must transfer ruin ownership to the AI");
  assert.ok(aiRuinClaim.state.factions.find((faction) => faction.id === aiFaction.id)
    .legacyProgress.imperialLegacyIds.includes(generatedRuin.imperialLegacy.id),
  "AI ruin capture must grant the imperial legacy through the same claim path as the player");

  // The expedition fixture deliberately holds its construction queue and its
  // initial training queue so the AI can dispatch. Release only the training
  // hold after the battle; recruitment must then use the real validated queue.
  const aiPostBattleReady = {
    ...aiRuinClaim.state,
    factions: aiRuinClaim.state.factions.map((faction) => faction.id !== aiFaction.id
      ? faction : { ...faction, nextAiDecisionAt: 0 }),
    territories: aiRuinClaim.state.territories.map((territory) =>
      territory.id !== aiCapital.id ? territory : {
        ...territory,
        economyState: { ...territory.economyState, unitQueue: [] },
      }),
  };
  const aiAfterImperialBattle = tickAIFactions(aiPostBattleReady, 0);
  const expectedAcquiredUnit = generatedRuin.imperialLegacy.specialUnitId;
  assert.ok(aiAfterImperialBattle.events.some((event) => event.kind === "ai_training_queued"
    && event.unitType === expectedAcquiredUnit),
  "after the ruin battle and legacy acquisition, AI must replenish its newly unlocked imperial unit");
  assert.ok(aiAfterImperialBattle.state.territories.find((territory) => territory.id === aiCapital.id)
    .economyState.unitQueue.some((entry) => entry.unitType === expectedAcquiredUnit),
  "post-battle AI replenishment must enqueue the canonical imperial unit in its capital queue");

  // After claiming one legacy, verify the AI can continue to a second ruin
  // when no neutral villages remain (villages are intentionally higher priority).
  const secondGeneratedRuin = generatedWorld.ruins.find((entry) =>
    entry.id !== generatedRuin.id
    && entry.imperialLegacy.id !== generatedRuin.imperialLegacy.id);
  assert.ok(secondGeneratedRuin, "the deterministic world must contain a second distinct imperial ruin");
  // The first-expedition fixture temporarily assigns every other neutral
  // target to the AI so the initial destination is deterministic. Restore the
  // second ruin to neutral ownership before testing the follow-up expedition.
  const aiAfterFirstLegacyWithSecondRuin = {
    ...aiAfterImperialBattle.state,
    // The post-acquisition AI tick may already dispatch toward the only neutral
    // target left in the first-expedition fixture. Clear that in-flight order
    // and restore the test garrison so this assertion exercises a fresh target
    // choice with only the second imperial ruin available.
    marches: aiAfterImperialBattle.state.marches.filter((march) => march.factionId !== aiFaction.id),
    // This target is a fresh expedition in this scenario. Do not carry over
    // any prior verified defeat penalty that would correctly outrank ruin priority.
    aiCombatAssessments: (aiAfterImperialBattle.state.aiCombatAssessments ?? [])
      .filter((assessment) => assessment.targetTerritoryId !== secondGeneratedRuin.id),
    territories: aiAfterImperialBattle.state.territories.map((territory) =>
      territory.id !== secondGeneratedRuin.id ? territory : { ...territory, ownerFactionId: null }),
  };
  const secondRuinTerritory = aiAfterFirstLegacyWithSecondRuin.territories.find((territory) =>
    territory.id === secondGeneratedRuin.id);
  assert.ok(secondRuinTerritory?.kind === "ruin" && secondRuinTerritory.ownerFactionId === null,
    "the second imperial ruin must be available after the first legacy is claimed");
  const aiSecondRuinReady = {
    ...aiAfterFirstLegacyWithSecondRuin,
    factions: aiAfterImperialBattle.state.factions.map((faction) => faction.id !== aiFaction.id
      ? faction : { ...faction, nextAiDecisionAt: 0 }),
    territories: aiAfterFirstLegacyWithSecondRuin.territories.map((territory) =>
      territory.id !== aiCapital.id ? territory : {
        ...territory,
        economyState: { ...territory.economyState,
          resources: { wood: 10000, stone: 10000, iron: 10000, food: 10000, gold: 10000 },
          unitQueue: [],
        },
        combatState: { ...territory.combatState, localGarrison: { spearman: 2000 } },
      }),
  };
  const aiSecondRuinDispatch = tickAIFactions(aiSecondRuinReady, 1000);
  const aiSecondRuinMarch = aiSecondRuinDispatch.state.marches.find((march) =>
    march.factionId === aiFaction.id);
  assert.ok(aiSecondRuinMarch, "AI must dispatch a second expedition after claiming its first imperial ruin");
  assert.deepEqual(aiSecondRuinMarch.destination, secondRuinTerritory.position,
    "AI must select the next unclaimed imperial ruin when no neutral village remains");
  const aiSecondRuinArrival = tickSimulation(aiSecondRuinDispatch.state, {
    dtSeconds: aiSecondRuinMarch.remainingSeconds, imperialLegacies: imperialDefinitions,
  });
  const aiSecondExcavation = aiSecondRuinArrival.state.territories.find((territory) =>
    territory.id === secondGeneratedRuin.id);
  assert.equal(aiSecondExcavation.relicExcavation?.factionId, aiFaction.id,
    "AI victory at its second ruin must begin excavation");
  const aiSecondRuinClaim = tickSimulation(aiSecondRuinArrival.state, {
    dtSeconds: aiSecondExcavation.relicExcavation.remainingSeconds,
    imperialLegacies: imperialDefinitions,
  });
  const aiSecondClaimedFaction = aiSecondRuinClaim.state.factions.find((faction) =>
    faction.id === aiFaction.id);
  assert.equal(aiSecondRuinClaim.state.territories.find((territory) =>
    territory.id === secondGeneratedRuin.id).ownerFactionId, aiFaction.id,
  "AI must claim the second ruin after completing its excavation");
  assert.ok(aiSecondClaimedFaction.legacyProgress.imperialLegacyIds.includes(secondGeneratedRuin.imperialLegacy.id),
    "the second expedition must grant a different imperial legacy");
  assert.ok(aiSecondClaimedFaction.legacyProgress.imperialLegacyIds.includes(generatedRuin.imperialLegacy.id),
    "the AI must retain its first imperial legacy after claiming the second");

  const firstAcquiredUnitId = generatedRuin.imperialLegacy.specialUnitId;
  const secondAcquiredUnitId = secondGeneratedRuin.imperialLegacy.specialUnitId;
  const aiSecondLegacyRecruitmentReady = {
    ...aiSecondRuinClaim.state,
    marches: aiSecondRuinClaim.state.marches.filter((march) => march.factionId !== aiFaction.id),
    factions: aiSecondRuinClaim.state.factions.map((faction) => faction.id !== aiFaction.id
      ? faction : { ...faction, nextAiDecisionAt: 0 }),
    territories: aiSecondRuinClaim.state.territories.map((territory) =>
      territory.id !== aiCapital.id ? territory : {
        ...territory,
        economyState: { ...territory.economyState,
          resources: { wood: 10000, stone: 10000, iron: 10000, food: 10000, gold: 10000 },
          unitQueue: [],
        },
        combatState: { ...territory.combatState,
          localBuildings: { ...territory.combatState.localBuildings, legacy_hall: 1 },
          localGarrison: { [firstAcquiredUnitId]: 10 },
        },
      }),
  };
  const aiSecondLegacyRecruitment = tickAIFactions(aiSecondLegacyRecruitmentReady, 0);
  assert.ok(aiSecondLegacyRecruitment.events.some((event) => event.kind === "ai_training_queued"
    && event.unitType === secondAcquiredUnitId),
  "after acquiring a second imperial legacy, AI must queue its newly unlocked distinct unit");
  assert.ok(aiSecondLegacyRecruitment.state.territories.find((territory) => territory.id === aiCapital.id)
    .economyState.unitQueue.some((entry) => entry.unitType === secondAcquiredUnitId),
  "the second imperial unit must enter the real settlement-local training queue");

  // Once both legacies are owned, both canonical units must coexist in one
  // settlement garrison, survive the V2 world adapter, and enter one real
  // Combat V2 battle together without tactical matchup multipliers.
  const firstImperialUnitId = generatedRuin.imperialLegacy.specialUnitId;
  const secondImperialUnitId = secondGeneratedRuin.imperialLegacy.specialUnitId;
  assert.notEqual(firstImperialUnitId, secondImperialUnitId,
    "the two acquired imperial legacies must unlock distinct canonical units");
  const combinedGarrisonState = {
    ...aiSecondRuinClaim.state,
    marches: aiSecondRuinClaim.state.marches.filter((march) => march.factionId !== aiFaction.id),
    territories: aiSecondRuinClaim.state.territories.map((territory) => {
      if (territory.id === neutralVillage.id) return { ...territory, ownerFactionId: null };
      return territory.id !== aiCapital.id ? territory : {
        ...territory,
        combatState: { ...territory.combatState,
          localGarrison: { spearman: 200, [firstImperialUnitId]: 20, [secondImperialUnitId]: 20 },
          localBuildings: { ...territory.combatState.localBuildings, legacy_hall: 1 },
        },
      };
    }),
  };
  const combinedTarget = combinedGarrisonState.territories.find((territory) =>
    territory.kind === "village" && territory.ownerFactionId === null);
  assert.ok(combinedTarget, "the combined imperial expedition requires a remaining neutral village");
  const { createCombatWorldFromGameState } = await server.ssrLoadModule("/src/core/combatV2/worldAdapter.ts");
  const { dispatchMarchToTerritory } = await server.ssrLoadModule("/src/core/march.ts");
  const { getSpecialUnitCombatStats } = await server.ssrLoadModule("/src/core/specialUnits.ts");
  const { deserializeCombatReplayRecord } = await server.ssrLoadModule("/src/core/combatV2/consumers.ts");
  const adaptedCombinedWorld = createCombatWorldFromGameState(combinedGarrisonState);
  const adaptedImperialStacks = Object.values(adaptedCombinedWorld.unitStacks).filter((stack) =>
    stack.sourceUnitId === firstImperialUnitId || stack.sourceUnitId === secondImperialUnitId);
  assert.deepEqual(adaptedImperialStacks.map((stack) => stack.sourceUnitId).sort(),
    [firstImperialUnitId, secondImperialUnitId].sort(),
  "Combat V2 world adaptation must preserve both acquired imperial unit identities");
  assert.ok(adaptedImperialStacks.every((stack) => stack.combatStats),
    "both imperial stacks must carry their own authored base combat stats into Combat V2");
  const combinedMarchState = dispatchMarchToTerritory(combinedGarrisonState, {
    id: "ai-both-imperial-units-combined-march",
    factionId: aiFaction.id,
    targetTerritoryId: combinedTarget.id,
    originTerritoryId: aiCapital.id,
    units: { spearman: 50, [firstImperialUnitId]: 10, [secondImperialUnitId]: 10 },
    combatOrder: "assault",
  });
  const combinedMarch = combinedMarchState.marches.find((march) =>
    march.id === "ai-both-imperial-units-combined-march");
  assert.equal(combinedMarch.units[firstImperialUnitId], 10);
  assert.equal(combinedMarch.units[secondImperialUnitId], 10);
  assert.equal(combinedMarchState.territories.find((territory) => territory.id === aiCapital.id)
    .combatState.localGarrison[firstImperialUnitId], 10,
  "dispatch must deduct the first imperial unit from the same settlement garrison");
  assert.equal(combinedMarchState.territories.find((territory) => territory.id === aiCapital.id)
    .combatState.localGarrison[secondImperialUnitId], 10,
  "dispatch must deduct the second imperial unit from the same settlement garrison");
  const combinedBattle = tickSimulation(combinedMarchState, {
    dtSeconds: combinedMarch.remainingSeconds, imperialLegacies: imperialDefinitions,
  });
  const combinedReplay = deserializeCombatReplayRecord(combinedBattle.state.combatReplays.at(-1));
  const replayedImperialUnits = combinedReplay.input.attackerStacks
    .filter((stack) => stack.sourceUnitId === firstImperialUnitId || stack.sourceUnitId === secondImperialUnitId);
  assert.deepEqual(replayedImperialUnits.map((stack) => stack.sourceUnitId).sort(),
    [firstImperialUnitId, secondImperialUnitId].sort(),
  "the saved Combat V2 replay must include both imperial units in the same attacking force");
  assert.ok(replayedImperialUnits.every((stack) => stack.combatStats),
    "Combat V2 replay must preserve each imperial unit's base stats without adding matchup bonuses");
  for (const unitId of [firstImperialUnitId, secondImperialUnitId]) {
    const replayed = replayedImperialUnits.find((stack) => stack.sourceUnitId === unitId);
    assert.deepEqual(replayed.combatStats, getSpecialUnitCombatStats(unitId),
      `Combat V2 replay must retain the exact authored base stats for ${unitId}`);
  }

  const player = initialState.factions.find((faction) => !faction.aiControlled);
  assert.ok(player);
  const baseExcavationState = {
    ...initialState,
    territories: initialState.territories.map((territory) => territory.id === ruin.id
      ? { ...territory, relicExcavation: {
        factionId: player.id, remainingSeconds: 3600, startedByMarchId: "s8-base-march",
        acceleratedByBarent: false,
      } }
      : territory),
  };
  assert.equal(isGameState(baseExcavationState), true,
    "an active ruin excavation must pass the persisted GameState validator");
  const halfway = tickSimulation(baseExcavationState, { dtSeconds: 3599,
    imperialLegacies: [generatedRuin.imperialLegacy] }).state;
  const halfwayRuin = halfway.territories.find((territory) => territory.id === ruin.id);
  assert.equal(halfwayRuin.ownerFactionId, null,
    "a ruin must remain neutral until its excavation timer reaches zero");
  assert.equal(halfwayRuin.relicExcavation.remainingSeconds, 1);
  const restored = deserializeGameState(serializeGameState(halfway));
  assert.equal(restored.territories.find((territory) => territory.id === ruin.id)
    .relicExcavation.remainingSeconds, 1,
    "save/load must preserve the remaining excavation time");
  const completed = tickSimulation(restored, { dtSeconds: 1,
    imperialLegacies: [generatedRuin.imperialLegacy] }).state;
  const completedRuin = completed.territories.find((territory) => territory.id === ruin.id);
  assert.equal(completedRuin.ownerFactionId, player.id,
    "the faction must claim the ruin exactly when excavation completes");
  assert.equal(completedRuin.relicExcavation, undefined,
    "completed excavation state must be cleared");
  const completedFaction = completed.factions.find((faction) => faction.id === player.id);
  assert.ok(completedFaction.legacyProgress.imperialLegacyIds.includes(generatedRuin.imperialLegacy.id),
    "excavation completion must grant the imperial legacy and relic");
  assert.ok(completedFaction.relicEffects.length > 0,
    "excavation completion must apply the relic's passive effects");

  const barentState = {
    ...initialState,
    territories: initialState.territories.map((territory) => territory.id === ruin.id
      ? { ...territory, relicExcavation: {
        factionId: player.id, remainingSeconds: 2880, startedByMarchId: "s8-barent-march",
        acceleratedByBarent: true,
      } }
      : territory),
  };
  const barentBeforeCompletion = tickSimulation(barentState, { dtSeconds: 2879,
    imperialLegacies: [generatedRuin.imperialLegacy] }).state;
  assert.equal(barentBeforeCompletion.territories.find((territory) => territory.id === ruin.id)
    .ownerFactionId, null, "Barent excavation must not claim the ruin one second early");
  const barentCompleted = tickSimulation(barentBeforeCompletion, { dtSeconds: 1,
    imperialLegacies: [generatedRuin.imperialLegacy] }).state;
  assert.equal(barentCompleted.territories.find((territory) => territory.id === ruin.id)
    .ownerFactionId, player.id, "Barent excavation must complete at exactly 2,880 game seconds");
  assert.equal(FAMILY_SPECIAL_UNITS.length, 18);
  assert.equal(IMPERIAL_SPECIAL_UNITS.length, 4);
  assert.equal(ALL_FAMILY_SPECIAL_UNITS.length, 22);
  assert.deepEqual(validateFamilySpecialUnits(), [],
    "all 18 family variants and four imperial legacy variants must satisfy the design constraints");
  assert.equal(new Set(FAMILY_SPECIAL_UNITS.map((unit) => unit.familyName)).size, 18);
  assert.equal(new Set(FAMILY_SPECIAL_UNITS.map((unit) => unit.unitName)).size, 18);
  assert.equal(FAMILY_SPECIAL_UNITS.filter((unit) => unit.specialRule !== null).length, 15);
  assert.equal(FAMILY_SPECIAL_UNITS[8].stats.cavalryDefense, 42,
    "Vasquez defense is clamped to the -40% class variation boundary");
  assert.equal(IMPERIAL_SPECIAL_UNITS[2].stats.attack, 126,
    "Aurelium attack is normalized to keep all stats within the class variation rule");
  assert.equal(IMPERIAL_SPECIAL_UNITS[3].stats.attack, 84,
    "repeating ballista attack is normalized to the +40% class variation boundary");
  assert.equal(getFamilyRegionModifiers("northwest", "cavalry").attack, 1.03);
  assert.equal(getFamilyRegionModifiers("northeast", "catapult").attack, 1.04);
  assert.equal(getFamilyRegionModifiers("southeast", "archer").speed, 1.05);
  process.stdout.write("Family special unit validation passed: 18 houses + 4 imperial legacies.\n");
} finally {
  await server.close();
}
