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
  readonly movementSpeed: number;
  readonly requiredBuilding: BuildingType;
}

export const BASE_UNIT_ARCHETYPES: Readonly<Record<UnitType, UnitArchetypeDefinition>> = {
  spearman: {
    id: "spearman", role: "infantry", counters: ["cavalry"],
    stats: { attack: 35, infantryDefense: 45, cavalryDefense: 70, speed: 6, carry: 40, foodUpkeep: 1 },
    cost: { wood: 10, iron: 2, food: 2 }, trainingDurationSeconds: 15, movementSpeed: 6,
    requiredBuilding: "barracks",
  },
  archer: {
    id: "archer", role: "ranged", counters: ["ram"],
    stats: { attack: 60, infantryDefense: 35, cavalryDefense: 20, speed: 6, carry: 25, foodUpkeep: 1 },
    cost: { wood: 12, iron: 1, food: 2 }, trainingDurationSeconds: 18, movementSpeed: 6,
    requiredBuilding: "barracks",
  },
  cavalry: {
    id: "cavalry", role: "cavalry", counters: ["archer", "ram", "catapult"],
    stats: { attack: 95, infantryDefense: 20, cavalryDefense: 45, speed: 14, carry: 80, foodUpkeep: 2 },
    cost: { wood: 15, iron: 20, food: 8, gold: 5 }, trainingDurationSeconds: 45, movementSpeed: 14,
    requiredBuilding: "stable",
  },
  ram: {
    id: "ram", role: "siege", counters: [],
    stats: { attack: 30, infantryDefense: 20, cavalryDefense: 20, speed: 4, carry: 0, foodUpkeep: 2 },
    cost: { wood: 80, stone: 30, iron: 25, gold: 10 }, trainingDurationSeconds: 90, movementSpeed: 4,
    requiredBuilding: "siege_workshop",
  },
  catapult: {
    id: "catapult", role: "siege", counters: [],
    stats: { attack: 55, infantryDefense: 10, cavalryDefense: 10, speed: 3, carry: 0, foodUpkeep: 3 },
    cost: { wood: 100, stone: 60, iron: 35, gold: 15 }, trainingDurationSeconds: 120, movementSpeed: 3,
    requiredBuilding: "siege_workshop",
  },
};
