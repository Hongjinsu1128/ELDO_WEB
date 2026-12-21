import type { CombatUnitId } from "./combatV2/types";
import type { ResourceAmounts } from "./types";

export interface HouseSpecialCombatStats {
  readonly atk: string;
  readonly defInf: string;
  readonly defCav: string;
  readonly spd: string;
  readonly carry: string;
  readonly food: string;
}

export interface HouseSpecialUnitDefinition {
  readonly unitId: string;
  readonly houseId: string;
  /** Tactical counter/terrain class; numerical combat values are always this house's own values. */
  readonly combatClass: CombatUnitId;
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
  combatClass: row.combatClass,
  stats: row.stats,
  training: { cost: row.cost, durationSeconds: row.durationSeconds },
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
  const imperialMatch = /^imperial_guard_(\d{2})$/.exec(unitId);
  if (imperialMatch) {
    const index = Number(imperialMatch[1]);
    return index >= 1 && index <= 99 ? "imperial_guard" : null;
  }
  return null;
}

export function getSpecialUnitMovementSpeed(unitId: string): number | null {
  return getHouseSpecialUnitDefinition(unitId) ? Number(getHouseSpecialUnitDefinition(unitId)!.stats.spd) : null;
}

export function getSpecialUnitFoodUpkeep(unitId: string): number | null {
  return getHouseSpecialUnitDefinition(unitId) ? Number(getHouseSpecialUnitDefinition(unitId)!.stats.food) : null;
}

export function getSpecialUnitTrainingRule(unitId: string): SpecialUnitTrainingRule | null {
  const house = getHouseSpecialUnitDefinition(unitId);
  if (house) return house.training;
  if (/^imperial_guard_(\d{2})$/.test(unitId)) {
    return { cost: { wood: 40, stone: 20, iron: 35, food: 8, gold: 25 }, durationSeconds: 90 };
  }
  return null;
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
