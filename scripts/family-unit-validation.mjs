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
  const initialState = createInitialState({ seed });
  const generatedWorld = generateContinentalWorld(seed, { terrainRevision: "v3" });
  const generatedRuin = generatedWorld.ruins[0];
  assert.ok(generatedRuin, "the deterministic S8 fixture must contain an ancient ruin");
  const ruin = initialState.territories.find((territory) => territory.id === generatedRuin.id);
  assert.ok(ruin && ruin.kind === "ruin" && ruin.ownerFactionId === null);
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
  assert.equal(IMPERIAL_SPECIAL_UNITS.length, 2);
  assert.equal(ALL_FAMILY_SPECIAL_UNITS.length, 20);
  assert.deepEqual(validateFamilySpecialUnits(), [],
    "all 18 family variants and two imperial legacy variants must satisfy the design constraints");
  assert.equal(new Set(FAMILY_SPECIAL_UNITS.map((unit) => unit.familyName)).size, 18);
  assert.equal(new Set(FAMILY_SPECIAL_UNITS.map((unit) => unit.unitName)).size, 18);
  assert.equal(FAMILY_SPECIAL_UNITS.filter((unit) => unit.specialRule !== null).length, 16);
  assert.equal(FAMILY_SPECIAL_UNITS[8].stats.cavalryDefense, 42,
    "Vasquez defense is clamped to the -40% class variation boundary");
  assert.equal(IMPERIAL_SPECIAL_UNITS[0].stats.attack, 126,
    "Aurelium attack is normalized to keep all stats within the class variation rule");
  assert.equal(IMPERIAL_SPECIAL_UNITS[1].stats.attack, 84,
    "repeating ballista attack is normalized to the +40% class variation boundary");
  assert.equal(getFamilyRegionModifiers("northwest", "cavalry").attack, 1.03);
  assert.equal(getFamilyRegionModifiers("northeast", "catapult").attack, 1.04);
  assert.equal(getFamilyRegionModifiers("southeast", "archer").speed, 1.05);
  process.stdout.write("Family special unit validation passed: 18 houses + 2 imperial legacies.\n");
} finally {
  await server.close();
}
