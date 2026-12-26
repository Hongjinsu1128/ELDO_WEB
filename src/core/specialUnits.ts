import type { CombatUnitId } from "./combatV2/types";
import { FAMILY_SPECIAL_UNITS, getFamilySpecialUnit } from "./balance/familyUnits";
import type { ResourceAmounts } from "./types";

export interface HouseSpecialCombatStats {
  readonly atk: string;
  readonly defInf: string;
  readonly defCav: string;
  readonly spd: string;
  readonly carry: string;
  readonly food: string;
}

export type HouseSpecialRole =
  | "pike_wall" | "longbow_pressure" | "shock_lancer" | "siege_ram" | "bombard_engine"
  | "shield_vanguard" | "skirmish_archer" | "raiding_cavalry" | "breach_guard" | "field_artillery"
  | "mountain_pike" | "marksman" | "steppe_horse" | "siege_sapper" | "heavy_trebuchet"
  | "mobile_guard" | "volley_hunter" | "cataphract";

const HOUSE_SPECIAL_ROLES: readonly HouseSpecialRole[] = [
  "pike_wall", "longbow_pressure", "shock_lancer", "siege_ram", "bombard_engine",
  "shield_vanguard", "skirmish_archer", "raiding_cavalry", "breach_guard", "field_artillery",
  "mountain_pike", "marksman", "steppe_horse", "siege_sapper", "heavy_trebuchet",
  "mobile_guard", "volley_hunter", "cataphract",
];

export interface HouseSpecialUnitDefinition {
  readonly unitId: string;
  readonly houseId: string;
  /** Tactical class used by the shared counter/terrain rules. */
  readonly combatClass: CombatUnitId;
  readonly role: HouseSpecialRole;
  readonly stats: HouseSpecialCombatStats;
  readonly training: SpecialUnitTrainingRule;
}

export interface SpecialUnitTrainingRule {
  readonly cost: Readonly<Partial<ResourceAmounts>>;
  readonly durationSeconds: number;
}

/**
 * First-pass recruitment recipes for the 18 houses. Combat stats and tactical
 * classes come exclusively from familyUnits.ts; this table owns training recipes only.
 */
const HOUSE_ROWS: readonly {
  cost: Readonly<Partial<ResourceAmounts>>;
  durationSeconds: number;
}[] = [
  { cost:{wood:20,iron:10,food:4,gold:4}, durationSeconds:28 },
  { cost:{wood:24,iron:8,food:4,gold:5}, durationSeconds:32 },
  { cost:{wood:34,iron:28,food:12,gold:12}, durationSeconds:66 },
  { cost:{wood:96,stone:44,iron:32,food:3,gold:22}, durationSeconds:126 },
  { cost:{wood:128,stone:76,iron:48,food:4,gold:32}, durationSeconds:188 },
  { cost:{wood:23,iron:13,food:5,gold:5}, durationSeconds:34 },
  { cost:{wood:27,iron:9,food:4,gold:6}, durationSeconds:38 },
  { cost:{wood:36,iron:30,food:13,gold:13}, durationSeconds:72 },
  { cost:{wood:104,stone:48,iron:36,food:3,gold:24}, durationSeconds:134 },
  { cost:{wood:136,stone:82,iron:52,food:4,gold:34}, durationSeconds:196 },
  { cost:{wood:26,iron:15,food:6,gold:6}, durationSeconds:40 },
  { cost:{wood:30,iron:10,food:5,gold:7}, durationSeconds:44 },
  { cost:{wood:40,iron:34,food:15,gold:15}, durationSeconds:78 },
  { cost:{wood:112,stone:52,iron:40,food:4,gold:26}, durationSeconds:142 },
  { cost:{wood:144,stone:88,iron:58,food:5,gold:36}, durationSeconds:204 },
  { cost:{wood:29,iron:17,food:6,gold:7}, durationSeconds:46 },
  { cost:{wood:33,iron:12,food:6,gold:8}, durationSeconds:50 },
  { cost:{wood:44,iron:38,food:16,gold:17}, durationSeconds:84 },
];

export const HOUSE_SPECIAL_UNIT_DEFINITIONS: readonly HouseSpecialUnitDefinition[] = HOUSE_ROWS.map((row, index) => ({
  unitId: `house_special_${String(index + 1).padStart(2, "0")}`,
  houseId: `house_${String(index + 1).padStart(2, "0")}`,
  combatClass: FAMILY_SPECIAL_UNITS[index].baseClass,
  role: HOUSE_SPECIAL_ROLES[index],
  stats: {
    atk: String(FAMILY_SPECIAL_UNITS[index].stats.attack),
    defInf: String(FAMILY_SPECIAL_UNITS[index].stats.infantryDefense),
    defCav: String(FAMILY_SPECIAL_UNITS[index].stats.cavalryDefense),
    spd: String(FAMILY_SPECIAL_UNITS[index].stats.speed),
    carry: String(FAMILY_SPECIAL_UNITS[index].stats.carry),
    food: String(FAMILY_SPECIAL_UNITS[index].stats.foodUpkeep),
  },
  training: {
    cost: Object.fromEntries(Object.entries(row.cost).map(([resource, amount]) =>
      [resource, Math.ceil(amount * FAMILY_SPECIAL_UNITS[index].costMultiplier)])),
    durationSeconds: Math.ceil(row.durationSeconds * FAMILY_SPECIAL_UNITS[index].trainingTimeMultiplier * 2 / 3),
  },
}));

