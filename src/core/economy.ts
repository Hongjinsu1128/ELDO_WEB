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
};

/** C1 v0.4 food upkeep values; troop upkeep consumes food, not a second gold tax. */
export const UNIT_UPKEEP_PER_HOUR: Readonly<Record<UnitType, { food: number; gold: number }>> = {
  spearman: { food: 1, gold: 0 },
  archer: { food: 1, gold: 0 },
  cavalry: { food: 2, gold: 0 },
  ram: { food: 2, gold: 0 },
  catapult: { food: 3, gold: 0 },
};

/** Special legacy units consume food only; they do not create a separate gold upkeep rule. */
export const SPECIAL_UNIT_UPKEEP_PER_HOUR = { food: 1, gold: 0 } as const;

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

function factionUnitTotals(
  faction: FactionGameState,
  marches: readonly MarchState[],
  territories: GameState["territories"],
): Record<string, number> {
  const ownedSettlements = territories.filter((territory) =>
    territory.ownerFactionId === faction.id && territory.combatState !== undefined);
  const totals: Record<string, number> = {};
  if (ownedSettlements.length > 0) {
    for (const settlement of ownedSettlements) {
      for (const [unitType, quantity] of Object.entries(settlement.combatState?.localGarrison ?? {})) {
        totals[unitType] = (totals[unitType] ?? 0) + (quantity ?? 0);
      }
    }
  } else {
    Object.assign(totals, sumUnitCounts(faction.units));
  }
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

function getFactionRates(faction: FactionGameState, marches: readonly MarchState[], territories: GameState["territories"]): ResourceRates {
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

  const unitTotals = factionUnitTotals(faction, marches, territories);
  for (const [unitType, quantity] of Object.entries(unitTotals)) {
    const upkeep = UNIT_UPKEEP_PER_HOUR[unitType as UnitType] ?? SPECIAL_UNIT_UPKEEP_PER_HOUR;
    rates.food -= quantity * upkeep.food * (1 - foodUpkeepReduction);
    rates.gold -= quantity * upkeep.gold * (1 - goldUpkeepReduction);
  }
  return rates;
}

/** D2 market exchange terms copied from the approved Unity balance reference. */
export const MARKET_EXCHANGE_RULES = {
  goldPerLot: 10,
  woodPerLot: 15,
  stonePerLot: 12,
  ironPerLot: 8,
  foodPerLot: 30,
  lotsPerMarketLevel: 5,
} as const;

export type MarketResource = "wood" | "stone" | "iron" | "food";

/** Executes one deterministic exchange against the faction treasury. */
export function exchangeMarketResources(
  state: GameState,
  factionId: string,
  resource: MarketResource,
  lots: number,
): GameState {
  if (!Number.isSafeInteger(lots) || lots <= 0) {
    throw new Error("Market lots must be a positive safe integer.");
  }
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  const marketLevel = faction.buildings?.trading_post ?? 0;
  if (marketLevel < 1) throw new Error("A completed market is required for exchange.");
  if (lots > marketLevel * MARKET_EXCHANGE_RULES.lotsPerMarketLevel) {
    throw new Error("Requested lots exceed the market level limit.");
  }
  const goldCost = lots * MARKET_EXCHANGE_RULES.goldPerLot;
  const received = lots * MARKET_EXCHANGE_RULES[`${resource}PerLot`];
  if (!Number.isSafeInteger(goldCost) || !Number.isSafeInteger(received)) {
    throw new Error("Market exchange amount is outside the safe integer range.");
  }
  if (faction.resources.gold < goldCost) throw new Error("Insufficient gold for market exchange.");
  if (faction.resources[resource] > Number.MAX_SAFE_INTEGER - received) {
    throw new Error("Market exchange would exceed the safe resource limit.");
  }
  return {
    ...state,
    factions: state.factions.map((item) => item.id !== factionId ? item : ({
      ...item,
      resources: {
        ...item.resources,
        gold: item.resources.gold - goldCost,
        [resource]: item.resources[resource] + received,
      },
    })),
  };
}

/** Calculates hourly net production/upkeep without mutating the supplied state. */
export function calculateEconomyRates(state: GameState): FactionEconomyRates {
  const rates: FactionEconomyRates = {};
  for (const faction of state.factions) {
    rates[faction.id] = getFactionRates(
      faction,
      state.marches.filter((march) => march.factionId === faction.id),
      state.territories,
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
