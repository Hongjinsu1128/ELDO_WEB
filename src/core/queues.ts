import { BUILDING_DEFINITIONS, HOUSE_LEGACY_DEFINITIONS } from "./constants";
import { getImperialSpecialUnitForLegacyId } from "./balance/familyUnits";
import { getSpecialUnitTrainingRule } from "./specialUnits";
import { CAMPAIGN_BALANCE } from "./balance/campaignBalance";
import { BASE_UNIT_ARCHETYPES } from "./balance/unitArchetypes";
import type { BuildingType, ResourceAmounts, UnitType } from "./types";
import type {
  BuildingQueueEntry,
  FactionGameState,
  GameState,
  UnitQueueEntry,
} from "./storage";

export type QueueResourceCost = Partial<ResourceAmounts>;
export interface QueueItemDefinition {
  cost: QueueResourceCost;
  durationSeconds: number;
}

/** D8: one active construction per settlement. Schema v3 exposes only the capital queue. */
export const BUILDING_QUEUE_SLOTS_PER_SETTLEMENT = 1;

/**
 * Provisional balance table: the setting book specifies the queue mechanics,
 * but does not yet define numerical prices or training/building durations.
 * Keep every value centralized here for later balancing.
 */
/** Unity campaign work-hours mapped to the web clock: one work hour = 60 game seconds at 1x. */
export const CAMPAIGN_WORK_HOUR_GAME_SECONDS = CAMPAIGN_BALANCE.construction.secondsPerWorkHour;
export const BUILDING_WORK_HOURS_BY_LEVEL = CAMPAIGN_BALANCE.construction.workHours;

export function getBuildingConstructionDurationSeconds(targetLevel: number): number {
  assertPositiveInteger(targetLevel, "Building target level");
  const hours = BUILDING_WORK_HOURS_BY_LEVEL[Math.min(targetLevel, BUILDING_WORK_HOURS_BY_LEVEL.length) - 1];
  return hours * CAMPAIGN_WORK_HOUR_GAME_SECONDS;
}

const BASE_BUILDING_COSTS: Record<BuildingType, QueueResourceCost> = {
  lumber_mill: { wood: 40 , stone: 10  },
  quarry: { wood: 35 , stone: 15  },
  iron_mine: { wood: 50 , stone: 20  },
  farm: { wood: 30 , stone: 10  },
  trading_post: { wood: 60 , stone: 25  },
  warehouse: { wood: 80 , stone: 60  },
  granary: { wood: 60 , stone: 40  },
  barracks: { wood: 100 , stone: 60  },
  stable: { wood: 120 , stone: 50 , gold: 20  },
  siege_workshop: { wood: 140 , stone: 100 , iron: 30  },
  wall: { stone: 80 , iron: 10  },
  legacy_hall: { wood: 100 , stone: 100 , gold: 50  },
};

/** Shared geometric building cost curve. */
export function getBuildingConstructionCost(buildingType: BuildingType, targetLevel: number): QueueResourceCost {
  assertPositiveInteger(targetLevel, "Building target level");
  const multiplier = CAMPAIGN_BALANCE.construction.costGrowth ** (targetLevel - 1);
  return Object.fromEntries(Object.entries(BASE_BUILDING_COSTS[buildingType]).map(
    ([resource, amount]) => [resource, Math.ceil(amount * multiplier)],
  )) as QueueResourceCost;
}

export const BUILDING_QUEUE_RULES = Object.fromEntries(
  Object.keys(BASE_BUILDING_COSTS).map((buildingType) => [buildingType, (targetLevel: number) => ({
    cost: getBuildingConstructionCost(buildingType as BuildingType, targetLevel),
    durationSeconds: getBuildingConstructionDurationSeconds(targetLevel),
  })]),
) as Record<BuildingType, (targetLevel: number) => QueueItemDefinition>;

export const UNIT_QUEUE_RULES: Record<UnitType, QueueItemDefinition> = Object.fromEntries(
  Object.entries(BASE_UNIT_ARCHETYPES).map(([unitId, unit]) => [unitId, {
    cost: unit.cost, durationSeconds: unit.trainingDurationSeconds,
  }]),
) as Record<UnitType, QueueItemDefinition>;

export interface QueueCompletion {
  factionId: string;
  settlementId?: string;
  completedBuildings: BuildingQueueEntry[];
  completedUnits: UnitQueueEntry[];
}

