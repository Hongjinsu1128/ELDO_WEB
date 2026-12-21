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

export type HouseSpecialMatchups = Readonly<Record<CombatUnitId, string>>;

const HOUSE_ROLE_DATA: readonly { role: HouseSpecialRole; matchups: HouseSpecialMatchups }[] = [
  { role: "pike_wall", matchups: { spearman:"1.18", archer:"0.92", cavalry:"1.32", ram:"1.04", catapult:"0.92", imperial_guard:"1.08" } },
  { role: "longbow_pressure", matchups: { spearman:"1.16", archer:"1.08", cavalry:"1.22", ram:"1.04", catapult:"1.04", imperial_guard:"1.10" } },
  { role: "shock_lancer", matchups: { spearman:"0.82", archer:"1.28", cavalry:"1.12", ram:"1.20", catapult:"1.24", imperial_guard:"0.96" } },
  { role: "siege_ram", matchups: { spearman:"1.04", archer:"1.04", cavalry:"1.02", ram:"1.18", catapult:"1.12", imperial_guard:"1.06" } },
  { role: "bombard_engine", matchups: { spearman:"1.08", archer:"1.12", cavalry:"1.10", ram:"1.22", catapult:"1.26", imperial_guard:"1.16" } },
  { role: "shield_vanguard", matchups: { spearman:"1.12", archer:"0.94", cavalry:"1.20", ram:"1.06", catapult:"0.94", imperial_guard:"1.14" } },
  { role: "skirmish_archer", matchups: { spearman:"1.10", archer:"1.06", cavalry:"1.28", ram:"1.02", catapult:"1.02", imperial_guard:"1.08" } },
  { role: "raiding_cavalry", matchups: { spearman:"0.84", archer:"1.26", cavalry:"1.10", ram:"1.18", catapult:"1.24", imperial_guard:"0.94" } },
  { role: "breach_guard", matchups: { spearman:"1.16", archer:"0.98", cavalry:"1.24", ram:"1.12", catapult:"1.02", imperial_guard:"1.12" } },
  { role: "field_artillery", matchups: { spearman:"1.12", archer:"1.14", cavalry:"1.16", ram:"1.24", catapult:"1.20", imperial_guard:"1.12" } },
  { role: "mountain_pike", matchups: { spearman:"1.20", archer:"0.90", cavalry:"1.36", ram:"1.02", catapult:"0.90", imperial_guard:"1.10" } },
  { role: "marksman", matchups: { spearman:"1.12", archer:"1.12", cavalry:"1.30", ram:"1.02", catapult:"1.02", imperial_guard:"1.12" } },
  { role: "steppe_horse", matchups: { spearman:"0.80", archer:"1.30", cavalry:"1.14", ram:"1.20", catapult:"1.28", imperial_guard:"0.92" } },
  { role: "siege_sapper", matchups: { spearman:"1.06", archer:"1.06", cavalry:"1.08", ram:"1.28", catapult:"1.18", imperial_guard:"1.10" } },
  { role: "heavy_trebuchet", matchups: { spearman:"1.14", archer:"1.16", cavalry:"1.18", ram:"1.30", catapult:"1.32", imperial_guard:"1.18" } },
  { role: "mobile_guard", matchups: { spearman:"1.14", archer:"1.02", cavalry:"1.24", ram:"1.08", catapult:"1.04", imperial_guard:"1.14" } },
  { role: "volley_hunter", matchups: { spearman:"1.14", archer:"1.10", cavalry:"1.32", ram:"1.04", catapult:"1.04", imperial_guard:"1.12" } },
  { role: "cataphract", matchups: { spearman:"0.88", archer:"1.24", cavalry:"1.18", ram:"1.22", catapult:"1.22", imperial_guard:"1.02" } },
];

export interface HouseSpecialUnitDefinition {
  readonly unitId: string;
  readonly houseId: string;
  /** Tactical counter/terrain class; numerical combat values are always this house's own values. */
  readonly combatClass: CombatUnitId;
  readonly role: HouseSpecialRole;
  readonly matchups: HouseSpecialMatchups;
  readonly stats: HouseSpecialCombatStats;
  readonly training: SpecialUnitTrainingRule;
}

export interface SpecialUnitTrainingRule {
  readonly cost: Readonly<Partial<ResourceAmounts>>;
  readonly durationSeconds: number;
}

/**
 * First-pass balance sheet for the 18 unnamed houses. Every row is explicit:
 * no house inherits another house's numerical stats. Names/lore are intentionally
 * omitted until authored. Combat V2 still owns all shared resolution formulas.
 */
