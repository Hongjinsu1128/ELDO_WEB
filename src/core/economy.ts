import { BUILDING_DEFINITIONS } from "./constants";
import type { BuildingType, ResourceAmounts, ResourceType, UnitType } from "./types";
import type { FactionGameState, GameState, MarchState } from "./storage";

/** Simulation speed is a multiplier over real elapsed seconds. */
export type GameSpeed = 1 | 5 | 20;
export type ResourceRates = ResourceAmounts;
export type FactionEconomyRates = Record<string, ResourceRates>;
export interface EconomyTickResult {
  state: GameState;
  /** Net resource change per game hour, after upkeep. */
  rates: FactionEconomyRates;
}

/**
 * Initial balance values, expressed per building level / unit / game hour.
 * These are deliberately centralized provisional values until the setting
 * document defines final economy balance.
 */
export const RESOURCE_PRODUCTION_PER_LEVEL: Readonly<Partial<Record<BuildingType, number>>> = {
  lumber_mill: 10,
  quarry: 8,
  iron_mine: 5,
  farm: 12,
  trading_post: 4,
};

export const UNIT_UPKEEP_PER_HOUR: Readonly<Record<UnitType, { food: number; gold: number }>> = {
  spearman: { food: 0.4, gold: 0.05 },
  archer: { food: 0.35, gold: 0.06 },
  heavy_cavalry: { food: 0.8, gold: 0.2 },
  siege_engine: { food: 0.6, gold: 0.15 },
};

/** Fallback upkeep for future house/imperial special units. */
export const SPECIAL_UNIT_UPKEEP_PER_HOUR = { food: 0.5, gold: 0.1 } as const;

const RESOURCE_TYPES: readonly ResourceType[] = ["wood", "stone", "iron", "food", "gold"];

function assertTickInput(dtSeconds: number, speed: GameSpeed): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new Error("Tick delta must be a finite, non-negative number of seconds.");
  }
  if (speed !== 1 && speed !== 5 && speed !== 20) {
    throw new Error("Game speed must be 1x, 5x, or 20x.");
  }
}

function clampReduction(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function sumUnitCounts(
  units: Partial<Record<UnitType | string, number>>,
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const [unitType, quantity] of Object.entries(units)) {
    if (quantity === undefined) continue;
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new Error(`Invalid unit quantity for ${unitType}.`);
    }
    totals[unitType] = (totals[unitType] ?? 0) + quantity;
  }
  return totals;
}

function factionUnitTotals(faction: FactionGameState, marches: readonly MarchState[]): Record<string, number> {
  const totals = sumUnitCounts(faction.units);
  for (const march of marches) {
    if (march.factionId !== faction.id) continue;
    for (const [unitType, quantity] of Object.entries(march.units)) {
      if (quantity === undefined) continue;
      if (!Number.isFinite(quantity) || quantity < 0) {
        throw new Error(`Invalid marching unit quantity for ${unitType}.`);
      }
      totals[unitType] = (totals[unitType] ?? 0) + quantity;
    }
  }
  return totals;
}

function getFactionRates(faction: FactionGameState, marches: readonly MarchState[]): ResourceRates {
  const rates: ResourceRates = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
  let productionMultiplier = 1;
  let foodUpkeepReduction = 0;
  let goldUpkeepReduction = 0;

  for (const effect of faction.relicEffects) {
    if (!Number.isFinite(effect.value)) continue;
    if (effect.type === "resource_production") {
      productionMultiplier *= 1 + Math.max(0, effect.value);
    } else if (effect.type === "food_upkeep_reduction") {
      foodUpkeepReduction = Math.min(1, foodUpkeepReduction + clampReduction(effect.value));
    } else if (effect.type === "gold_upkeep_reduction") {
      goldUpkeepReduction = Math.min(1, goldUpkeepReduction + clampReduction(effect.value));
    }
  }

  for (const [buildingType, level] of Object.entries(faction.buildings ?? {})) {
    if (!level) continue;
    const definition = BUILDING_DEFINITIONS[buildingType as BuildingType];
    const production = RESOURCE_PRODUCTION_PER_LEVEL[buildingType as BuildingType];
    if (!definition?.produces || production === undefined) continue;
    rates[definition.produces] += level * production * productionMultiplier;
  }

  const unitTotals = factionUnitTotals(faction, marches);
  for (const [unitType, quantity] of Object.entries(unitTotals)) {
    const upkeep = UNIT_UPKEEP_PER_HOUR[unitType as UnitType] ?? SPECIAL_UNIT_UPKEEP_PER_HOUR;
    rates.food -= quantity * upkeep.food * (1 - foodUpkeepReduction);
    rates.gold -= quantity * upkeep.gold * (1 - goldUpkeepReduction);
  }
  return rates;
}

/** Calculates hourly net production/upkeep without mutating the supplied state. */
export function calculateEconomyRates(state: GameState): FactionEconomyRates {
  const rates: FactionEconomyRates = {};
  for (const faction of state.factions) {
    rates[faction.id] = getFactionRates(
      faction,
      state.marches.filter((march) => march.factionId === faction.id),
    );
  }
  return rates;
}

/**
 * Advances the economy by dtSeconds of real time at the selected game speed.
 * Production and upkeep are applied proportionally; resource balances never
 * become negative. Returns a new snapshot and hourly net rates.
 */
export function tickEconomy(
  state: GameState,
  dtSeconds: number,
  speed: GameSpeed = 1,
): EconomyTickResult {
  assertTickInput(dtSeconds, speed);
  const elapsedGameSeconds = dtSeconds * speed;
  const hours = elapsedGameSeconds / 3600;
  const rates = calculateEconomyRates(state);

  const nextState: GameState = {
    ...state,
    elapsedSeconds: state.elapsedSeconds + elapsedGameSeconds,
    factions: state.factions.map((faction) => {
      const factionRates = rates[faction.id];
      const resources = { ...faction.resources };
      for (const resource of RESOURCE_TYPES) {
        resources[resource] = Math.max(0, resources[resource] + factionRates[resource] * hours);
      }
      return { ...faction, resources };
    }),
  };

  return { state: nextState, rates };
}
