import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { findMarchPath } = await load("/src/core/pathfinding.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { isGameState } = await load("/src/core/storage.ts");
  const { chooseAICombatOrder } = await load("/src/core/aiFactions.ts");
  const { deserializeCombatReplayRecord } = await load("/src/core/combatV2/consumers.ts");

  const initial = createInitialState({ seed: "phase12-battle-report" });
  const attacker = initial.factions.find((faction) => !faction.aiControlled);
  const defender = initial.factions.find((faction) => faction.aiControlled);
  assert.ok(attacker && defender, "fixture requires player and AI factions");
  const origin = initial.territories.find((territory) => territory.ownerFactionId === attacker.id && territory.kind === "capital");
  const target = initial.territories.find((territory) => territory.ownerFactionId === defender.id && territory.kind === "capital");
  assert.ok(origin && target, "fixture requires both capital territories");
  const path = findMarchPath(initial, origin.position, target.position);
  assert.ok(path && path.length > 1, "fixture requires a deterministic route");

  const defenderUnits = Object.fromEntries(Object.keys(defender.units).map((key) => [key, 0]));
  defenderUnits.spearman = 1;
  const fixture = {
    ...initial,
    factions: initial.factions.map((faction) => faction.id === attacker.id
      ? { ...faction, units: { ...faction.units, spearman: 0 } }
      : faction.id === defender.id ? { ...faction, units: defenderUnits } : faction),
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
  assert.equal(neutralTarget.combatState.localGarrison.spearman, 15,
    "new neutral villages must persist their canonical spearman garrison");
  assert.equal(neutralTarget.combatState.localGarrison.archer, 10,
    "new neutral villages must persist their canonical archer garrison");
  const neutralPath = findMarchPath(initial, origin.position, neutralTarget.position);
  assert.ok(neutralPath && neutralPath.length > 1, "neutral village must have a deterministic route");
  const neutralFixture = {
    ...initial,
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
  const raidAttackerAfterArrival = raidArrival.state.factions.find((faction) => faction.id === attacker.id);
  assert.ok(raidAttackerAfterArrival.resources.wood > attacker.resources.wood,
    "successful V2 RAID must credit loot at settlement");
  const raidOriginStockpile = raidArrival.state.territories.find((territory) => territory.id === origin.id);
  const raidTargetStockpile = raidArrival.state.territories.find((territory) => territory.id === raidTarget.id);
  assert.ok(raidOriginStockpile.economyState.resources.wood > origin.economyState.resources.wood,
    "RAID loot must enter the attacking origin settlement's local stockpile");
  assert.ok(raidTargetStockpile.economyState.resources.wood < raidTarget.economyState.resources.wood,
    "RAID loot must be debited from the defending target settlement's local stockpile");
  const returningRaid = raidArrival.state.marches.find((march) => march.id === "phase12-raid-loot-march");
  const raidReturn = tickSimulation(raidArrival.state, { dtSeconds: returningRaid.remainingSeconds });
  const raidAttackerAfterReturn = raidReturn.state.factions.find((faction) => faction.id === attacker.id);
  assert.equal(raidAttackerAfterReturn.resources.wood, raidAttackerAfterArrival.resources.wood,
    "returning march must not credit already-settled RAID loot a second time");

  console.log("Phase 12 battle report: PASS");
  console.log("Checks: valid hostile battle fixture, deterministic casualty totals, chronicle/report consistency, valid resulting state.");
} finally {
  await server.close();
}
