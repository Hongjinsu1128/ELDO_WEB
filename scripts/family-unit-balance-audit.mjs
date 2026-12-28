import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const data = await server.ssrLoadModule("/src/core/balance/familyUnits.ts");
  const { ALL_FAMILY_SPECIAL_UNITS, FAMILY_UNIT_BASE_STATS, getFamilyRegionModifiers,
    validateFamilySpecialUnits } = data;
  const { BASE_UNIT_ARCHETYPES } = await server.ssrLoadModule("/src/core/balance/unitArchetypes.ts");
  const { COMBAT_PARAMETER_MANIFEST } = await server.ssrLoadModule("/src/core/combatV2/parameters.ts");
  const { UNIT_QUEUE_RULES } = await server.ssrLoadModule("/src/core/queues.ts");
  const { UNIT_MOVEMENT_SPEED } = await server.ssrLoadModule("/src/core/march.ts");
  const { UNIT_DEFINITIONS } = await server.ssrLoadModule("/src/core/constants.ts");

  // Every base-unit consumer must adapt one canonical archetype. This prevents
  // recruitment, travel, family baselines and combat from silently drifting.
  for (const [unitId, archetype] of Object.entries(BASE_UNIT_ARCHETYPES)) {
    assert.equal(archetype.id, unitId, `archetype key and id must match for ${unitId}`);
    assert.ok(archetype.stats.attack > 0 && archetype.stats.infantryDefense > 0
      && archetype.stats.cavalryDefense > 0 && archetype.stats.speed > 0,
    `combat stats and movement speed must be positive for ${unitId}`);
    assert.ok(archetype.stats.carry >= 0 && archetype.stats.foodUpkeep >= 0,
      `carry and food upkeep cannot be negative for ${unitId}`);
    assert.ok(archetype.trainingDurationSeconds > 0,
      `training duration must be positive for ${unitId}`);
    assert.ok(Object.values(archetype.cost).every((amount) => Number.isFinite(amount) && amount > 0),
      `all configured recruitment costs must be positive for ${unitId}`);
    assert.ok(archetype.counters.every((target) => target in BASE_UNIT_ARCHETYPES),
      `all counter targets must be canonical unit classes for ${unitId}`);
    assert.ok(archetype.counters.every((target, index) => archetype.counters.indexOf(target) === index),
      `counter targets must be unique for ${unitId}`);
    assert.deepEqual(FAMILY_UNIT_BASE_STATS[unitId], archetype.stats,
      `family baseline must match the canonical ${unitId} archetype`);
    assert.deepEqual(COMBAT_PARAMETER_MANIFEST.units[unitId], {
      atk: String(archetype.stats.attack), defInf: String(archetype.stats.infantryDefense),
      defCav: String(archetype.stats.cavalryDefense), spd: String(archetype.stats.speed),
      carry: String(archetype.stats.carry), food: String(archetype.stats.foodUpkeep),
    }, `Combat V2 must use canonical ${unitId} combat stats`);
    assert.deepEqual(UNIT_QUEUE_RULES[unitId], {
      cost: archetype.cost, durationSeconds: archetype.trainingDurationSeconds,
    }, `recruitment must use canonical ${unitId} cost and training duration`);
    assert.equal(UNIT_MOVEMENT_SPEED[unitId], archetype.stats.speed,
      `marching must use canonical ${unitId} movement speed`);
    assert.equal(UNIT_DEFINITIONS[unitId].role, archetype.role,
      `unit catalogue must use canonical ${unitId} role`);
    assert.deepEqual(UNIT_DEFINITIONS[unitId].counters, [...archetype.counters],
      `unit catalogue must use canonical ${unitId} counters`);
  }
  const classIds = ["spearman", "archer", "cavalry", "ram", "catapult"];
  const counters = {
    spearman: { spearman:1, archer:1, cavalry:1.35, ram:1, catapult:1 },
    archer: { spearman:1.30, archer:1, cavalry:1, ram:1.25, catapult:1 },
    cavalry: { spearman:1, archer:1.35, cavalry:1, ram:1.50, catapult:1.50 },
    ram: { spearman:.60, archer:.60, cavalry:.60, ram:.60, catapult:.60 },
    catapult: { spearman:1.20, archer:1, cavalry:1, ram:1, catapult:1 },
  };
  const terrain = {
    plains: { cavalry:1.12, archer:1, defense:1 },
    highland: { cavalry:.88, archer:1, defense:1.12 },
    forest: { cavalry:1, archer:1.10, defense:1 },
    snow: { cavalry:1, archer:1, defense:1.10 },
  };
  const q = (n) => Math.round(n * 1_000_000);
  const attack = (unit, targetClass, ground) => {
    const region = getFamilyRegionModifiers(unit.region, unit.baseClass);
    const regionAttack = region.attack ?? 1;
    const terrainAttack = unit.baseClass === "cavalry" ? ground.cavalry
      : unit.baseClass === "archer" ? ground.archer : 1;
    const specialTerrain = unit.specialRule?.code === "S1"
      && unit.specialRule.stat === "attack"
      && unit.specialRule.terrain === Object.keys(terrain).find((key) => terrain[key] === ground)
      ? unit.specialRule.multiplier : 1;
    return unit.stats.attack * counters[unit.baseClass][targetClass]
      * terrainAttack * regionAttack * specialTerrain;
  };
  const defense = (unit, attackingClass, ground) => {
    const region = getFamilyRegionModifiers(unit.region, unit.baseClass);
    const value = attackingClass === "cavalry"
      ? unit.stats.cavalryDefense : unit.stats.infantryDefense;
    const regionDefense = attackingClass === "cavalry"
      ? region.cavalryDefense ?? 1 : region.infantryDefense ?? 1;
    const specialTerrain = unit.specialRule?.code === "S1"
      && unit.specialRule.stat === "defense"
      && unit.specialRule.terrain === Object.keys(terrain).find((key) => terrain[key] === ground)
      ? unit.specialRule.multiplier : 1;
    return value * regionDefense * specialTerrain * ground.defense;
  };
  const baseline = (classId) => ({
    unitId: classId, familyName: "기본 병종", baseClass: classId,
    stats: FAMILY_UNIT_BASE_STATS[classId], costMultiplier: 1, region: classId === "spearman" ? "north" : "east",
    specialRule: null,
  });
  for (const unit of ALL_FAMILY_SPECIAL_UNITS) {
    assert.notEqual(unit.specialRule?.code, "S2",
      `special unit ${unit.unitId} must not bypass the shared matchup matrix`);
  }

  const report = [];
  for (const unit of ALL_FAMILY_SPECIAL_UNITS) {
    const base = baseline(unit.baseClass);
    const cost = unit.costMultiplier;
    const attackEfficiency = unit.stats.attack / base.stats.attack / cost;
    const defenseEfficiency = ((unit.stats.infantryDefense + unit.stats.cavalryDefense)
      / (base.stats.infantryDefense + base.stats.cavalryDefense)) / cost;
    const combatEfficiency = Math.sqrt(attackEfficiency * defenseEfficiency);
    const maxTerrainEdge = Math.max(...Object.entries(terrain).map(([name, ground]) => {
      const region = getFamilyRegionModifiers(unit.region, unit.baseClass);
      const special = unit.specialRule?.code === "S1" && unit.specialRule.stat === "attack"
        && unit.specialRule.terrain === name ? unit.specialRule.multiplier : 1;
      const baseSpecial = base.specialRule?.code === "S1" ? base.specialRule.multiplier : 1;
      return (unit.stats.attack * (region.attack ?? 1) * special * ground[unit.baseClass] || unit.stats.attack)
        / (base.stats.attack * (ground[unit.baseClass] || 1) * baseSpecial) / cost;
    }));
    const matchup = {};
    for (const target of classIds) {
      matchup[target] = Number((attack(unit, target, terrain.plains) / cost).toFixed(3));
    }
    report.push({ unit, attackEfficiency, defenseEfficiency, combatEfficiency, maxTerrainEdge, matchup });
  }
  assert.deepEqual(validateFamilySpecialUnits(), [], "static family unit constraints must pass");
  assert.equal(report.length, 22, "all 18 house and 4 imperial special units must be audited");
  assert.ok(report.every((entry) => Number.isFinite(entry.combatEfficiency) && entry.combatEfficiency > 0));

  const family = report.filter((entry) => entry.unit.familyId.startsWith("house_"));
  const sorted = [...family].sort((a,b) => a.combatEfficiency - b.combatEfficiency);
  const outliers = family.filter((entry) => entry.combatEfficiency > 1.0 || entry.combatEfficiency < .45);
  const rows = report.map(({unit, attackEfficiency, defenseEfficiency, combatEfficiency, maxTerrainEdge, matchup}) =>
    `| ${unit.familyName} / ${unit.unitName} | ${unit.baseClass} | ${unit.costMultiplier.toFixed(2)}x | ${attackEfficiency.toFixed(2)}x | ${defenseEfficiency.toFixed(2)}x | ${combatEfficiency.toFixed(2)}x | ${maxTerrainEdge.toFixed(2)}x |`);
  process.stdout.write([
    "Equal-base-class-cost combat efficiency audit (screening model, not win-rate simulation)",
    "Assumptions: same base-class resource-cost unit; per-unit counts scaled by cost multiplier; average of infantry/cavalry defense; canonical base-class counters; regional passives; S1 terrain rule only.",
    "Excluded from this efficiency model: non-stat utility effects, raid casualty/carry, wall-level interactions, garrison bonuses, food economy and exact resource recipes.",
    `Family combat-efficiency index range: ${sorted[0].combatEfficiency.toFixed(3)}x–${sorted.at(-1).combatEfficiency.toFixed(3)}x.`,
    `Family rows outside screening band 0.45x–1.00x: ${outliers.length}.`,
    "",
    "| 병종 | 기본 계열 | 비용 | 공격 효율 | 방어 효율 | 종합 효율 | 최고 지형 공격 효율 |",
    "|---|---|---:|---:|---:|---:|---:|",
    ...rows,
    "",
    "The index is a triage metric only. Do not interpret it as a win probability or final balance approval.",
  ].join("\n") + "\n");
} finally {
  await server.close();
}
