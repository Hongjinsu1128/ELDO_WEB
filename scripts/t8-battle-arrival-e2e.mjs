import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function runBattleArrival() {
  return page.evaluate(async () => {
    const [{ createInitialState }, { dispatchMarch }, { createRuntime }] = await Promise.all([
      import("/first/src/core/newGame.ts"),
      import("/first/src/core/march.ts"),
      import("/first/src/app/runtime/runtime.ts"),
    ]);

    let state = createInitialState({ seed: "t8-battle-e2e-turn" });
    const player = state.factions.find((faction) => faction.id === "player");
    if (!player) throw new Error("Player faction was not generated.");

    state = {
      ...state,
      territories: state.territories.map((territory) =>
        territory.kind === "capital" && territory.ownerFactionId === "player"
          ? { ...territory, combatState: { ...territory.combatState, localGarrison: {
            ...territory.combatState.localGarrison, spearman: 20,
          } } }
          : territory),
    };

    const capital = state.territories.find((territory) =>
      territory.kind === "capital" && territory.ownerFactionId === "player");
    const target = state.territories
      .filter((territory) => territory.kind === "village")
      .sort((a, b) =>
        Math.hypot(a.position.x - capital.position.x, a.position.y - capital.position.y)
        - Math.hypot(b.position.x - capital.position.x, b.position.y - capital.position.y))[0];
    if (!capital || !target) throw new Error("Battle fixture has no capital or neutral village.");

    state = dispatchMarch(state, {
      id: "e2e-player-march",
      factionId: "player",
      destination: target.position,
      units: { spearman: 10 },
    });
    state = {
      ...state,
      marches: state.marches.map((march) => march.id === "e2e-player-march"
        ? { ...march, remainingSeconds: 0.01 }
        : march),
    };

    const serialized = JSON.stringify({
      format: "eldoria-save",
      version: 4,
      savedAt: new Date().toISOString(),
      state,
    });
    const adapter = {
      read: async () => ({ kind: "found", data: serialized }),
      write: async () => ({ kind: "ok" }),
      clear: async () => ({ kind: "ok" }),
    };
    const runtime = createRuntime(adapter);
    await runtime.boot();
    const initialTime = runtime.state.getSnapshot().core?.getSnapshot().elapsedSeconds ?? 0;
    runtime.endTurn();
    const snapshot = runtime.state.getSnapshot();
    return {
      elapsedDelta: (snapshot.core?.getSnapshot().elapsedSeconds ?? 0) - initialTime,
      notificationCount: snapshot.battleNotifications.length,
      event: snapshot.battleNotifications[0] ?? null,
      gameTime: snapshot.core?.getSnapshot().elapsedSeconds ?? null,
      march: snapshot.core?.getSnapshot().marches.find((entry) => entry.id === "e2e-player-march") ?? null,
      runtimeScreen: snapshot.screen,
    };
  });
}

try {
  await page.goto("http://127.0.0.1:4173/first/", { waitUntil: "networkidle" });
  const result = await runBattleArrival();
  if (result.elapsedDelta !== 3600) throw new Error("Turn did not advance exactly one hour: " + JSON.stringify(result));
  if (result.notificationCount !== 1) throw new Error("Battle arrival did not deliver exactly one notification: " + result.notificationCount);
  if (result.event?.type !== "battle_resolved" || result.event?.defenderFactionId !== null) {
    throw new Error("Neutral village battle report was not delivered with a null defender faction.");
  }
  if (result.march) throw new Error("Arrived march was not consumed");
  if (pageErrors.length) throw new Error("Browser runtime errors: " + pageErrors.join("; "));

  console.log(JSON.stringify({
    result: "PASS",
    checks: [
      "seeded neutral-village battle fixture",
      "manual turn advances exactly one hour",
      "turn battle notification delivery",
      "neutral defender represented as null",
    ],
    result,
  }, null, 2));
} finally {
  await browser.close();
}
