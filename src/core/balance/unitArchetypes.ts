import type { BuildingType, ResourceAmounts, UnitDefinition, UnitType } from "../types";

/**
 * Canonical base-unit archetypes.
 *
 * This is the source of truth for the five ordinary Travian-style unit classes.
 * Recruitment, movement, family-unit baselines and Combat V2 must adapt these
 * values rather than maintain independent copies. Balance values are unchanged.
 */
export interface UnitArchetypeDefinition {
  readonly id: UnitType;
  readonly role: UnitDefinition["role"];
  readonly counters: readonly UnitType[];
  readonly stats: {
    readonly attack: number;
    readonly infantryDefense: number;
    readonly cavalryDefense: number;
    readonly speed: number;
    readonly carry: number;
    readonly foodUpkeep: number;
  };
  readonly cost: Readonly<Partial<ResourceAmounts>>;
  readonly trainingDurationSeconds: number;
  readonly requiredBuilding: BuildingType;
}

export const BASE_UNIT_ARCHETYPES: Readonly<Record<UnitType, UnitArchetypeDefinition>> = {
  spearman: {
    id: "spearman", role: "infantry", counters: ["cavalry"],
    stats: { attack: 35, infantryDefense: 45, cavalryDefense: 70, speed: 6, carry: 40, foodUpkeep: 1 },
    cost: { wood: 20, iron: 15, food: 15 }, trainingDurationSeconds: 10,
    requiredBuilding: "barracks",
  },
  archer: {
    id: "archer", role: "ranged", counters: ["ram"],
    stats: { attack: 60, infantryDefense: 35, cavalryDefense: 20, speed: 6, carry: 25, foodUpkeep: 1 },
    cost: { wood: 35, iron: 10, food: 15 }, trainingDurationSeconds: 12,
    requiredBuilding: "barracks",
  },
  cavalry: {
    id: "cavalry", role: "cavalry", counters: ["archer", "ram", "catapult"],
    stats: { attack: 95, infantryDefense: 20, cavalryDefense: 45, speed: 14, carry: 80, foodUpkeep: 2 },
    cost: { wood: 40, iron: 40, food: 40, gold: 15 }, trainingDurationSeconds: 30,
    requiredBuilding: "stable",
  },
  ram: {
    id: "ram", role: "siege", counters: [],
    stats: { attack: 30, infantryDefense: 20, cavalryDefense: 20, speed: 4, carry: 0, foodUpkeep: 2 },
    cost: { wood: 120, stone: 80, iron: 60, food: 30, gold: 30 }, trainingDurationSeconds: 60,
    requiredBuilding: "siege_workshop",
  },
  catapult: {
    id: "catapult", role: "siege", counters: [],
    stats: { attack: 55, infantryDefense: 10, cavalryDefense: 10, speed: 3, carry: 0, foodUpkeep: 3 },
    cost: { wood: 160, stone: 120, iron: 100, food: 40, gold: 50 }, trainingDurationSeconds: 80,
    requiredBuilding: "siege_workshop",
  },
};
