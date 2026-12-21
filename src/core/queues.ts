import { BUILDING_DEFINITIONS, HOUSE_LEGACY_DEFINITIONS } from "./constants";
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
export const CAMPAIGN_WORK_HOUR_GAME_SECONDS = 60;
export const BUILDING_WORK_HOURS_BY_LEVEL = [1, 2, 5, 10, 20] as const;

export function getBuildingConstructionDurationSeconds(targetLevel: number): number {
  assertPositiveInteger(targetLevel, "Building target level");
  const hours = BUILDING_WORK_HOURS_BY_LEVEL[Math.min(targetLevel, BUILDING_WORK_HOURS_BY_LEVEL.length) - 1];
  return hours * CAMPAIGN_WORK_HOUR_GAME_SECONDS;
}

export const BUILDING_QUEUE_RULES: Record<BuildingType, (targetLevel: number) => QueueItemDefinition> = {
  lumber_mill: (level) => ({ cost: { wood: 40 * level, stone: 10 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  quarry: (level) => ({ cost: { wood: 35 * level, stone: 15 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  iron_mine: (level) => ({ cost: { wood: 50 * level, stone: 20 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  farm: (level) => ({ cost: { wood: 30 * level, stone: 10 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  trading_post: (level) => ({ cost: { wood: 60 * level, stone: 25 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  barracks: (level) => ({ cost: { wood: 100 * level, stone: 60 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  stable: (level) => ({ cost: { wood: 120 * level, stone: 50 * level, gold: 20 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  siege_workshop: (level) => ({ cost: { wood: 140 * level, stone: 100 * level, iron: 30 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  wall: (level) => ({ cost: { stone: 80 * level, iron: 10 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
  legacy_hall: (level) => ({ cost: { wood: 100 * level, stone: 100 * level, gold: 50 * level }, durationSeconds: getBuildingConstructionDurationSeconds(level) }),
};

export const UNIT_QUEUE_RULES: Record<UnitType, QueueItemDefinition> = {
  spearman: { cost: { wood: 10, iron: 2, food: 2 }, durationSeconds: 15 },
  archer: { cost: { wood: 12, iron: 1, food: 2 }, durationSeconds: 18 },
  cavalry: { cost: { wood: 15, iron: 20, food: 8, gold: 5 }, durationSeconds: 45 },
  ram: { cost: { wood: 80, stone: 30, iron: 25, gold: 10 }, durationSeconds: 90 },
  catapult: { cost: { wood: 100, stone: 60, iron: 35, gold: 15 }, durationSeconds: 120 },
};

export interface QueueCompletion {
  factionId: string;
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
  // World generation assigns imperial_guard_NN to imperial_legacy_NN.
  const match = /^imperial_guard_(\d+)$/.exec(unitId);
  return match !== null
    && faction.legacyProgress.imperialLegacyIds.includes(`imperial_legacy_${match[1]}`);
}

function unitBuildingRequirement(unitType: string): BuildingType {
  if (unitType === "cavalry") return "stable";
  if (unitType === "ram" || unitType === "catapult") return "siege_workshop";
  if (unitType.startsWith("house_special_") || unitType.startsWith("imperial_guard_")) return "legacy_hall";
  return "barracks";
}

function assertSettlementCommandTarget(state: GameState, factionId: string, settlementId?: string): void {
  if (settlementId === undefined) return; // Backward-compatible legacy command.
  const settlement = state.territories.find((territory) => territory.id === settlementId);
  if (!settlement) throw new Error(`Unknown settlement: ${settlementId}.`);
  if (settlement.ownerFactionId !== factionId) throw new Error("Settlement is not owned by this faction.");
  if (settlement.kind !== "capital") {
    throw new Error("This settlement has no independent queue in schema v3; non-capital construction requires the gated schema-v4 migration.");
  }
}

/** Enqueues and immediately pays for one building level. */
export function enqueueBuilding(
  state: GameState,
  factionId: string,
  buildingType: BuildingType,
  queueId: string,
  settlementId?: string,
): GameState {
  assertSettlementCommandTarget(state, factionId, settlementId);
  if (!queueId.trim()) throw new Error("Queue entry ID must not be empty.");
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  // In schema v3, faction-wide facilities/queues are projected onto the capital.
  // Until settlement-local persistence exists, this single legacy queue is the
  // capital's one construction slot; recruitment remains an independent queue.
  if (faction.queues.buildings.length >= BUILDING_QUEUE_SLOTS_PER_SETTLEMENT) {
    throw new Error("This settlement already has an active building construction.");
  }
  const currentLevel = faction.buildings?.[buildingType] ?? 0;
  const alreadyQueued = faction.queues.buildings.filter((entry) => entry.buildingType === buildingType).length;
  const targetLevel = currentLevel + alreadyQueued + 1;
  const definition = BUILDING_DEFINITIONS[buildingType];
  if (!definition) throw new Error(`Unknown building: ${buildingType}.`);
  const rule = BUILDING_QUEUE_RULES[buildingType](targetLevel);
  if (!canAfford(faction.resources, rule.cost)) throw new Error("Insufficient resources for building.");
  if (faction.queues.buildings.some((entry) => entry.id === queueId)
    || faction.queues.units.some((entry) => entry.id === queueId)) {
    throw new Error(`Duplicate queue entry ID: ${queueId}.`);
  }

  return {
    ...state,
    factions: state.factions.map((item) => item.id !== factionId ? item : ({
      ...item,
      resources: deductCost(item.resources, rule.cost),
      queues: {
        ...item.queues,
        buildings: [...item.queues.buildings, {
          id: queueId, buildingType, targetLevel, remainingSeconds: rule.durationSeconds,
        }],
      },
    })),
  };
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
  assertSettlementCommandTarget(state, factionId, settlementId);
  assertPositiveInteger(quantity, "Training quantity");
  if (!queueId.trim()) throw new Error("Queue entry ID must not be empty.");
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  const isBasicUnit = Object.prototype.hasOwnProperty.call(UNIT_QUEUE_RULES, unitType);
  let rule: QueueItemDefinition;
  if (isBasicUnit) {
    rule = UNIT_QUEUE_RULES[unitType as UnitType];
  } else {
    if (!hasHouseUnitUnlock(faction, unitType) && !hasImperialUnitUnlock(faction, unitType)) {
      throw new Error(`Special unit is not unlocked: ${unitType}.`);
    }
    rule = { cost: { wood: 25, iron: 15, food: 5, gold: 10 }, durationSeconds: 60 };
  }

  const requiredBuilding = unitBuildingRequirement(unitType);
  if ((faction.buildings?.[requiredBuilding] ?? 0) < 1) {
    throw new Error(`Required building is missing: ${requiredBuilding}.`);
  }
  const cost = Object.fromEntries(
    Object.entries(rule.cost).map(([resource, amount]) => [resource, (amount ?? 0) * quantity]),
  ) as QueueResourceCost;
  if (!canAfford(faction.resources, cost)) throw new Error("Insufficient resources for unit training.");
  if (faction.queues.units.some((entry) => entry.id === queueId)
    || faction.queues.buildings.some((entry) => entry.id === queueId)) {
    throw new Error(`Duplicate queue entry ID: ${queueId}.`);
  }

  return {
    ...state,
    factions: state.factions.map((item) => item.id !== factionId ? item : ({
      ...item,
      resources: deductCost(item.resources, cost),
      queues: {
        ...item.queues,
        units: [...item.queues.units, {
          id: queueId, unitType, quantity,
          remainingSeconds: rule.durationSeconds * quantity,
        }],
      },
    })),
  };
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
  const factions = state.factions.map((faction) => {
    const completedBuildings: BuildingQueueEntry[] = [];
    const completedUnits: UnitQueueEntry[] = [];
    const buildings = { ...(faction.buildings ?? {}) };
    const units = { ...faction.units };
    const remainingBuildingQueue: BuildingQueueEntry[] = [];
    const remainingUnitQueue: UnitQueueEntry[] = [];

    for (const entry of faction.queues.buildings) {
      const remainingSeconds = Math.max(0, entry.remainingSeconds - dtSeconds);
      if (remainingSeconds === 0) {
        buildings[entry.buildingType] = Math.max(buildings[entry.buildingType] ?? 0, entry.targetLevel);
        completedBuildings.push({ ...entry, remainingSeconds: 0 });
      } else {
        remainingBuildingQueue.push({ ...entry, remainingSeconds });
      }
    }
    for (const entry of faction.queues.units) {
      const remainingSeconds = Math.max(0, entry.remainingSeconds - dtSeconds);
      if (remainingSeconds === 0) {
        units[entry.unitType] = (units[entry.unitType] ?? 0) + entry.quantity;
        completedUnits.push({ ...entry, remainingSeconds: 0 });
      } else {
        remainingUnitQueue.push({ ...entry, remainingSeconds });
      }
    }
    completions.push({ factionId: faction.id, completedBuildings, completedUnits });
    return {
      ...faction,
      buildings,
      units,
      queues: { buildings: remainingBuildingQueue, units: remainingUnitQueue },
    };
  });
  const factionById = new Map(factions.map((faction) => [faction.id, faction]));
  const territories = state.territories.map((territory) => {
    if (territory.kind !== "capital" || territory.ownerFactionId === null || !territory.combatState) {
      return territory;
    }
    const faction = factionById.get(territory.ownerFactionId);
    if (!faction) return territory;
    return {
      ...territory,
      combatState: {
        ...territory.combatState,
        localGarrison: {
          spearman: faction.units.spearman ?? 0,
          archer: faction.units.archer ?? 0,
          cavalry: faction.units.cavalry ?? 0,
          ram: faction.units.ram ?? 0,
          catapult: faction.units.catapult ?? 0,
        },
        localBuildings: { ...(faction.buildings ?? {}) },
        wallLevel: faction.buildings?.wall ?? 0,
      },
    };
  });
  return {
    state: { ...state, factions, territories },
    completions,
  };
}
