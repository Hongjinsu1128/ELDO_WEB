import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { findMarchPath } = await load("/src/core/pathfinding.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { isGameState } = await load("/src/core/storage.ts");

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
    marches: [{
      id: "phase12-report-march",
      factionId: attacker.id,
      origin: origin.position,
      destination: target.position,
      units: { spearman: 30 },
      status: "outbound",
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
  assert.equal(isGameState(first.state), true, "battle reporting must preserve GameState validity");

  console.log("Phase 12 battle report: PASS");
  console.log("Checks: valid hostile battle fixture, deterministic casualty totals, chronicle/report consistency, valid resulting state.");
} finally {
  await server.close();
}