export interface QueueTickResult {
  state: GameState;
  completions: QueueCompletion[];
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive safe integer.`);
  }
}

function canAfford(resources: ResourceAmounts, cost: QueueResourceCost): boolean {
  return Object.entries(cost).every(([resource, amount]) =>
    resources[resource as keyof ResourceAmounts] >= (amount ?? 0));
}

function deductCost(resources: ResourceAmounts, cost: QueueResourceCost): ResourceAmounts {
  const next = { ...resources };
  for (const [resource, amount] of Object.entries(cost)) {
    const key = resource as keyof ResourceAmounts;
    next[key] -= amount ?? 0;
  }
  return next;
}

function hasHouseUnitUnlock(faction: FactionGameState, unitId: string): boolean {
  const house = HOUSE_LEGACY_DEFINITIONS.find((legacy) => legacy.specialUnitId === unitId);
  return house !== undefined && (faction.legacyProgress.houseLegacyLevels[house.id] ?? 0) > 0;
}

function hasImperialUnitUnlock(faction: FactionGameState, unitId: string): boolean {
  return faction.legacyProgress.imperialLegacyIds.some((legacyId) =>
    getImperialSpecialUnitForLegacyId(legacyId)?.unitId === unitId);
}

function unitBuildingRequirement(unitType: string): BuildingType {
  if (Object.prototype.hasOwnProperty.call(BASE_UNIT_ARCHETYPES, unitType)) {
    return BASE_UNIT_ARCHETYPES[unitType as UnitType].requiredBuilding;
  }
  if (unitType.startsWith("house_special_") || unitType.startsWith("imperial_guard_") || unitType.startsWith("imperial_")) return "legacy_hall";
  return "barracks";
}

function resolveSettlementTarget(state: GameState, factionId: string, settlementId?: string) {
  const settlement = settlementId === undefined
    ? state.territories.find((territory) => territory.ownerFactionId === factionId && territory.kind === "capital")
    : state.territories.find((territory) => territory.id === settlementId);
  if (!settlement) throw new Error(settlementId ? `Unknown settlement: ${settlementId}.` : "Faction has no capital settlement.");
  if (settlement.ownerFactionId !== factionId) throw new Error("Settlement is not owned by this faction.");
  if (!settlement.economyState || !settlement.combatState) {
    throw new Error("Settlement-local economy is not initialized; this legacy state must be restarted for the schema-v4 runtime.");
  }
  return settlement;
}

/** Enqueues and immediately pays for one building level. */
export function enqueueBuilding(
  state: GameState,
  factionId: string,
  buildingType: BuildingType,
  queueId: string,
  settlementId?: string,
): GameState {
  const settlement = resolveSettlementTarget(state, factionId, settlementId);
  if (!queueId.trim()) throw new Error("Queue entry ID must not be empty.");
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  const local = settlement.economyState!;
  const localBuildings = settlement.combatState!.localBuildings;
  if (local.buildingQueue.length >= BUILDING_QUEUE_SLOTS_PER_SETTLEMENT) {
    throw new Error("This settlement already has an active building construction.");
  }
  const currentLevel = localBuildings[buildingType] ?? 0;
  const alreadyQueued = local.buildingQueue.filter((entry) => entry.buildingType === buildingType).length;
  const targetLevel = currentLevel + alreadyQueued + 1;
  const definition = BUILDING_DEFINITIONS[buildingType];
  if (!definition) throw new Error(`Unknown building: ${buildingType}.`);
  const rule = BUILDING_QUEUE_RULES[buildingType](targetLevel);
  if (!canAfford(local.resources, rule.cost)) throw new Error("Insufficient settlement resources for building.");
  if (state.territories.some((territory) => territory.economyState
    && [...territory.economyState.buildingQueue, ...territory.economyState.unitQueue].some((entry) => entry.id === queueId))) {
    throw new Error(`Duplicate queue entry ID: ${queueId}.`);
  }
  const nextResources = deductCost(local.resources, rule.cost);
  const economyState = { ...local, resources: nextResources, buildingQueue: [...local.buildingQueue, {
    id: queueId, buildingType, targetLevel, remainingSeconds: rule.durationSeconds,
  }] };
  const nextState = {
    ...state,
    territories: state.territories.map((territory) => territory.id !== settlement.id
      ? territory : { ...territory, economyState }),
  };
  return nextState;
}

/** Enqueues and pays for a unit batch; special units require their legacy unlock. */
export function enqueueUnitTraining(
  state: GameState,
  factionId: string,
  unitType: UnitType | string,
  quantity: number,
  queueId: string,
  settlementId?: string,
): GameState {
  const settlement = resolveSettlementTarget(state, factionId, settlementId);
  assertPositiveInteger(quantity, "Training quantity");
  if (!queueId.trim()) throw new Error("Queue entry ID must not be empty.");
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  const local = settlement.economyState!;
  const localBuildings = settlement.combatState!.localBuildings;
  const isBasicUnit = Object.prototype.hasOwnProperty.call(UNIT_QUEUE_RULES, unitType);
  let rule: QueueItemDefinition;
  if (isBasicUnit) {
    rule = UNIT_QUEUE_RULES[unitType as UnitType];
  } else {
    if (!hasHouseUnitUnlock(faction, unitType) && !hasImperialUnitUnlock(faction, unitType)) {
      throw new Error(`Special unit is not unlocked: ${unitType}.`);
    }
    const specialRule = getSpecialUnitTrainingRule(unitType);
    if (!specialRule) throw new Error(`Unknown special unit definition: ${unitType}.`);
    rule = specialRule;
  }

  const requiredBuilding = unitBuildingRequirement(unitType);
  if ((localBuildings[requiredBuilding] ?? 0) < 1) {
    throw new Error(`Required building is missing in this settlement: ${requiredBuilding}.`);
  }
  const cost = Object.fromEntries(
    Object.entries(rule.cost).map(([resource, amount]) => [resource, (amount ?? 0) * quantity]),
  ) as QueueResourceCost;
  if (!canAfford(local.resources, cost)) throw new Error("Insufficient settlement resources for unit training.");
  if (state.territories.some((territory) => territory.economyState
    && [...territory.economyState.buildingQueue, ...territory.economyState.unitQueue].some((entry) => entry.id === queueId))) {
    throw new Error(`Duplicate queue entry ID: ${queueId}.`);
  }
  const nextResources = deductCost(local.resources, cost);
  const economyState = { ...local, resources: nextResources, unitQueue: [...local.unitQueue, {
    id: queueId, unitType, quantity, remainingSeconds: rule.durationSeconds * quantity,
  }] };
  const nextState = {
    ...state,
    territories: state.territories.map((territory) => territory.id !== settlement.id
      ? territory : { ...territory, economyState }),
  };
  return nextState;
}

/**
 * Advances both queues by game-time seconds. Entries progress independently;
 * completed buildings and units are applied to a new immutable snapshot.
 */
export function tickQueues(state: GameState, dtSeconds: number): QueueTickResult {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new Error("Queue delta must be a finite, non-negative number of seconds.");
  }
  const completions: QueueCompletion[] = [];
  const territories = state.territories.map((territory) => {
    if (territory.ownerFactionId === null || !territory.economyState || !territory.combatState) {
      return territory;
    }
    const local = territory.economyState;
    const combat = territory.combatState;
    const localBuildings = { ...combat.localBuildings };
    const localGarrison = { ...combat.localGarrison };
    const storageCapacity = { ...local.storageCapacity };
    let population = local.population;
    const completedBuildings: BuildingQueueEntry[] = [];
    const completedUnits: UnitQueueEntry[] = [];
    const buildingQueue = local.buildingQueue.flatMap((entry) => {
      const remainingSeconds = Math.max(0, entry.remainingSeconds - dtSeconds);
      if (remainingSeconds === 0) {
        const previousLevel = localBuildings[entry.buildingType] ?? 0;
        const nextLevel = Math.max(previousLevel, entry.targetLevel);
        localBuildings[entry.buildingType] = nextLevel;
        population += (nextLevel - previousLevel) * CAMPAIGN_BALANCE.populationPerBuildingLevel[entry.buildingType];
        const storageIncrease = (nextLevel - previousLevel) * 1000;
        if (entry.buildingType === "warehouse") {
          storageCapacity.wood += storageIncrease;
          storageCapacity.stone += storageIncrease;
          storageCapacity.iron += storageIncrease;
        } else if (entry.buildingType === "granary") {
          storageCapacity.food += storageIncrease;
        }
        completedBuildings.push({ ...entry, remainingSeconds: 0 });
        return [];
      }
      return [{ ...entry, remainingSeconds }];
    });
    const unitQueue = local.unitQueue.flatMap((entry) => {
      const remainingSeconds = Math.max(0, entry.remainingSeconds - dtSeconds);
      if (remainingSeconds === 0) {
        localGarrison[entry.unitType as keyof typeof localGarrison] =
          (localGarrison[entry.unitType as keyof typeof localGarrison] ?? 0) + entry.quantity;
        completedUnits.push({ ...entry, remainingSeconds: 0 });
        return [];
      }
      return [{ ...entry, remainingSeconds }];
    });
    if (completedBuildings.length || completedUnits.length) {
      completions.push({
        factionId: territory.ownerFactionId,
        settlementId: territory.id,
        completedBuildings,
        completedUnits,
      });
    }
    return {
      ...territory,
      economyState: { ...local, population, storageCapacity, buildingQueue, unitQueue },
      combatState: { ...combat, localBuildings, localGarrison, wallLevel: localBuildings.wall ?? 0 },
    };
  });
  return { state: { ...state, territories }, completions };
}
