import { CAMPAIGN_BALANCE } from "./balance/campaignBalance";
import { BASE_UNIT_ARCHETYPES } from "./balance/unitArchetypes";
import { BUILDING_DEFINITIONS } from "./constants";
import type { BuildingType, ResourceAmounts, ResourceType, UnitType } from "./types";
import type { GameState } from "./storage";
import { getReservedTransportStorage } from "./resourceTransport";
import { getSpecialUnitFoodUpkeep, getSpecialUnitGoldUpkeep } from "./specialUnits";

/** Simulation speed is a multiplier over real elapsed seconds. */
export type GameSpeed = 1 | 2 | 4;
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
export const RESOURCE_PRODUCTION_PER_LEVEL: Readonly<Partial<Record<BuildingType, number>>> = CAMPAIGN_BALANCE.production;

/** C1 v0.4 food upkeep values; troop upkeep consumes food, not a second gold tax. */
export const UNIT_UPKEEP_PER_HOUR: Readonly<Record<UnitType, { food: number; gold: number }>> =
  Object.fromEntries(Object.entries(BASE_UNIT_ARCHETYPES).map(([unit, definition]) =>
    [unit, { food: definition.stats.foodUpkeep, gold: 0 }])) as Record<UnitType, { food: number; gold: number }>;

/** Special legacy units consume food only; they do not create a separate gold upkeep rule. */
export const SPECIAL_UNIT_UPKEEP_PER_HOUR = { food: 1, gold: 0 } as const;

const RESOURCE_TYPES: readonly ResourceType[] = ["wood", "stone", "iron", "food", "gold"];

function assertTickInput(dtSeconds: number, speed: GameSpeed): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new Error("Tick delta must be a finite, non-negative number of seconds.");
  }
  if (speed !== 1 && speed !== 2 && speed !== 4) {
    throw new Error("Game speed must be 1x, 2x, or 4x.");
  }
}

