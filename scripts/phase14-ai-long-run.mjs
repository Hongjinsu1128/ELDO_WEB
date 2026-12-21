import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { isGameState, getGameStateValidationReport } = await load("/src/core/storage.ts");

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
    return { state, aiEventCount, elapsedMs: performance.now() - startedAt };
  };

  const first = runScenario();
  const second = runScenario();
  assert.deepEqual(JSON.parse(JSON.stringify(first.state)), JSON.parse(JSON.stringify(second.state)),
    "same seed and same tick inputs must produce identical long-run AI simulation state");

  console.log("Phase 14 AI long-run reliability: PASS");
  console.log("Ticks per run: 60; AI events: " + first.aiEventCount + "; measured runtime: " + first.elapsedMs.toFixed(1) + "ms.");
  console.log("Checks: per-tick state validity, finite economy, unique marches, chronicle sequence, deterministic replay.");
} finally {
  await server.close();
}