const HOUSE_BY_UNIT_ID = new Map(HOUSE_SPECIAL_UNIT_DEFINITIONS.map((definition) => [definition.unitId, definition]));

export function getHouseSpecialUnitDefinition(unitId: string): HouseSpecialUnitDefinition | null {
  return HOUSE_BY_UNIT_ID.get(unitId) ?? null;
}

/** Returns the tactical class used only for shared counter/terrain rules. */
export function getSpecialUnitCombatProfile(unitId: string): CombatUnitId | null {
  if (unitId === "imperial_guard") return "imperial_guard";
  const house = getHouseSpecialUnitDefinition(unitId);
  if (house) return house.combatClass;
  const imperial = getFamilySpecialUnit(unitId);
  if (imperial) return imperial.baseClass;
  const imperialMatch = /^imperial_guard_(\d{2})$/.exec(unitId);
  if (imperialMatch) {
    const index = Number(imperialMatch[1]);
    return index >= 1 && index <= 99 ? "imperial_guard" : null;
  }
  return null;
}

export function getSpecialUnitCombatStats(unitId: string): HouseSpecialCombatStats | null {
  const house = getHouseSpecialUnitDefinition(unitId);
  if (house) return house.stats;
  const family = getFamilySpecialUnit(unitId);
  return family ? {
    atk: String(family.stats.attack),
    defInf: String(family.stats.infantryDefense),
    defCav: String(family.stats.cavalryDefense),
    spd: String(family.stats.speed),
    carry: String(family.stats.carry),
    food: String(family.stats.foodUpkeep),
  } : null;
}

export function getSpecialUnitMovementSpeed(unitId: string): number | null {
  const house = getHouseSpecialUnitDefinition(unitId);
  if (house) return Number(house.stats.spd);
  return getFamilySpecialUnit(unitId)?.stats.speed ?? null;
}

/** S7: only the named special unit ignores the configured snow movement penalty. */
export function ignoresTerrainMovementPenalty(unitId: string, terrain: "snow"): boolean {
  const rule = FAMILY_SPECIAL_UNITS.find((unit) => unit.unitId === unitId)?.specialRule;
  return rule?.code === "S7"
    && rule.kind === "ignore_terrain_movement_penalty"
    && rule.terrain === terrain;
}

export function getSpecialUnitFoodUpkeep(unitId: string): number | null {
  const house = getHouseSpecialUnitDefinition(unitId);
  if (house) return Number(house.stats.food);
  return getFamilySpecialUnit(unitId)?.stats.foodUpkeep ?? null;
}

/** S5: additional gold upkeep is charged per unit per game hour. */
export function getSpecialUnitGoldUpkeep(unitId: string): number {
  const rule = FAMILY_SPECIAL_UNITS.find((unit) => unit.unitId === unitId)?.specialRule;
  return rule?.code === "S5" && rule.kind === "gold_upkeep_per_hour" ? rule.amount : 0;
}

export function getSpecialUnitTrainingRule(unitId: string): SpecialUnitTrainingRule | null {
  const house = getHouseSpecialUnitDefinition(unitId);
  if (house) return house.training;
  const imperial = getFamilySpecialUnit(unitId);
  if (!imperial || !imperial.familyId.startsWith("imperial_")) return null;
  const multiplier = imperial.costMultiplier;
  const baseCost = { wood: 40, stone: 20, iron: 35, food: 8, gold: 25 };
  return {
    cost: Object.fromEntries(Object.entries(baseCost).map(([resource, amount]) =>
      [resource, Math.ceil(amount * multiplier)])),
    durationSeconds: Math.ceil(90 * imperial.trainingTimeMultiplier * 2 / 3),
  };
}

export function countGarrisonByCombatProfile(
  garrison: Readonly<Partial<Record<string, number>>>, profile: CombatUnitId,
): number {
  return Object.entries(garrison).reduce((total, [unitId, quantity]) => {
    const mapped = getSpecialUnitCombatProfile(unitId) ?? (isBaseCombatUnit(unitId) ? unitId : null);
    return total + (mapped === profile ? quantity ?? 0 : 0);
  }, 0);
}

function isBaseCombatUnit(unitId: string): unitId is CombatUnitId {
  return ["spearman", "archer", "cavalry", "ram", "catapult", "imperial_guard"].includes(unitId);
}
