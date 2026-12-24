import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { findMarchPath } = await load("/src/core/pathfinding.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { dispatchMarch } = await load("/src/core/march.ts");
  const { isGameState, getGameStateValidationReport } = await load("/src/core/storage.ts");
  const { chooseAICombatOrder } = await load("/src/core/aiFactions.ts");
  const { deserializeCombatReplayRecord } = await load("/src/core/combatV2/consumers.ts");
  const { getHouseSpecialUnitDefinition } = await load("/src/core/specialUnits.ts");

  const initial = createInitialState({ seed: "phase12-battle-report" });
  const attacker = initial.factions.find((faction) => !faction.aiControlled);
  const defender = initial.factions.find((faction) => faction.aiControlled);
  assert.ok(attacker && defender, "fixture requires player and AI factions");
  const origin = initial.territories.find((territory) => territory.ownerFactionId === attacker.id && territory.kind === "capital");
  const target = initial.territories.find((territory) => territory.ownerFactionId === defender.id && territory.kind === "capital");
  assert.ok(origin && target, "fixture requires both capital territories");
  const path = findMarchPath(initial, origin.position, target.position);
  assert.ok(path && path.length > 1, "fixture requires a deterministic route");

  const fixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === target.id
      ? { ...territory, combatState: { ...territory.combatState, localGarrison: {
        spearman: 1, archer: 0, cavalry: 0, ram: 0, catapult: 0,
      } } }
      : territory),
    marches: [{
      id: "phase12-report-march",
      factionId: attacker.id,
      origin: origin.position,
      destination: target.position,
      units: { spearman: 30 },
      status: "outbound",
      combatOrder: "assault",
      remainingSeconds: 1,
      cargo: {},
      pathTileKeys: path,
      nextSupplyUpkeepAt: initial.elapsedSeconds + 3600,
    }],
  };
  assert.equal(isGameState(fixture), true, "battle fixture must be a valid GameState");

  const first = tickSimulation(fixture, { dtSeconds: 1 });
  const second = tickSimulation(fixture, { dtSeconds: 1 });
  assert.equal(first.resolvedBattles.length, 1, "arriving hostile march must resolve exactly one battle");
  assert.deepEqual(first.resolvedBattles, second.resolvedBattles, "battle report event must be deterministic");

  const report = first.resolvedBattles[0];
  assert.ok(Number.isSafeInteger(report.attackerLosses) && report.attackerLosses >= 0,
    "attacker loss total must be a non-negative integer");
  assert.ok(Number.isSafeInteger(report.defenderLosses) && report.defenderLosses >= 0,
    "defender loss total must be a non-negative integer");
  const chronicle = first.state.chronicle.find((event) =>
    event.type === "battle_resolved" && event.territoryId === target.id);
  assert.ok(chronicle, "battle must be written to the world chronicle");
  assert.equal(chronicle.data.attackerLosses, report.attackerLosses,
    "runtime battle report and chronicle attacker losses must agree");
  assert.equal(chronicle.data.defenderLosses, report.defenderLosses,
    "runtime battle report and chronicle defender losses must agree");
  assert.equal(first.state.territories.find((territory) => territory.id === target.id)
    .combatState.localGarrison.spearman, 0,
    "Combat V2 casualty settlement must update the persisted target garrison");
  assert.equal(first.state.marches.find((march) => march.id === "phase12-report-march")
    .units.spearman, 30 - report.attackerLosses,
    "Combat V2 casualty totals must match the returning march stack");
  if (!isGameState(first.state)) console.error("Battle report validation", getGameStateValidationReport(first.state), JSON.stringify({ target: first.state.territories.find((territory) => territory.id === target.id), marches: first.state.marches, assessments: first.state.aiCombatAssessments }));
  assert.equal(isGameState(first.state), true, "battle reporting must preserve GameState validity");
  const defenderAssessment = first.state.aiCombatAssessments?.find((assessment) =>
    assessment.factionId === defender.id && assessment.targetTerritoryId === target.id);
  assert.ok(defenderAssessment, "AI participant must receive a persisted Combat V2 outcome projection");
  assert.equal(defenderAssessment.won, false, "AI outcome must reflect the exact V2 winner");
  const replay = deserializeCombatReplayRecord(first.state.combatReplays?.[0] ?? "");
  assert.equal(defenderAssessment.canonicalOutputHash, replay.canonicalOutputHash,
    "AI assessment must carry the exact canonical output hash used by the saved replay");
  assert.equal(defenderAssessment.snapshotHash, replay.snapshotHash,
    "AI assessment must carry the exact input snapshot hash");
  // Re-ticking the committed arrival state must not replay the same battle.
  // This guards the simulation boundary, not only the lower-level settlement idempotency helper.
  const battleReplayCount = first.state.combatReplays?.length ?? 0;
  const battleChronicleCount = first.state.chronicle.filter((event) =>
    event.type === "battle_resolved" && event.territoryId === target.id).length;
  const afterArrivalTick = tickSimulation(first.state, { dtSeconds: 0 });
  assert.equal(afterArrivalTick.resolvedBattles.length, 0,
    "a march already transitioned to returning must not resolve its arrival battle again");
  assert.equal(afterArrivalTick.state.combatReplays?.length ?? 0, battleReplayCount,
    "re-ticking a settled arrival must not append a duplicate Combat V2 replay");
  assert.equal(afterArrivalTick.state.chronicle.filter((event) =>
    event.type === "battle_resolved" && event.territoryId === target.id).length, battleChronicleCount,
    "re-ticking a settled arrival must not append a duplicate battle chronicle event");
  assert.deepEqual(
    afterArrivalTick.state.territories.find((territory) => territory.id === target.id).combatState.localGarrison,
    first.state.territories.find((territory) => territory.id === target.id).combatState.localGarrison,
    "re-ticking a settled arrival must not apply defender casualties twice",
  );
  assert.equal(isGameState(afterArrivalTick.state), true,
    "duplicate-arrival protection must preserve GameState validity");

  const strategicState = {
    ...first.state,
    territories: first.state.territories.map((territory) => territory.id === target.id
      ? { ...territory, ownerFactionId: attacker.id } : territory),
  };
  assert.equal(chooseAICombatOrder(strategicState, defender.id, target.id, { spearman: 1000 }),
    "raid", "AI must switch to RAID after a verified prior defeat with heavier own losses");
  const tamperedAssessmentState = {
    ...strategicState,
    aiCombatAssessments: strategicState.aiCombatAssessments?.map((assessment) =>
      assessment.battleId === defenderAssessment.battleId ? { ...assessment, won: true } : assessment),
  };
  assert.equal(chooseAICombatOrder(tamperedAssessmentState, defender.id, target.id, { spearman: 1000 }),
    "assault", "AI must ignore a tampered assessment that no longer matches the canonical replay");

  // Ordinary neutral villages use the same V2 assault resolver and transactional capture.
  const neutralTarget = initial.territories.find((territory) =>
    territory.kind === "village" && territory.ownerFactionId === null);
  assert.ok(neutralTarget, "fixture requires a neutral village");
  assert.equal(neutralTarget.combatState.localGarrison.spearman, 0,
    "new neutral villages start without a field or garrison army");
  assert.equal(neutralTarget.combatState.localGarrison.archer, 0,
    "new neutral villages start without an archer garrison");
  const neutralPath = findMarchPath(initial, origin.position, neutralTarget.position);
  assert.ok(neutralPath && neutralPath.length > 1, "neutral village must have a deterministic route");
  const neutralFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === neutralTarget.id
      ? { ...territory, combatState: { ...territory.combatState, loyalty: 0 } }
      : territory),
    marches: [{
      id: "phase12-neutral-v2-march",
      factionId: attacker.id,
      origin: origin.position,
      destination: neutralTarget.position,
      units: { spearman: 100 },
      status: "outbound",
      combatOrder: "assault",
      remainingSeconds: 1,
      cargo: {},
      pathTileKeys: neutralPath,
    }],
  };
  const neutralResult = tickSimulation(neutralFixture, { dtSeconds: 1 });
  const neutralBattle = neutralResult.resolvedBattles.find((battle) =>
    battle.marchId === "phase12-neutral-v2-march");
  assert.ok(neutralBattle, "neutral village arrival must resolve through the V2 battle path");
  assert.equal(neutralResult.state.territories.find((territory) => territory.id === neutralTarget.id)
    .ownerFactionId, attacker.id,
    "winning V2 assault must capture a neutral village at zero initial loyalty");
  const neutralWinner = neutralResult.state.factions.find((faction) => faction.id === attacker.id);
  assert.equal(neutralWinner.prestige, (attacker.prestige ?? 0) + 150,
    "successful neutral capture must award the standard 150 prestige exactly once");
  assert.ok(Object.values(neutralWinner.legacyProgress.houseLegacyLevels).some((level) => level > 0),
    "V2 neutral capture must preserve the village house-legacy reward");
  assert.equal(isGameState(neutralResult.state), true,
    "neutral V2 settlement must preserve GameState validity");

  // A legacy-unlocked special unit retains its identity through player dispatch,
  // Combat V2 resolution, casualty projection and the returning march.
  const specialFixture = {
    ...initial,
    factions: initial.factions.map((faction) => faction.id === attacker.id
      ? { ...faction, legacyProgress: { ...faction.legacyProgress, houseLegacyLevels: {
        ...faction.legacyProgress.houseLegacyLevels, house_01: 1,
      } } }
      : faction),
    territories: initial.territories.map((territory) => territory.id === origin.id
      ? { ...territory, combatState: { ...territory.combatState,
        localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0, house_special_01: 10 },
      } }
      : territory.id === neutralTarget.id
        ? { ...territory, combatState: { ...territory.combatState, loyalty: 0,
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } }
        : territory),
  };
  const specialDispatched = dispatchMarch(specialFixture, {
    id: "phase12-special-unit-march", factionId: attacker.id, destination: neutralTarget.position,
    units: { house_special_01: 10 }, originTerritoryId: origin.id,
  });
  const specialArrived = { ...specialDispatched, marches: specialDispatched.marches.map((march) =>
    march.id === "phase12-special-unit-march" ? { ...march, remainingSeconds: 0.01 } : march) };
  const specialBattle = tickSimulation(specialArrived, { dtSeconds: 1 });
  assert.equal(specialBattle.resolvedBattles.find((battle) => battle.marchId === "phase12-special-unit-march")?.winner,
    "attacker", "legacy special units must resolve through the shared Combat V2 battle engine");
  assert.ok((specialBattle.state.marches.find((march) => march.id === "phase12-special-unit-march")?.units.house_special_01 ?? 0) > 0,
    "Combat V2 survivors must retain the original special unit ID");
  const specialCapturedVillage = specialBattle.state.territories.find((territory) => territory.id === neutralTarget.id);
  assert.equal(specialCapturedVillage.ownerFactionId, attacker.id);
  assert.equal(Object.hasOwn(specialCapturedVillage.combatState.localGarrison, "imperial_guard"), false,
    "neutral guardian profile must not leak into a captured village garrison");
  assert.equal(isGameState(specialBattle.state), true, "special-unit Combat V2 settlement must preserve GameState validity");
  const specialReplay = deserializeCombatReplayRecord(specialBattle.state.combatReplays.at(-1));
  const specialReplayStack = specialReplay.input.attackerStacks.find((stack) =>
    stack.sourceUnitId === "house_special_01");
  assert.ok(specialReplayStack, "saved battle replay must retain the original house-specific unit identity");
  assert.equal(getHouseSpecialUnitDefinition(specialReplayStack.sourceUnitId)?.role, "pike_wall",
    "battle replay must resolve the correct house-specific tactical role");
  assert.ok(specialReplay.result.casualties.some((casualty) =>
    casualty.stackId === specialReplayStack.stackId),
    "battle report casualty rows must remain joinable to their original house-specific stack");

  // RAID loot is settled once by Combat V2; returning the march must not credit it again.
  const raidTarget = target;
  const raidPath = path;
  const raidFixture = {
    ...initial,
    territories: initial.territories.map((territory) => territory.id === raidTarget.id
      ? { ...territory, combatState: { ...territory.combatState, localGarrison: {
        spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0,
      } } }
      : territory),
    marches: [{
      id: "phase12-raid-loot-march",
      factionId: attacker.id,
      origin: origin.position,
      destination: raidTarget.position,
      units: { archer: 100 },
      status: "outbound",
      combatOrder: "raid",
      remainingSeconds: 1,
      cargo: {},
      pathTileKeys: raidPath,
    }],
  };
  const raidArrival = tickSimulation(raidFixture, { dtSeconds: 1 });
  const raidOriginStockpile = raidArrival.state.territories.find((territory) => territory.id === origin.id);
  const raidTargetStockpile = raidArrival.state.territories.find((territory) => territory.id === raidTarget.id);
  assert.ok(raidOriginStockpile.economyState.resources.wood > origin.economyState.resources.wood,
    "RAID loot must enter the attacking origin settlement's local stockpile");
  assert.ok(raidTargetStockpile.economyState.resources.wood < raidTarget.economyState.resources.wood,
    "RAID loot must be debited from the defending target settlement's local stockpile");
  const returningRaid = raidArrival.state.marches.find((march) => march.id === "phase12-raid-loot-march");
  const raidReturn = tickSimulation(raidArrival.state, { dtSeconds: returningRaid.remainingSeconds });
  const raidOriginAfterReturn = raidReturn.state.territories.find((territory) => territory.id === origin.id);
  assert.equal(raidOriginAfterReturn.economyState.resources.wood, raidOriginStockpile.economyState.resources.wood,
    "returning march must not credit already-settled RAID loot a second time");

  console.log("Phase 12 battle report: PASS");
  console.log("Checks: valid hostile battle fixture, deterministic casualty totals, chronicle/report consistency, valid resulting state.");
} finally {
  await server.close();
}
