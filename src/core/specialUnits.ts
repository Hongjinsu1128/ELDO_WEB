import type { CombatUnitId } from "./combatV2/types";
import type { ResourceAmounts } from "./types";

/**
 * House legacies have stable IDs but no authored lore/stat sheet yet. Until
 * individual house identities are approved, their two-digit suffix selects a
 * deterministic combat archetype. This gives each unlock a real battlefield
 * role without inventing house names or changing the shared Combat V2 rules.
 */
const HOUSE_ARCHETYPES: readonly CombatUnitId[] = [
  "spearman", "archer", "cavalry", "ram", "catapult",
];

export interface SpecialUnitTrainingRule {
  readonly cost: Readonly<Partial<ResourceAmounts>>;
  readonly durationSeconds: number;
}

const TRAINING_RULES: Readonly<Record<CombatUnitId, SpecialUnitTrainingRule>> = {
  spearman: { cost: { wood: 18, iron: 8, food: 4, gold: 3 }, durationSeconds: 24 },
  archer: { cost: { wood: 22, iron: 6, food: 4, gold: 4 }, durationSeconds: 30 },
  cavalry: { cost: { wood: 30, iron: 25, food: 10, gold: 10 }, durationSeconds: 60 },
  ram: { cost: { wood: 90, stone: 40, iron: 30, food: 3, gold: 20 }, durationSeconds: 120 },
  catapult: { cost: { wood: 120, stone: 70, iron: 45, food: 4, gold: 30 }, durationSeconds: 180 },
  imperial_guard: { cost: { wood: 40, stone: 20, iron: 35, food: 8, gold: 25 }, durationSeconds: 90 },
};

/** Maps a persistent special-unit key to its shared Combat V2 profile. */
export function getSpecialUnitCombatProfile(unitId: string): CombatUnitId | null {
  if (unitId === "imperial_guard") return "imperial_guard";
  const houseMatch = /^house_special_(\d{2})$/.exec(unitId);
  if (houseMatch) {
    const index = Number(houseMatch[1]);
    if (index < 1 || index > 18) return null;
    return HOUSE_ARCHETYPES[(index - 1) % HOUSE_ARCHETYPES.length];
  }
  const imperialMatch = /^imperial_guard_(\d{2})$/.exec(unitId);
  if (imperialMatch) {
    const index = Number(imperialMatch[1]);
    return index >= 1 && index <= 99 ? "imperial_guard" : null;
  }
  return null;
}

/** Returns differentiated, centralized cost/time for a legacy special unit. */
export function getSpecialUnitTrainingRule(unitId: string): SpecialUnitTrainingRule | null {
  const profile = getSpecialUnitCombatProfile(unitId);
  if (!profile || unitId === "imperial_guard") return null;
  if (!unitId.startsWith("house_special_") && !unitId.startsWith("imperial_guard_")) return null;
  return TRAINING_RULES[profile];
}

/** Counts a garrison by Combat V2 role, retaining the original persisted keys. */
export function countGarrisonByCombatProfile(garrison: Readonly<Partial<Record<string, number>>>, profile: CombatUnitId): number {
  return Object.entries(garrison).reduce((total, [unitId, quantity]) => {
    const mapped = getSpecialUnitCombatProfile(unitId) ?? (isBaseCombatUnit(unitId) ? unitId : null);
    return total + (mapped === profile ? quantity ?? 0 : 0);
  }, 0);
}

function isBaseCombatUnit(unitId: string): unitId is CombatUnitId {
  return ["spearman", "archer", "cavalry", "ram", "catapult", "imperial_guard"].includes(unitId);
}
