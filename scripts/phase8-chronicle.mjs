import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { tickSimulation } = await load("/src/core/simulation.ts");
  const { dispatchMarch } = await load("/src/core/march.ts");
  const { establishVassalage, setVassalTributePolicy, tickAIFactions, getVassalDecisionRoll } = await load("/src/core/aiFactions.ts");
  const { performCoronation, performGrandLordPromotion } = await load("/src/core/kingdom.ts");
  const { recordHegemonyVictory } = await load("/src/core/victory.ts");
  const { isGameState, serializeGameState, deserializeGameState, exportGameState, importGameState,
    migrateGameState, saveGameState, loadGameState, getGameStateValidationReport } = await load("/src/core/storage.ts");
  const { createGameStore } = await load("/src/core/store.ts");
  const { loadGame } = await load("/src/core/persistence.ts");
  const { appendChronicle, isChronicleList, queryChronicle, CHRONICLE_EVENT_CATEGORY,
    describeChronicleEvent, formatChronicleTime } = await load("/src/core/chronicle.ts");

  const initial = createInitialState({ seed: "phase8-chronicle" });
  assert.equal(initial.schemaVersion, 4);
  assert.deepEqual(initial.chronicle, []);
  const player = initial.factions.find((f) => !f.aiControlled);
  const enemy = initial.factions.find((f) => f.aiControlled);
  const capitalOf = (state, id) => state.territories.find((t) => t.ownerFactionId === id && t.kind === "capital");

  // ---- Fixtures ----
  const armed = {
    ...initial,
    factions: initial.factions.map((f) => ({ ...f, aiControlled: false })),
    territories: initial.territories.map((territory) => {
      if (!territory.combatState) return territory;
      if (territory.kind === "village" && territory.ownerFactionId === null) {
        // Neutral villages start empty in the campaign; this battle fixture arms
        // the target explicitly so the one-spearman assault is a genuine defeat.
        return { ...territory, combatState: { ...territory.combatState, loyalty: 0,
          localGarrison: { spearman: 15, archer: 10, cavalry: 0, ram: 0, catapult: 0 } } };
      }
      if (territory.kind !== "capital") return territory;
      if (territory.ownerFactionId === player.id) {
        return { ...territory, combatState: { ...territory.combatState,
          localGarrison: { spearman: 200, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } };
      }
      if (territory.ownerFactionId === enemy.id) {
        return { ...territory, combatState: { ...territory.combatState, loyalty: 0,
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } };
      }
      return territory;
    }),
  };
  const enemyCapital = capitalOf(armed, enemy.id);
  function marchToArrival(state, id, factionId, destination, units) {
    let next = dispatchMarch(state, { id, factionId, destination, units });
    return { ...next, marches: next.marches.map((m) => m.id === id ? { ...m, remainingSeconds: 0.01 } : m) };
  }

  // 1 + 2 + 5. Battle + capture record (player attacker, AI defender)
  const arrived = marchToArrival(armed, "chr-m1", player.id, enemyCapital.position, { spearman: 100 });
  const battle = tickSimulation(arrived, { dtSeconds: 1 });
  const log = battle.state.chronicle;
  assert.equal(log.length, 2, "winning conquest records battle + capture exactly once");
  const [battleEvent, captureEvent] = log;
  assert.equal(battleEvent.type, "battle_resolved");
  assert.equal(CHRONICLE_EVENT_CATEGORY[battleEvent.type], "military");
  assert.equal(battleEvent.primaryFactionId, player.id);
  assert.equal(battleEvent.secondaryFactionId, enemy.id);
  assert.equal(battleEvent.territoryId, enemyCapital.id);
  assert.equal(battleEvent.territoryName, `수도 (${enemyCapital.position.x}, ${enemyCapital.position.y})`);
  assert.equal(captureEvent.territoryName, battleEvent.territoryName);
  assert.equal(battleEvent.data.winner, "attacker");
  assert.equal(battleEvent.data.captured, true);
  assert.equal(typeof battleEvent.data.attackerLosses, "number");
  assert.equal(captureEvent.type, "territory_captured");
  assert.equal(CHRONICLE_EVENT_CATEGORY[captureEvent.type], "territorial");
  assert.equal(captureEvent.primaryFactionId, player.id);
  assert.equal(captureEvent.secondaryFactionId, enemy.id);
  assert.equal(captureEvent.data.method, "conquest");
  assert.equal(battleEvent.primaryFactionName, player.name);
  assert.equal(battleEvent.atSeconds, battle.state.elapsedSeconds);
  assert.deepEqual(log.map((e) => e.id), ["chr_000001", "chr_000002"]);
  if (!isGameState(battle.state)) console.error("Chronicle capture validation", getGameStateValidationReport(battle.state), JSON.stringify({ territories: battle.state.territories.filter((t) => t.ownerFactionId).map((t) => ({ id: t.id, owner: t.ownerFactionId, kind: t.kind, garrison: t.combatState.localGarrison })), marches: battle.state.marches, assessments: battle.state.aiCombatAssessments }));
  assert.equal(isGameState(battle.state), true);

  // Name snapshots do not follow later renames.
  const renamed = { ...battle.state, factions: battle.state.factions.map((f) => f.id === player.id ? { ...f, name: "Renamed" } : f) };
  assert.equal(renamed.chronicle[0].primaryFactionName, player.name);
  const movedTerritory = { ...battle.state, territories: battle.state.territories.map((item) => item.id === enemyCapital.id ? { ...item, kind: "city", position: { x: item.position.x + 1, y: item.position.y + 1 } } : item) };
  assert.equal(movedTerritory.chronicle[0].territoryName, battleEvent.territoryName, "historical territory label is immutable");
  assert.equal(isGameState(movedTerritory), true);
  assert.equal(describeChronicleEvent(battleEvent).includes(battleEvent.territoryName), true);
  assert.equal(isGameState(renamed), true);

  // Neutral conquest records battle (null defender) + neutral claim; a lost battle records no capture.
  const village = initial.territories.find((t) => t.kind === "village" && t.ownerFactionId === null);
  const neutralArrived = marchToArrival(armed, "chr-m2", player.id, village.position, { spearman: 100 });
  const neutral = tickSimulation(neutralArrived, { dtSeconds: 1 });
  assert.deepEqual(neutral.state.chronicle.map((e) => e.type), ["battle_resolved", "territory_captured"]);
  assert.equal(neutral.state.chronicle[0].secondaryFactionId, undefined);
  assert.equal(neutral.state.chronicle[1].data.method, "neutral_claim");
  const weak = marchToArrival(armed, "chr-m3", player.id, village.position, { spearman: 1 });
  const lost = tickSimulation(weak, { dtSeconds: 1 });
  assert.deepEqual(lost.state.chronicle.map((e) => e.type), ["battle_resolved"], "lost battle: no capture event");
  assert.equal(lost.state.chronicle[0].data.winner, "defender");

  // 6. AI attacker events are recorded the same way, exactly once.
  const aiArmed = {
    ...initial,
    factions: initial.factions.map((f) => ({ ...f, aiControlled: false })),
    territories: initial.territories.map((territory) => {
      if (territory.kind !== "capital" || !territory.combatState) return territory;
      if (territory.ownerFactionId === enemy.id) {
        return { ...territory, combatState: { ...territory.combatState,
          localGarrison: { spearman: 200, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } };
      }
      if (territory.ownerFactionId === player.id) {
        return { ...territory, combatState: { ...territory.combatState, loyalty: 0,
          localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } };
      }
      return territory;
    }),
  };
  const playerCapital = capitalOf(aiArmed, player.id);
  const aiBattle = tickSimulation(marchToArrival(aiArmed, "chr-ai", enemy.id, playerCapital.position, { spearman: 100 }), { dtSeconds: 1 });
  assert.equal(aiBattle.state.chronicle[0].primaryFactionId, enemy.id);
  assert.equal(aiBattle.state.chronicle[1].secondaryFactionId, player.id);

  // 7. Failed commands record nothing (store rejects; rules throw before recording).
  const store = createGameStore(initial);
  const rejected = store.dispatch({ type: "Coronate", factionId: player.id });
  assert.equal(rejected.ok, false);
  assert.deepEqual(store.getSnapshot().chronicle, []);
  assert.throws(() => performCoronation(initial, player.id));
  assert.throws(() => performGrandLordPromotion(initial, player.id));
  assert.throws(() => establishVassalage(initial, player.id, enemy.id));
  assert.deepEqual(initial.chronicle, [], "input state is never mutated");

  // 8. No double recording: re-ticking with no arrivals records nothing more.
  const again = tickSimulation(battle.state, { dtSeconds: 1 });
  assert.equal(again.state.chronicle.length, battle.state.chronicle.length);
  const idle = tickSimulation(initial, { dtSeconds: 5 });
  assert.deepEqual(idle.state.chronicle, []);

  // 3. Grand lord promotion + coronation (fixtures from the Phase 4.2 regression).
  const promoFaction = { ...player, prestige: 300,
    legacyProgress: { houseLegacyLevels: { house_01: 1, house_02: 2 }, imperialLegacyIds: [] } };
  const promoState = { ...initial,
    factions: initial.factions.map((f) => f.id === player.id ? promoFaction : f),
    territories: [
      { id: "p_cap", ownerFactionId: player.id, position: { x: 2, y: 2 }, kind: "capital" },
      { id: "p_city", ownerFactionId: player.id, position: { x: 3, y: 2 }, kind: "city" },
      { id: "p_vil", ownerFactionId: player.id, position: { x: 4, y: 2 }, kind: "village" },
    ] };
  const promoted = performGrandLordPromotion({ ...promoState, elapsedSeconds: 90000 }, player.id);
  assert.deepEqual(promoted.chronicle.map((e) => e.type), ["grand_lord_promotion"]);
  assert.equal(CHRONICLE_EVENT_CATEGORY.grand_lord_promotion, "political");
  assert.equal(promoted.chronicle[0].atSeconds, 90000);
  assert.equal(formatChronicleTime(90000), "2일 01:00");

  const w = initial.worldWidth, h = initial.worldHeight;
  const coronTemplate = initial.territories[0];
  const coronTerritories = Array.from({ length: 8 }, (_, index) => ({
    ...coronTemplate,
    id: "c_" + index,
    ownerFactionId: player.id,
    position: index < 4 ? { x: 1 + index, y: 1 } : { x: w - 2 - (index - 4), y: h - 2 },
    kind: index === 0 ? "capital" : "village",
    economyState: {
      ...coronTemplate.economyState,
      resources: { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 },
      population: 0, lordCastleLevel: 0, buildingQueue: [], unitQueue: [],
    },
    combatState: {
      ...coronTemplate.combatState,
      localGarrison: { spearman: 0, archer: 0, cavalry: 0, ram: 0, catapult: 0 },
      localBuildings: {}, wallLevel: 0,
    },
  }));
  const coronState = { ...initial,
    factions: initial.factions.map((f) => f.id === player.id ? { ...player, prestige: 1200,
      legacyProgress: { houseLegacyLevels: Object.fromEntries(Array.from({ length: 5 }, (_, i) => ["house_0" + (i + 1), 1])),
        imperialLegacyIds: ["imperial_legacy_01", "imperial_legacy_02"] } } : f),
    territories: coronTerritories };
  const crowned = performCoronation(coronState, player.id);
  assert.deepEqual(crowned.chronicle.map((e) => e.type), ["coronation"]);
  assert.equal(crowned.chronicle[0].primaryFactionId, player.id);

  // 4. Vassalage established, policy change (only real changes), independence, rebellion.
  const strong = initial.factions.map((f) => f.id === player.id ? { ...f, isKing: true } : f);
  const pCap = capitalOf(initial, player.id), eCap = capitalOf(initial, enemy.id);
  const occupied = new Set(initial.territories.filter((territory) => territory.id !== eCap.id)
    .map((territory) => territory.position.x + "," + territory.position.y));
  const adjacentLand = [
    { x: pCap.position.x + 1, y: pCap.position.y },
    { x: pCap.position.x - 1, y: pCap.position.y },
    { x: pCap.position.x, y: pCap.position.y + 1 },
    { x: pCap.position.x, y: pCap.position.y - 1 },
  ].find((position) => !occupied.has(position.x + "," + position.y)
    && initial.worldTiles.some((tile) => tile.x === position.x && tile.y === position.y
      && tile.terrain !== "ocean" && tile.terrain !== "shallow_water"));
  assert.ok(adjacentLand, "vassal fixture needs an adjacent unoccupied land tile");
  let vassalState = { ...initial, factions: strong,
    territories: initial.territories.map((t) => t.id === eCap.id
      ? { ...t, position: adjacentLand, combatState: { ...t.combatState,
        localGarrison: { spearman: 20, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } }
      : t.id === pCap.id
        ? { ...t, combatState: { ...t.combatState,
          localGarrison: { spearman: 100, archer: 0, cavalry: 0, ram: 0, catapult: 0 } } }
        : t) };
  vassalState = establishVassalage(vassalState, player.id, enemy.id);
  assert.deepEqual(vassalState.chronicle.map((e) => e.type), ["vassalage_established"]);
  assert.equal(vassalState.chronicle[0].primaryFactionId, player.id);
  assert.equal(vassalState.chronicle[0].secondaryFactionId, enemy.id);
  const same = setVassalTributePolicy(vassalState, player.id, enemy.id, "standard");
  assert.equal(same.chronicle.length, 1, "unchanged policy records nothing");
  assert.throws(() => setVassalTributePolicy(vassalState, player.id, "nobody", "harsh"));
  const harsh = setVassalTributePolicy(vassalState, player.id, enemy.id, "harsh");
  assert.deepEqual(harsh.chronicle[1].data, { from: "standard", to: "harsh" });
  assert.equal(CHRONICLE_EVENT_CATEGORY.tribute_policy_changed, "economic");

  const policyFixture = { ...harsh, territories: harsh.territories.map((territory) =>
    territory.ownerFactionId === enemy.id && territory.kind === "capital"
      ? { ...territory, combatState: { ...territory.combatState,
        localBuildings: { ...territory.combatState.localBuildings, lumber_mill: 10 } } }
      : territory) };
  const rebellionFixture = { ...policyFixture, vassalRelations: policyFixture.vassalRelations.map((r) => ({
    ...r, tributePolicy: "harsh", discontent: 87, nextTributeAt: 3600 })) };
  const rebelled = tickAIFactions(rebellionFixture, 3600);
  assert.equal(rebelled.state.vassalRelations.length, 0);
  const rebellionEvents = rebelled.state.chronicle.filter((e) => e.type === "vassalage_ended");
  assert.equal(rebellionEvents.length, 1);
  assert.equal(rebellionEvents[0].data.reason, "rebellion");
  assert.equal(rebelled.state.chronicle.filter((e) => e.type === "tribute_policy_changed").length, 1,
    "tribute payments are not chronicled");

  const seed = Array.from({ length: 1000 }, (_, i) => "independence-" + i)
    .find((s) => getVassalDecisionRoll(s, enemy.id, 1, "independence") < 0.15);
  const independenceFixture = { ...policyFixture, worldSeed: seed,
    vassalRelations: policyFixture.vassalRelations.map((r) => ({ ...r, tributePolicy: "harsh", discontent: 67, nextTributeAt: 3600 })) };
  const independent = tickAIFactions(independenceFixture, 3600);
  assert.equal(independent.state.chronicle.filter((e) => e.data.reason === "independence").length, 1);
  // Re-ticking after the relation is gone does not re-record.
  const afterIndependence = tickAIFactions(independent.state, 3600);
  assert.equal(afterIndependence.state.chronicle.length, independent.state.chronicle.length);

  // Hegemony victory (world category) recorded exactly once.
  const winner = { ...initial,
    factions: initial.factions.map((f) => f.id === player.id ? { ...f, isKing: true } : f),
    territories: initial.territories.map((t) => ({ ...t, ownerFactionId: player.id })) };
  const won = recordHegemonyVictory(winner);
  assert.ok(won.victory, "hegemony fixture must produce a victory");
  {
    assert.equal(won.chronicle.filter((e) => e.type === "hegemony_victory").length, 1);
    assert.equal(recordHegemonyVictory(won).chronicle.length, won.chronicle.length);
  }

  // 9. Deterministic ordering: identical runs give identical logs; ids strictly seq.
  const run = () => tickSimulation(marchToArrival(armed, "chr-m1", player.id, enemyCapital.position, { spearman: 100 }), { dtSeconds: 1 }).state.chronicle;
  assert.deepEqual(run(), run());
  const sameStamp = appendChronicle({ ...initial, elapsedSeconds: 10 }, [
    { type: "coronation", primaryFactionId: player.id, data: {} },
    { type: "grand_lord_promotion", primaryFactionId: enemy.id, data: {} },
  ]);
  assert.deepEqual(sameStamp.chronicle.map((e) => [e.seq, e.atSeconds, e.primaryFactionId]),
    [[1, 10, player.id], [2, 10, enemy.id]], "same-timestamp events keep stable append order");

  // 10. Save/load preserves; 11. export/import preserves.
  const rich = rebelled.state;
  assert.deepEqual(deserializeGameState(serializeGameState(rich)).chronicle, rich.chronicle);
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  saveGameState(rich, storage);
  assert.deepEqual(loadGameState(storage).chronicle, rich.chronicle);
  assert.deepEqual(importGameState(exportGameState(rich)).chronicle, rich.chronicle);
  const adapterData = serializeGameState(rich);
  const viaPersistence = await loadGame({ read: async () => ({ kind: "found", data: adapterData }), write: async () => ({ kind: "ok" }), clear: async () => ({ kind: "ok" }) });
  assert.equal(viaPersistence.kind, "loaded");
  assert.deepEqual(viaPersistence.state.chronicle, rich.chronicle);

  // 12. The approved V4 cutover intentionally rejects all prior save schemas.
  const { chronicle: _drop, ...rest } = battle.state;
  const v3 = { ...rest, schemaVersion: 3 };
  assert.throws(() => migrateGameState(v3, 3), /incompatible with the settlement-local v4 runtime/);
  const v3Envelope = JSON.stringify({ format: "eldoria-save", version: 3, savedAt: "x", state: v3 });
  assert.throws(() => deserializeGameState(v3Envelope), /Unsupported save version/);
  assert.throws(() => migrateGameState({ ...rest, schemaVersion: 2 }, 2), /incompatible with the settlement-local v4 runtime/);


  // 13. Invalid data is rejected and never corrupts a save.
  const ev = rich.chronicle[0];
  const bad = [
    [{ ...ev, type: "bogus" }],
    [{ ...ev, seq: 5 }],
    [{ ...ev, id: "chr_000099" }],
    [{ ...ev, atSeconds: -1 }],
    [{ ...ev, primaryFactionName: "" }],
    [{ ...ev, territoryName: "" }],
    [{ ...ev, data: { reason: "nope" } }],
    [{ ...ev, secondaryFactionId: undefined, secondaryFactionName: undefined }],
    [ev, { ...rich.chronicle[1], seq: 2, id: "chr_000002", atSeconds: ev.atSeconds - 1 }],
    "not-an-array",
  ];
  for (const candidate of bad) {
    assert.equal(isChronicleList(candidate), false);
    assert.equal(isGameState({ ...rich, chronicle: candidate }), false);
    assert.throws(() => serializeGameState({ ...rich, chronicle: candidate }));
  }
  assert.equal(isGameState({ ...rich, chronicle: undefined }), false, "v3 requires a chronicle");
  const legacyEventWithoutTerritoryName = { ...battleEvent }; delete legacyEventWithoutTerritoryName.territoryName;
  assert.equal(isChronicleList([legacyEventWithoutTerritoryName]), true, "legacy event without territory snapshot remains valid");
  const corruptEnvelope = JSON.stringify({ format: "eldoria-save", version: 4, savedAt: "x", state: { ...rich, chronicle: [{ junk: true }] } });
  assert.throws(() => deserializeGameState(corruptEnvelope));
  const corruptLoaded = await loadGame({ read: async () => ({ kind: "found", data: corruptEnvelope }), write: async () => ({ kind: "ok" }), clear: async () => ({ kind: "ok" }) });
  assert.equal(corruptLoaded.kind, "corrupt");
  assert.throws(() => appendChronicle(initial, [{ type: "coronation", primaryFactionId: "ghost", data: {} }]));

  // 14. Large datasets: no cap, no pruning; load/validate/query stay fast.
  const N = 50000;
  let big = { ...initial, elapsedSeconds: 0 };
  const drafts = Array.from({ length: N }, (_, i) => ({
    type: i % 2 ? "grand_lord_promotion" : "coronation",
    primaryFactionId: i % 3 ? player.id : enemy.id, data: {},
  }));
  big = appendChronicle({ ...big, elapsedSeconds: 7 }, drafts);
  assert.equal(big.chronicle.length, N, "no arbitrary event cap");
  assert.equal(big.chronicle[N - 1].id, "chr_050000");
  const t0 = performance.now();
  const roundTrip = deserializeGameState(serializeGameState(big));
  assert.equal(roundTrip.chronicle.length, N);
  const filtered = queryChronicle(roundTrip.chronicle, { categories: ["political"], factionId: player.id });
  assert.ok(filtered.length > 0 && filtered.every((e) => e.primaryFactionId === player.id));
  assert.equal(queryChronicle(roundTrip.chronicle, { categories: ["military"] }).length, 0);
  assert.ok(performance.now() - t0 < 10000, "50k-event save round trip within budget");
  assert.ok(describeChronicleEvent(battleEvent).includes(player.name));

  // Gameplay unchanged: chronicle capture does not alter any non-chronicle state field.
  const stripped = (snapshot) => { const { chronicle, ...others } = snapshot; return others; };
  const noLogTick = tickSimulation({ ...arrived, chronicle: [] }, { dtSeconds: 1 }).state;
  assert.deepEqual(stripped(noLogTick), stripped(battle.state));
  const mixed = createGameStore(initial);
  assert.equal(mixed.dispatch({ type: "AdvanceTick", dtSeconds: 10 }).ok, true);

  console.log("PASS: World Chronicle capture, ordering, persistence, V4 cutover, validation, scale");
} finally {
  await server.close();
}
