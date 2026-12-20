import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const load = (path) => server.ssrLoadModule(path);
  const { createInitialState } = await load("/src/core/newGame.ts");
  const { appendChronicle, queryChronicle, describeChronicleEvent, formatChronicleTime } =
    await load("/src/core/chronicle.ts");
  const { calculateVassalAcceptanceScore, AI_FACTION_RULES, VASSAL_POLICY_RULES,
    getVassalPolicy, getVassalState } = await load("/src/core/aiFactions.ts");

  const initial = createInitialState({ seed: "phase13-diplomacy-chronicle" });
  const overlord = initial.factions.find((faction) => !faction.aiControlled);
  const vassal = initial.factions.find((faction) => faction.aiControlled);
  assert.ok(overlord && vassal, "fixture requires player and AI factions");

  const score = calculateVassalAcceptanceScore(initial, overlord.id, vassal.id);
  assert.ok(Number.isSafeInteger(score), "vassal acceptance score must be a stable integer");
  assert.equal(calculateVassalAcceptanceScore(initial, overlord.id, vassal.id), score,
    "acceptance score must be deterministic");
  assert.equal(AI_FACTION_RULES.minimumAcceptanceScore, 100,
    "UI eligibility must use the Core acceptance threshold");

  const legacyRelation = { tributeRate: 0.1 };
  assert.equal(getVassalPolicy(legacyRelation), "generous", "legacy 10% rate must retain its policy meaning");
  assert.equal(getVassalState(39), "loyal");
  assert.equal(getVassalState(40), "restless");
  assert.equal(getVassalState(70), "disloyal");
  assert.equal(getVassalState(90), "rebellion");
  assert.equal(VASSAL_POLICY_RULES.tributeRate.generous, 0.1);
  assert.equal(VASSAL_POLICY_RULES.tributeRate.standard, 0.2);
  assert.equal(VASSAL_POLICY_RULES.tributeRate.harsh, 0.35);

  const withHistory = appendChronicle(initial, [
    { type: "vassalage_established", primaryFactionId: overlord.id, secondaryFactionId: vassal.id, data: {} },
    { type: "tribute_policy_changed", primaryFactionId: overlord.id, secondaryFactionId: vassal.id,
      data: { from: "standard", to: "harsh" } },
    { type: "vassalage_ended", primaryFactionId: overlord.id, secondaryFactionId: vassal.id,
      data: { reason: "independence" } },
  ]);
  const diplomaticHistory = queryChronicle(withHistory.chronicle, {
    categories: ["political", "economic"], factionId: overlord.id,
  });
  assert.equal(diplomaticHistory.length, 3, "persistent diplomacy history must include vassalage, policy, and independence");
  assert.match(describeChronicleEvent(diplomaticHistory[0]), new RegExp(vassal.name));
  assert.match(describeChronicleEvent(diplomaticHistory[1]), /harsh/);
  assert.match(describeChronicleEvent(diplomaticHistory[2]), /독립/);
  assert.equal(formatChronicleTime(diplomaticHistory[0].atSeconds), "1일 00:00");

  console.log("Phase 13 diplomacy visibility: PASS");
  console.log("Checks: deterministic acceptance score, legacy policy fallback, discontent thresholds, persistent political/economic history.");
} finally {
  await server.close();
}