const HOUSE_ROWS: readonly {
  combatClass: CombatUnitId;
  stats: HouseSpecialCombatStats;
  cost: Readonly<Partial<ResourceAmounts>>;
  durationSeconds: number;
}[] = [
  { combatClass: "spearman", stats: { atk:"42", defInf:"58", defCav:"82", spd:"6", carry:"46", food:"1" }, cost:{wood:20,iron:10,food:4,gold:4}, durationSeconds:28 },
  { combatClass: "archer", stats: { atk:"76", defInf:"38", defCav:"24", spd:"7", carry:"30", food:"1" }, cost:{wood:24,iron:8,food:4,gold:5}, durationSeconds:32 },
  { combatClass: "cavalry", stats: { atk:"112", defInf:"28", defCav:"58", spd:"16", carry:"96", food:"3" }, cost:{wood:34,iron:28,food:12,gold:12}, durationSeconds:66 },
  { combatClass: "ram", stats: { atk:"38", defInf:"26", defCav:"25", spd:"5", carry:"0", food:"2" }, cost:{wood:96,stone:44,iron:32,food:3,gold:22}, durationSeconds:126 },
  { combatClass: "catapult", stats: { atk:"68", defInf:"14", defCav:"13", spd:"3", carry:"0", food:"3" }, cost:{wood:128,stone:76,iron:48,food:4,gold:32}, durationSeconds:188 },
  { combatClass: "spearman", stats: { atk:"48", defInf:"64", defCav:"72", spd:"5", carry:"38", food:"2" }, cost:{wood:23,iron:13,food:5,gold:5}, durationSeconds:34 },
  { combatClass: "archer", stats: { atk:"84", defInf:"32", defCav:"30", spd:"8", carry:"34", food:"1" }, cost:{wood:27,iron:9,food:4,gold:6}, durationSeconds:38 },
  { combatClass: "cavalry", stats: { atk:"104", defInf:"34", defCav:"66", spd:"13", carry:"72", food:"3" }, cost:{wood:36,iron:30,food:13,gold:13}, durationSeconds:72 },
  { combatClass: "ram", stats: { atk:"46", defInf:"32", defCav:"28", spd:"4", carry:"0", food:"2" }, cost:{wood:104,stone:48,iron:36,food:3,gold:24}, durationSeconds:134 },
  { combatClass: "catapult", stats: { atk:"74", defInf:"18", defCav:"16", spd:"4", carry:"0", food:"3" }, cost:{wood:136,stone:82,iron:52,food:4,gold:34}, durationSeconds:196 },
  { combatClass: "spearman", stats: { atk:"36", defInf:"72", defCav:"94", spd:"4", carry:"32", food:"2" }, cost:{wood:26,iron:15,food:6,gold:6}, durationSeconds:40 },
  { combatClass: "archer", stats: { atk:"92", defInf:"28", defCav:"18", spd:"6", carry:"22", food:"1" }, cost:{wood:30,iron:10,food:5,gold:7}, durationSeconds:44 },
  { combatClass: "cavalry", stats: { atk:"126", defInf:"22", defCav:"48", spd:"18", carry:"110", food:"4" }, cost:{wood:40,iron:34,food:15,gold:15}, durationSeconds:78 },
  { combatClass: "ram", stats: { atk:"32", defInf:"38", defCav:"36", spd:"3", carry:"0", food:"2" }, cost:{wood:112,stone:52,iron:40,food:4,gold:26}, durationSeconds:142 },
  { combatClass: "catapult", stats: { atk:"88", defInf:"12", defCav:"10", spd:"2", carry:"0", food:"4" }, cost:{wood:144,stone:88,iron:58,food:5,gold:36}, durationSeconds:204 },
  { combatClass: "spearman", stats: { atk:"54", defInf:"52", defCav:"78", spd:"7", carry:"58", food:"1" }, cost:{wood:29,iron:17,food:6,gold:7}, durationSeconds:46 },
  { combatClass: "archer", stats: { atk:"70", defInf:"46", defCav:"36", spd:"9", carry:"42", food:"2" }, cost:{wood:33,iron:12,food:6,gold:8}, durationSeconds:50 },
  { combatClass: "cavalry", stats: { atk:"118", defInf:"40", defCav:"74", spd:"15", carry:"88", food:"3" }, cost:{wood:44,iron:38,food:16,gold:17}, durationSeconds:84 },
];

export const HOUSE_SPECIAL_UNIT_DEFINITIONS: readonly HouseSpecialUnitDefinition[] = HOUSE_ROWS.map((row, index) => ({
  unitId: `house_special_${String(index + 1).padStart(2, "0")}`,
  houseId: `house_${String(index + 1).padStart(2, "0")}`,
  combatClass: FAMILY_SPECIAL_UNITS[index].baseClass,
  role: HOUSE_ROLE_DATA[index].role,
  // House identity no longer bypasses the shared base-class counter matrix.
  matchups: { spearman: "1", archer: "1", cavalry: "1", ram: "1", catapult: "1", imperial_guard: "1" },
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
    durationSeconds: Math.ceil(row.durationSeconds * FAMILY_SPECIAL_UNITS[index].trainingTimeMultiplier),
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

/** Family S2 removes only the canonical anti-cavalry counter against this unit. */
export function ignoresCavalryCounter(unitId: string): boolean {
  return FAMILY_SPECIAL_UNITS.some((unit) => unit.unitId === unitId
    && unit.specialRule?.code === "S2"
    && unit.specialRule.kind === "remove_cavalry_counter");
}

export function getSpecialUnitMatchupModifier(unitId: string, target: CombatUnitId): string {
  void target;
  return getHouseSpecialUnitDefinition(unitId) ? "1" : "1";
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
    durationSeconds: Math.ceil(90 * imperial.trainingTimeMultiplier),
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
