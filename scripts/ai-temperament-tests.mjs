import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const temperament = await server.ssrLoadModule("/src/core/aiTemperament.ts");
  const { createInitialState } = await server.ssrLoadModule("/src/core/newGame.ts");
  const { tickSimulation } = await server.ssrLoadModule("/src/core/simulation.ts");
  const { tickAIFactions } = await server.ssrLoadModule("/src/core/aiFactions.ts");
  const { isGameState, getGameStateValidationReport } = await server.ssrLoadModule("/src/core/storage.ts");
  const {
    AI_TEMPERAMENT_ENABLED, getAiTemperament, getAiTemperaments,
    getAiTemperamentHooks, AI_TEMPERAMENT_RULES,
  } = temperament;

  const { findMarchPath, canMarchReach } = await server.ssrLoadModule("/src/core/pathfinding.ts");

  // Compare the optimized one-search-per-origin selector against the previous
  // per-target Dijkstra implementation on identical generated worlds.
  function referenceExpansionChoice(state, factionId, dispatchShare = 0.5) {
    if (state.marches.some((march) => march.factionId === factionId)) return null;
    const capital = state.territories.find((territory) =>
      territory.ownerFactionId === factionId && territory.kind === "capital");
    if (!capital) return null;
    const overlordId = (state.vassalRelations ?? []).find((relation) =>
      relation.vassalFactionId === factionId)?.overlordFactionId;

    const targetPool = state.territories.filter((territory) =>
      (territory.ownerFactionId === null && (territory.kind === "village" || territory.kind === "ruin"))
      || (territory.ownerFactionId !== null && territory.ownerFactionId !== factionId
        && territory.ownerFactionId !== overlordId));
    const origins = state.territories
      .filter((territory) => territory.ownerFactionId === factionId
        && territory.combatState !== undefined && territory.economyState !== undefined)
      .sort((a, b) => {
        const strength = (territory) => Object.values(territory.combatState.localGarrison)
          .reduce((sum, count) => sum + (count ?? 0), 0);
        return strength(b) - strength(a)
          || Number(b.kind === "capital") - Number(a.kind === "capital")
          || a.id.localeCompare(b.id);
      });
    let origin;
    let candidates = [];
    for (const candidateOrigin of origins) {
      const available = Object.entries(candidateOrigin.combatState.localGarrison)
        .reduce((sum, [unit, count]) => unit === "imperial_guard" ? sum : sum + (count ?? 0), 0);
      const dispatchable = Math.max(Math.floor(available * dispatchShare), available - 5);
      if (dispatchable < 5) continue;
      const reachable = (territory) =>
        findMarchPath(state, candidateOrigin.position, territory.position) !== null;
      const villages = targetPool.filter((territory) =>
        territory.ownerFactionId === null && territory.kind === "village" && reachable(territory));
      const viableVillages = villages.filter((territory) => dispatchable >= Math.max(5, 2 * Object.values(territory.combatState?.localGarrison ?? {}).reduce((sum, count) => sum + (count ?? 0), 0)));
      if (villages.length && !viableVillages.length) continue;
      const ruins = targetPool.filter((territory) =>
        territory.ownerFactionId === null && territory.kind === "ruin" && reachable(territory));
      const hostile = targetPool.filter((territory) =>
        territory.ownerFactionId !== null && reachable(territory));
      const found = viableVillages.length ? viableVillages : ruins.length ? ruins : hostile;
      if (found.length) { origin = candidateOrigin; candidates = found; break; }
    }
    if (!origin) return null;
    const distance = (territory) => Math.hypot(territory.position.x - origin.position.x, territory.position.y - origin.position.y);
    const defenders = (territory) => Object.values(territory.combatState?.localGarrison ?? {}).reduce((sum, count) => sum + (count ?? 0), 0);
    const target = [...candidates].sort((a, b) =>
      distance(a) - distance(b) || defenders(a) - defenders(b) || a.id.localeCompare(b.id))[0];
    return target ? { originId: origin.id, targetId: target.id } : null;
  }

  const paritySeed = "expansion-reachability-parity";
  const generated = createInitialState({ seed: paritySeed });
  const firstAi = generated.factions.find((item) => item.aiControlled);
  const armed = {
    ...generated,
    territories: generated.territories.map((territory) =>
      territory.id === generated.territories.find((item) =>
        item.ownerFactionId === firstAi.id && item.kind === "capital").id
        ? { ...territory, combatState: { ...territory.combatState,
            localGarrison: { ...territory.combatState.localGarrison, spearman: 20 } } }
        : territory),
  };
  const expectedChoice = referenceExpansionChoice(armed, firstAi.id);
  const capital = armed.territories.find((territory) =>
    territory.ownerFactionId === firstAi.id && territory.kind === "capital");
  const targetPool = armed.territories.filter((territory) =>
    (territory.ownerFactionId === null && (territory.kind === "village" || territory.kind === "ruin"))
    || (territory.ownerFactionId !== null && territory.ownerFactionId !== firstAi.id));
  for (const target of targetPool) {
    const legacyReachable = findMarchPath(armed, capital.position, target.position) !== null;
    assert.equal(canMarchReach(armed, capital.position, target.position), legacyReachable,
      `reachable set mismatch for ${paritySeed}/${target.id}`);
  }
  const actualState = tickAIFactions(armed, 300).state;
  const actualMarch = actualState.marches.find((march) => march.factionId === firstAi.id);
  const actualTarget = actualMarch && armed.territories.find((territory) =>
    territory.position.x === actualMarch.destination.x && territory.position.y === actualMarch.destination.y);
  assert.deepEqual(actualTarget ? {
    originId: armed.territories.find((territory) =>
      territory.position.x === actualMarch.origin.x && territory.position.y === actualMarch.origin.y)?.id,
    targetId: actualTarget.id,
  } : null, expectedChoice, "AI expansion target/origin changed versus the previous per-target path search");

  assert.equal(AI_TEMPERAMENT_ENABLED, false, "temperament must remain disabled by default");
  const a = getAiTemperament("stable-seed", "ai_001", "north");
  assert.deepEqual(a, getAiTemperament("stable-seed", "ai_001", "north"));
  assert.notDeepEqual(a, getAiTemperament("different-seed", "ai_001", "north"));
  for (const value of [a, getAiTemperament("seed-b", "ai_002", "south"),
    getAiTemperament("seed-c", "ai_003", "west"), getAiTemperament("seed-d", "ai_004", "east")]) {
    assert.ok(Math.abs(value.ambition) + Math.abs(value.means) + Math.abs(value.virtue) <= 4);
    assert.ok([value.ambition, value.means, value.virtue].filter((axis) => Math.abs(axis) === 2).length <= 2);
  }

  const roster = Array.from({ length: 18 }, (_, index) => ({
    factionId: `ai_${String(index + 1).padStart(3, "0")}`,
    region: ["north", "south", "west", "east"][index % 4],
  }));
  const rosterA = getAiTemperaments("roster-seed", roster);
  const rosterB = getAiTemperaments("roster-seed", [...roster].reverse());
  assert.deepEqual(rosterA, rosterB, "temperament assignment must not depend on input iteration order");
  assert.equal(new Set(Object.values(rosterA).map((value) => JSON.stringify(value))).size, 18,
    "all factions in one world must receive unique personality vectors");

  const axis = [-2, -1, 0, 1, 2];
  const expected = {
    expansionShare: [0.3, 0.4, 0.5, 0.6, 0.7],
    trainingBatchSize: [3, 4, 5, 6, 8],
    vassalAcceptanceAdjustment: [-12, -6, 0, 6, 12],
    strikeRefusalProbability: [0.2, 0.25, 0.3, 0.35, 0.4],
    independenceProbability: [0.09, 0.12, 0.15, 0.18, 0.21],
  };
  for (let i = 0; i < axis.length; i++) {
    const hooks = getAiTemperamentHooks({ ambition: axis[i], means: axis[i], virtue: axis[i] });
    for (const [key, values] of Object.entries(expected)) assert.equal(hooks[key], values[i]);
  }

  const zero = { ambition: 0, means: 0, virtue: 0 };
  const parityState = createInitialState({ seed: "temperament-zero-parity" });
  const zeroOverrides = Object.fromEntries(parityState.factions.filter((faction) => faction.aiControlled)
    .map((faction) => [faction.id, zero]));
  const baseline = tickAIFactions(parityState, 300);
  const allZero = tickAIFactions(parityState, 300, { enabled: true, overrides: zeroOverrides });
  assert.deepEqual(allZero, baseline,
    "all-zero temperament must preserve the existing AI output byte-for-byte");

  const combinations = [];
  for (const ambition of [-1, 0, 1]) for (const means of [-1, 0, 1]) for (const virtue of [-1, 0, 1]) {
    combinations.push({ ambition, means, virtue });
  }
  for (const ambition of [-2, 2]) for (const means of [-2, 2]) for (const virtue of [-2, 2]) {
    combinations.push({ ambition, means, virtue });
  }
  assert.equal(combinations.length, 35);
  for (let index = 0; index < combinations.length; index++) {
    for (const seed of ["temperament-long-a", "temperament-long-b"]) {
      const state = createInitialState({ seed: `${seed}-${index}` });
      assert.equal(isGameState(state), true, `invalid generated state for combo ${index}, seed ${seed}`);
      const faction = state.factions.find((item) => item.aiControlled);
      assert.ok(faction);
      const capital = state.territories.find((item) => item.ownerFactionId === faction.id && item.kind === "capital");
      assert.ok(capital);
      const armed = {
        ...state,
        territories: state.territories.map((territory) => territory.id === capital.id ? {
          ...territory,
          combatState: { ...territory.combatState, localGarrison: { ...territory.combatState.localGarrison, spearman: 20 } },
        } : territory),
      };
      assert.equal(isGameState(armed), true, `invalid AI scenario fixture for combo ${index}, seed ${seed}: ${JSON.stringify(getGameStateValidationReport(armed))}`);
      const options = { enabled: true, overrides: { [faction.id]: combinations[index] } };
      const runScenario = () => {
        let current = armed;
        for (let tick = 0; tick < 20; tick++) {
          current = tickSimulation(current, { dtSeconds: 300, aiTemperament: options }).state;
          if (!isGameState(current)) throw new Error(`invalid GameState for combo ${index}, seed ${seed}, tick ${tick}: ${JSON.stringify(getGameStateValidationReport(current))}`);
          assert.equal(new Set(current.marches.map((march) => march.id)).size, current.marches.length,
            `duplicate march ID for combo ${index}, seed ${seed}, tick ${tick}`);
          for (const territory of current.territories) {
            for (const amount of Object.values(territory.economyState?.resources ?? {})) {
              assert.ok(Number.isFinite(amount) && amount >= 0,
                `invalid economy amount for combo ${index}, seed ${seed}, tick ${tick}`);
            }
          }
        }
        return current;
      };
      const first = runScenario();
      const replay = runScenario();
      assert.deepEqual(first, replay, `20-tick AI simulation must replay deterministically for combo ${index}, seed ${seed}`);
    }
  }

  const survivalState = createInitialState({ seed: "temperament-survival-mode" });
  const survivalFaction = survivalState.factions.find((item) => item.aiControlled);
  const survivalCapital = survivalState.territories.find((item) =>
    item.ownerFactionId === survivalFaction.id && item.kind === "capital");
  const starving = {
    ...survivalState,
    territories: survivalState.territories.map((territory) => territory.id === survivalCapital.id ? {
      ...territory,
      economyState: { ...territory.economyState, resources: { ...territory.economyState.resources, food: 0 } },
      combatState: { ...territory.combatState, localGarrison: { ...territory.combatState.localGarrison, spearman: 20 } },
    } : territory),
  };
  const protectedResult = tickAIFactions(starving, 300, {
    enabled: true, overrides: { [survivalFaction.id]: { ambition: 2, means: 0, virtue: 0 } },
  });
  assert.equal(protectedResult.state.marches.some((march) => march.factionId === survivalFaction.id), false,
    "survival mode must suppress expansion dispatch when food reserves are below six hours of upkeep");

  const threatState = createInitialState({ seed: "temperament-incoming-march" });
  const threatenedFaction = threatState.factions.find((item) => item.aiControlled);
  const attackerFaction = threatState.factions.find((item) => item.aiControlled && item.id !== threatenedFaction.id);
  const threatenedCapital = threatState.territories.find((item) =>
    item.ownerFactionId === threatenedFaction.id && item.kind === "capital");
  const attackerCapital = threatState.territories.find((item) =>
    item.ownerFactionId === attackerFaction.id && item.kind === "capital");
  const incomingMarch = {
    id: "incoming-survival-test",
    factionId: attackerFaction.id,
    origin: { ...attackerCapital.position },
    destination: { ...threatenedCapital.position },
    units: { spearman: 5 },
    status: "outbound",
    combatOrder: "assault",
    remainingSeconds: 3600,
  };
  const threatenedState = {
    ...threatState,
    marches: [incomingMarch],
    territories: threatState.territories.map((territory) => territory.id === threatenedCapital.id ? {
      ...territory,
      combatState: { ...territory.combatState, localGarrison: { ...territory.combatState.localGarrison, spearman: 20 } },
    } : territory),
  };
  const threatenedResult = tickAIFactions(threatenedState, 300, {
    enabled: true, overrides: { [threatenedFaction.id]: { ambition: 2, means: 0, virtue: 0 } },
  });
  assert.equal(threatenedResult.state.marches.some((march) => march.factionId === threatenedFaction.id), false,
    "survival mode must suppress expansion when an enemy march targets an owned settlement");

  assert.equal(AI_TEMPERAMENT_RULES.survivalFoodHours, 6);
  process.stdout.write("AI temperament tests passed: deterministic seed, uniqueness, 35 combinations × 2 seeds × 20 simulation ticks, zero parity and survival mode.\n");
} finally {
  await server.close();
}
