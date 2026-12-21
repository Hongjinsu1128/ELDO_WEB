import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const data = await server.ssrLoadModule("/src/core/balance/familyUnits.ts");
  const { ALL_FAMILY_SPECIAL_UNITS, FAMILY_UNIT_BASE_STATS, getFamilyRegionModifiers,
    validateFamilySpecialUnits } = data;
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
  assert.equal(report.length, 20);
  assert.ok(report.every((entry) => Number.isFinite(entry.combatEfficiency) && entry.combatEfficiency > 0));

  const family = report.filter((entry) => entry.unit.familyId.startsWith("house_"));
  const sorted = [...family].sort((a,b) => a.combatEfficiency - b.combatEfficiency);
  const outliers = family.filter((entry) => entry.combatEfficiency > 1.0 || entry.combatEfficiency < .45);
  const rows = report.map(({unit, attackEfficiency, defenseEfficiency, combatEfficiency, maxTerrainEdge, matchup}) =>
    `| ${unit.familyName} / ${unit.unitName} | ${unit.baseClass} | ${unit.costMultiplier.toFixed(2)}x | ${attackEfficiency.toFixed(2)}x | ${defenseEfficiency.toFixed(2)}x | ${combatEfficiency.toFixed(2)}x | ${maxTerrainEdge.toFixed(2)}x |`);
  process.stdout.write([
    "Equal-base-class-cost combat efficiency audit (screening model, not win-rate simulation)",
    "Assumptions: same base-class resource-cost unit; per-unit counts scaled by cost multiplier; average of infantry/cavalry defense; canonical base-class counters; regional passives; S1 terrain rule only.",
    "Excluded from this efficiency model: non-stat utility effects, target-specific siege counters, raid casualty/carry, wall-level interactions, garrison bonuses, food economy and exact resource recipes.",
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