function clampReduction(value: number): number {
  return Math.min(1, Math.max(0, value));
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

/** Executes an exchange using only the selected settlement's stockpile and market. */
export function exchangeMarketResources(
  state: GameState,
  factionId: string,
  resource: MarketResource,
  lots: number,
  settlementId?: string,
): GameState {
  if (!Number.isSafeInteger(lots) || lots <= 0) throw new Error("Market lots must be a positive safe integer.");
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  const settlement = settlementId === undefined
    ? state.territories.find((territory) => territory.ownerFactionId === factionId && territory.kind === "capital")
    : state.territories.find((territory) => territory.id === settlementId);
  if (!settlement || settlement.ownerFactionId !== factionId) throw new Error("Market settlement is not owned by this faction.");
  if (!settlement.economyState || !settlement.combatState) throw new Error("Settlement-local economy is not initialized.");
  const local = settlement.economyState;
  const marketLevel = settlement.combatState.localBuildings.trading_post ?? 0;
  if (marketLevel < 1) throw new Error("A completed market is required in this settlement.");
  if (lots > marketLevel * MARKET_EXCHANGE_RULES.lotsPerMarketLevel) throw new Error("Requested lots exceed the market level limit.");
  const goldCost = lots * MARKET_EXCHANGE_RULES.goldPerLot;
  const received = lots * MARKET_EXCHANGE_RULES[`${resource}PerLot`];
  if (!Number.isSafeInteger(goldCost) || !Number.isSafeInteger(received)) throw new Error("Market exchange amount is outside the safe integer range.");
  if (local.resources.gold < goldCost) throw new Error("Insufficient settlement gold for market exchange.");
  const reservedIncoming = getReservedTransportStorage(state, settlement.id, resource);
  if (local.resources[resource] + received + reservedIncoming > local.storageCapacity[resource]) {
    throw new Error("Market exchange would exceed unreserved settlement storage capacity.");
  }
  const resources = { ...local.resources, gold: local.resources.gold - goldCost, [resource]: local.resources[resource] + received };
  const territories = state.territories.map((territory) => territory.id === settlement.id
    ? { ...territory, economyState: { ...local, resources } } : territory);
  return { ...state, territories };
}


const GOLD_INCOME_RULES = CAMPAIGN_BALANCE.gold;

/** Local rates are derived independently for every owned settlement. */
function getSettlementRates(state: GameState, territoryId: string): ResourceRates {
  const territory = state.territories.find((item) => item.id === territoryId);
  const rates: ResourceRates = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
  if (!territory?.ownerFactionId || !territory.economyState || !territory.combatState) return rates;
  const faction = state.factions.find((item) => item.id === territory.ownerFactionId);
  if (!faction) return rates;
  let productionMultiplier = 1;
  let foodUpkeepReduction = 0;
  for (const effect of faction.relicEffects) {
    if (effect.type === "resource_production") productionMultiplier *= 1 + Math.max(0, effect.value);
    if (effect.type === "food_upkeep_reduction") foodUpkeepReduction = Math.min(1, foodUpkeepReduction + clampReduction(effect.value));
  }
  for (const [buildingType, level] of Object.entries(territory.combatState.localBuildings)) {
    if (!level) continue;
    const definition = BUILDING_DEFINITIONS[buildingType as BuildingType];
    const production = RESOURCE_PRODUCTION_PER_LEVEL[buildingType as BuildingType];
    if (definition?.produces && production !== undefined) rates[definition.produces] += level * production * productionMultiplier;
  }
  rates.gold += territory.economyState.population / GOLD_INCOME_RULES.populationPerGoldPerHour
    + territory.economyState.lordCastleLevel * GOLD_INCOME_RULES.lordCastleGoldPerLevelPerHour;
  const units = territory.combatState.localGarrison;
  for (const [unitType, quantity] of Object.entries(units)) {
    const count = quantity ?? 0;
    const upkeep = UNIT_UPKEEP_PER_HOUR[unitType as UnitType] ?? { food: getSpecialUnitFoodUpkeep(unitType) ?? SPECIAL_UNIT_UPKEEP_PER_HOUR.food, gold: 0 };
    rates.food -= count * upkeep.food * (1 - foodUpkeepReduction);
    rates.gold -= count * (upkeep.gold + getSpecialUnitGoldUpkeep(unitType));
  }
  for (const march of state.marches) {
    if (march.factionId !== faction.id) continue;
    const origin = state.territories.find((item) => item.ownerFactionId === faction.id
      && item.position.x === march.origin.x && item.position.y === march.origin.y);
    if (origin?.id !== territory.id) continue;
    for (const [unitType, quantity] of Object.entries(march.units)) {
      if (quantity === undefined) continue;
      const upkeep = UNIT_UPKEEP_PER_HOUR[unitType as UnitType] ?? { food: getSpecialUnitFoodUpkeep(unitType) ?? SPECIAL_UNIT_UPKEEP_PER_HOUR.food, gold: 0 };
      rates.food -= quantity * upkeep.food * (1 - foodUpkeepReduction);
      rates.gold -= quantity * (upkeep.gold + getSpecialUnitGoldUpkeep(unitType));
    }
  }
  return rates;
}

/** Returns hourly rates for one settlement without pooling its stockpile. */
export function calculateSettlementEconomyRates(state: GameState, settlementId: string): ResourceRates {
  return getSettlementRates(state, settlementId);
}

/** Hourly net rates aggregated for display; each settlement still owns its own stockpile. */
export function calculateEconomyRates(state: GameState): FactionEconomyRates {
  const rates: FactionEconomyRates = {};
  for (const faction of state.factions) rates[faction.id] = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
  for (const territory of state.territories) {
    if (!territory.ownerFactionId || !territory.economyState) continue;
    const local = getSettlementRates(state, territory.id);
    const total = rates[territory.ownerFactionId];
    if (!total) continue;
    for (const resource of RESOURCE_TYPES) total[resource] += local[resource];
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
  const territories = state.territories.map((territory) => {
    if (!territory.ownerFactionId || !territory.economyState) return territory;
    const localRates = getSettlementRates(state, territory.id);
    const resources = { ...territory.economyState.resources };
    for (const resource of RESOURCE_TYPES) {
      const nextBalance = Math.max(0, resources[resource] + localRates[resource] * hours);
      if (localRates[resource] >= 0) {
        const reservedStorage = getReservedTransportStorage(state, territory.id, resource);
        const effectiveCapacity = Math.max(
          resources[resource],
          territory.economyState.storageCapacity[resource] - reservedStorage,
        );
        resources[resource] = Math.min(effectiveCapacity, nextBalance);
      } else {
        resources[resource] = nextBalance;
      }
    }
    return { ...territory, economyState: { ...territory.economyState, resources } };
  });
  const factions = state.factions;
  return {
    state: { ...state, elapsedSeconds: state.elapsedSeconds + elapsedGameSeconds, territories, factions },
    rates,
  };
}
