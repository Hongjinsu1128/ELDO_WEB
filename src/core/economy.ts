import { BUILDING_DEFINITIONS } from "./constants";
import type { BuildingType, ResourceAmounts, ResourceType, UnitType } from "./types";
import { RESOURCE_PRODUCTION_PER_LEVEL, UNIT_UPKEEP_PER_HOUR, SPECIAL_UNIT_UPKEEP_PER_HOUR } from "./balance";
export { RESOURCE_PRODUCTION_PER_LEVEL, UNIT_UPKEEP_PER_HOUR, SPECIAL_UNIT_UPKEEP_PER_HOUR } from "./balance";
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

export interface FactionEconomyBreakdown {
  /** Gross output from facilities and relic production effects, per game hour. */
  production: ResourceRates;
  /** Troop upkeep including units currently marching, per game hour. */
  upkeep: ResourceRates;
  /** Net change after upkeep, per game hour. */
  net: ResourceRates;
}

function getFactionEconomyBreakdown(faction: FactionGameState, marches: readonly MarchState[]): FactionEconomyBreakdown {
  const production: ResourceRates = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
  const upkeepRates: ResourceRates = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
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
    const baseProduction = RESOURCE_PRODUCTION_PER_LEVEL[buildingType as BuildingType];
    if (!definition?.produces || baseProduction === undefined) continue;
    production[definition.produces] += level * baseProduction * productionMultiplier;
  }

  const unitTotals = factionUnitTotals(faction, marches);
  for (const [unitType, quantity] of Object.entries(unitTotals)) {
    const unitUpkeep = UNIT_UPKEEP_PER_HOUR[unitType as UnitType] ?? SPECIAL_UNIT_UPKEEP_PER_HOUR;
    upkeepRates.food += quantity * unitUpkeep.food * (1 - foodUpkeepReduction);
    upkeepRates.gold += quantity * unitUpkeep.gold * (1 - goldUpkeepReduction);
  }

  const net = { ...production };
  for (const resource of RESOURCE_TYPES) net[resource] -= upkeepRates[resource];
  return { production, upkeep: upkeepRates, net };
}

/** Calculates gross production, troop upkeep and net change per faction, per game hour. */
export function calculateEconomyBreakdown(state: GameState): Record<string, FactionEconomyBreakdown> {
  const result: Record<string, FactionEconomyBreakdown> = {};
  for (const faction of state.factions) {
    result[faction.id] = getFactionEconomyBreakdown(
      faction,
      state.marches.filter((march) => march.factionId === faction.id),
    );
  }
  return result;
}

/** Calculates hourly net production/upkeep without mutating the supplied state. */
export function calculateEconomyRates(state: GameState): FactionEconomyRates {
  const breakdown = calculateEconomyBreakdown(state);
  return Object.fromEntries(Object.entries(breakdown).map(([factionId, values]) => [factionId, values.net]));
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
