import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function runBattleArrival(speed) {
  return page.evaluate(async (gameSpeed) => {
    const [{ createInitialState }, { dispatchMarch }, { createRuntime }] = await Promise.all([
      import("/first/src/core/newGame.ts"),
      import("/first/src/core/march.ts"),
      import("/first/src/app/runtime/runtime.ts"),
    ]);

    let state = createInitialState({ seed: `t8-battle-e2e-${gameSpeed}` });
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

    let nextFrame = null;
    let frameId = 0;
    window.requestAnimationFrame = (callback) => {
      nextFrame = callback;
      frameId += 1;
      return frameId;
    };
    window.cancelAnimationFrame = () => { nextFrame = null; };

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
    runtime.setSpeed(gameSpeed);

    if (!nextFrame) throw new Error("Runtime did not schedule its first animation frame.");
    const firstFrame = nextFrame;
    nextFrame = null;
    firstFrame(0);
    if (!nextFrame) throw new Error("Runtime did not schedule its second animation frame.");
    const arrivalFrame = nextFrame;
    nextFrame = null;
    arrivalFrame(300);

    const snapshot = runtime.state.getSnapshot();
    return {
      speed: gameSpeed,
      paused: snapshot.paused,
      notificationCount: snapshot.battleNotifications.length,
      event: snapshot.battleNotifications[0] ?? null,
      gameTime: snapshot.core?.getSnapshot().elapsedSeconds ?? null,
      march: snapshot.core?.getSnapshot().marches.find((entry) => entry.id === "e2e-player-march") ?? null,
      runtimeScreen: snapshot.screen,
    };
  }, speed);
}

try {
  await page.goto("http://127.0.0.1:4173/first/", { waitUntil: "networkidle" });
  const at20x = await runBattleArrival(20);
  if (!at20x.paused) throw new Error("20x battle arrival did not automatically pause the Runtime: " + JSON.stringify(at20x));
  if (at20x.notificationCount !== 1) {
    throw new Error("20x battle arrival did not deliver exactly one battle notification: " + at20x.notificationCount);
  }
  if (at20x.event?.type !== "battle_resolved" || at20x.event?.defenderFactionId !== null) {
    throw new Error("Neutral village battle report was not delivered with a null defender faction.");
  }

  const at5x = await runBattleArrival(5);
  if (at5x.paused) throw new Error("5x battle arrival unexpectedly auto-paused the Runtime.");
  if (at5x.notificationCount !== 0) {
    throw new Error("5x battle arrival unexpectedly emitted a 20x pause notification.");
  }
  if (pageErrors.length) throw new Error("Browser runtime errors: " + pageErrors.join("; "));

  console.log(JSON.stringify({
    result: "PASS",
    checks: [
      "seeded neutral-village battle fixture",
      "20x battle arrival auto-pause",
      "20x battle notification delivery",
      "neutral defender represented as null",
      "5x does not auto-pause or emit pause notification",
    ],
    at20x,
    at5x,
  }, null, 2));
} finally {
  await browser.close();
}
