import type { ResourceAmounts, ResourceType, UnitType } from "./types";
import type { FactionGameState, GameState, MarchState } from "./storage";
import { findMarchPath } from "./pathfinding";

export type MarchSpeed = 1 | 5 | 20;
export type MarchArrivalKind = "destination_reached" | "returned_home";

export interface MarchArrivalEvent {
  marchId: string;
  factionId: string;
  kind: MarchArrivalKind;
  position: { x: number; y: number };
  units: Partial<Record<UnitType | string, number>>;
  cargo: Partial<ResourceAmounts>;
}

export interface MarchTickResult {
  state: GameState;
  events: MarchArrivalEvent[];
}

export interface DispatchMarchOptions {
  id: string;
  factionId: string;
  destination: { x: number; y: number };
  units: Partial<Record<UnitType | string, number>>;
  originTerritoryId?: string;
  combatOrder?: "raid" | "skirmish" | "assault";
}

/**
 * Provisional base movement speeds in map tiles per game hour.
 * Centralized here because final numerical balance is not specified yet.
 */
export const UNIT_MOVEMENT_SPEED: Readonly<Record<UnitType, number>> = {
  spearman: 6,
  archer: 6,
  cavalry: 14,
  ram: 4,
  catapult: 3,
};

const VALID_SPEEDS = [1, 5, 20] as const;
const RESOURCE_KEYS: readonly ResourceType[] = ["wood", "stone", "iron", "food", "gold"];

function assertSpeed(speed: MarchSpeed): void {
  if (!VALID_SPEEDS.includes(speed)) {
    throw new Error("Game speed must be 1x, 5x, or 20x.");
  }
}

function assertCoordinate(position: { x: number; y: number }): void {
  if (!Number.isSafeInteger(position.x) || !Number.isSafeInteger(position.y)
    || position.x < 0 || position.y < 0) {
    throw new Error("March coordinates must be non-negative integer tile positions.");
  }
}

function getTravelSpeed(units: MarchState["units"], faction: FactionGameState): number {
  const deployed = Object.entries(units).filter(([, count]) => (count ?? 0) > 0);
  if (deployed.length === 0) throw new Error("A march must contain at least one unit.");
  let slowest = Number.POSITIVE_INFINITY;
  for (const [unitType] of deployed) {
    const speed = UNIT_MOVEMENT_SPEED[unitType as UnitType];
    if (speed === undefined) throw new Error(`Unknown unit movement speed: ${unitType}.`);
    slowest = Math.min(slowest, speed);
  }
  const relicMultiplier = faction.relicEffects.reduce((multiplier, effect) =>
    effect.type === "march_speed" && Number.isFinite(effect.value)
      ? multiplier * (1 + Math.max(0, effect.value))
      : multiplier, 1);
  return slowest * relicMultiplier;
}

function travelSecondsForDistance(
  distanceInTiles: number,
  units: MarchState["units"],
  faction: FactionGameState,
): number {
  if (distanceInTiles <= 0) return 0;
  return distanceInTiles / getTravelSpeed(units, faction) * 3600;
}

function travelSecondsForPath(
  pathTileKeys: string[],
  units: MarchState["units"],
  faction: FactionGameState,
): number {
  return travelSecondsForDistance(pathTileKeys.length - 1, units, faction);
}

function cloneCargo(cargo?: Partial<ResourceAmounts>): Partial<ResourceAmounts> {
  return cargo ? { ...cargo } : {};
}

/**
 * Canonical territory-targeted dispatch entry point shared by player commands
 * and autonomous AI. Both sides resolve the same territory ID and pass through
 * the same route, ownership, unit-availability and march validation.
 */
export function dispatchMarchToTerritory(
  state: GameState,
  options: {
    id: string;
    factionId: string;
    targetTerritoryId: string;
    units: Partial<Record<UnitType | string, number>>;
    originTerritoryId?: string;
    combatOrder?: "raid" | "skirmish" | "assault";
  },
): GameState {
  const target = state.territories.find((territory) => territory.id === options.targetTerritoryId);
  if (!target) throw new Error(`Unknown target territory: ${options.targetTerritoryId}.`);
  return dispatchMarch(state, {
    id: options.id,
    factionId: options.factionId,
    destination: target.position,
    units: options.units,
    originTerritoryId: options.originTerritoryId,
    combatOrder: options.combatOrder,
  });
}

/** Removes units from the garrison and creates an outbound march. */
export function dispatchMarch(state: GameState, options: DispatchMarchOptions): GameState {
  if (!options.id.trim()) throw new Error("March ID must not be empty.");
  assertCoordinate(options.destination);
  if (state.marches.some((march) => march.id === options.id)) {
    throw new Error(`March ID already exists: ${options.id}.`);
  }
  const faction = state.factions.find((item) => item.id === options.factionId);
  if (!faction) throw new Error(`Unknown faction: ${options.factionId}.`);

  const units: Record<string, number> = {};
  for (const [unitType, count] of Object.entries(options.units)) {
    if (count === undefined || count === 0) continue;
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error(`Invalid dispatched quantity for ${unitType}.`);
    }
    units[unitType] = count;
  }
  if (Object.keys(units).length === 0) throw new Error("A march must contain at least one unit.");

  const capital = state.territories.find((territory) =>
    territory.ownerFactionId === faction.id && territory.kind === "capital");
  const originTerritory = options.originTerritoryId
    ? state.territories.find((territory) => territory.id === options.originTerritoryId)
    : capital;
  if (!originTerritory) throw new Error("March origin settlement does not exist.");
  if (originTerritory.ownerFactionId !== faction.id) {
    throw new Error("March origin settlement is not owned by this faction.");
  }
  const isCapitalOrigin = originTerritory.kind === "capital";
  const availableGarrison = originTerritory.combatState?.localGarrison
    ?? (isCapitalOrigin ? faction.units : undefined);
  if (!availableGarrison) {
    throw new Error("March origin has no initialized settlement-local garrison.");
  }
  const origin = originTerritory.position;
  const marchUnits = units as MarchState["units"];
  const pathTileKeys = findMarchPath(state, origin, options.destination);
  if (!pathTileKeys) throw new Error("March route is outside the generated tile map.");
  const remainingSeconds = travelSecondsForPath(pathTileKeys, marchUnits, faction);

  const nextGarrison = { ...availableGarrison };
  const nextFactionUnits = { ...faction.units };
  for (const [unitType, count] of Object.entries(units)) {
    const available = nextGarrison[unitType as UnitType] ?? 0;
    if (available < count) throw new Error(`Insufficient ${unitType} units in settlement garrison.`);
    nextGarrison[unitType as UnitType] = available - count;
    // Capital faction.units remains a temporary compatibility mirror only.
    if (isCapitalOrigin) {
      const legacyAvailable = nextFactionUnits[unitType] ?? 0;
      if (legacyAvailable < count) throw new Error(`Capital compatibility garrison is out of sync for ${unitType}.`);
      nextFactionUnits[unitType] = legacyAvailable - count;
    }
  }

  const nextFaction: FactionGameState = { ...faction, units: nextFactionUnits };
  const territories = state.territories.map((territory) => territory.id !== originTerritory.id
    ? territory
    : {
      ...territory,
      combatState: territory.combatState ? {
        ...territory.combatState,
        localGarrison: {
          spearman: nextGarrison.spearman ?? 0,
          archer: nextGarrison.archer ?? 0,
          cavalry: nextGarrison.cavalry ?? 0,
          ram: nextGarrison.ram ?? 0,
          catapult: nextGarrison.catapult ?? 0,
        },
      } : undefined,
    });

  const march: MarchState = {
    id: options.id,
    factionId: faction.id,
    origin: { ...origin },
    destination: { ...options.destination },
    units: marchUnits,
    status: "outbound",
    ...(options.combatOrder ? { combatOrder: options.combatOrder } : {}),
    remainingSeconds,
    cargo: {},
    pathTileKeys,
  };

  return {
    ...state,
    territories,
    factions: state.factions.map((item) => item.id === faction.id ? nextFaction : item),
    marches: [...state.marches, march],
  };
}

/**
 * Advances all march timers using game-speed-scaled delta time.
 * Destination arrivals are emitted as events for combat/scouting/capture systems;
 * surviving units then automatically begin their return journey.
 */
export function tickMarches(
  state: GameState,
  dtSeconds: number,
  speed: MarchSpeed = 1,
): MarchTickResult {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new Error("Tick delta must be a finite, non-negative number of seconds.");
  }
  assertSpeed(speed);
  const gameSeconds = dtSeconds * speed;
  const events: MarchArrivalEvent[] = [];
  const nextMarches: MarchState[] = [];
  const returnedUnits = new Map<string, Record<string, number>>();
  const returnedSettlementUnits = new Map<string, Record<string, number>>();
  const returnedCargo = new Map<string, Partial<ResourceAmounts>>();

  const recordReturn = (march: MarchState): void => {
    events.push({
      marchId: march.id,
      factionId: march.factionId,
      kind: "returned_home",
      position: { ...march.origin },
      units: { ...march.units },
      cargo: cloneCargo(march.cargo),
    });
    const originTerritory = state.territories.find((territory) =>
      territory.position.x === march.origin.x && territory.position.y === march.origin.y
      && territory.ownerFactionId === march.factionId)
      ?? state.territories.find((territory) =>
        territory.ownerFactionId === march.factionId && territory.kind === "capital");
    if (!originTerritory) throw new Error(`No owned settlement available for returning march ${march.id}.`);
    const settlementUnits = returnedSettlementUnits.get(originTerritory.id) ?? {};
    for (const [unitType, count] of Object.entries(march.units)) {
      settlementUnits[unitType] = (settlementUnits[unitType] ?? 0) + (count ?? 0);
    }
    returnedSettlementUnits.set(originTerritory.id, settlementUnits);
    if (originTerritory.kind === "capital") {
      const units = returnedUnits.get(march.factionId) ?? {};
      for (const [unitType, count] of Object.entries(march.units)) {
        units[unitType] = (units[unitType] ?? 0) + (count ?? 0);
      }
      returnedUnits.set(march.factionId, units);
    }
    const cargo = returnedCargo.get(march.factionId) ?? {};
    for (const resource of RESOURCE_KEYS) {
      cargo[resource] = (cargo[resource] ?? 0) + (march.cargo?.[resource] ?? 0);
    }
    returnedCargo.set(march.factionId, cargo);
  };

  for (const march of state.marches) {
    const faction = state.factions.find((item) => item.id === march.factionId);
    if (!faction) throw new Error(`March references unknown faction: ${march.factionId}.`);
    if (gameSeconds < march.remainingSeconds) {
      nextMarches.push({ ...march, remainingSeconds: march.remainingSeconds - gameSeconds });
      continue;
    }

    if (march.status === "outbound") {
      events.push({
        marchId: march.id,
        factionId: march.factionId,
        kind: "destination_reached",
        position: { ...march.destination },
        units: { ...march.units },
        cargo: cloneCargo(march.cargo),
      });
      const returnPath = march.pathTileKeys ? [...march.pathTileKeys].reverse() : [];
      const returnTime = returnPath.length > 0
        ? travelSecondsForPath(returnPath, march.units, faction)
        // Older saves may contain active marches created before tile routes were persisted.
        : travelSecondsForDistance(Math.hypot(
            march.destination.x - march.origin.x,
            march.destination.y - march.origin.y,
          ), march.units, faction);
      // Pause at the destination for one simulation boundary so the orchestration
      // layer can resolve combat/capture before any return leg is advanced.
      nextMarches.push({
        ...march,
        status: "returning",
        remainingSeconds: returnTime,
        pathTileKeys: returnPath.length > 0 ? returnPath : undefined,
      });
    } else {
      recordReturn({ ...march, remainingSeconds: 0 });
    }
  }

  const factions = state.factions.map((faction) => {
    const units = returnedUnits.get(faction.id);
    const cargo = returnedCargo.get(faction.id);
    if (!units && !cargo) return faction;
    const nextUnits = { ...faction.units };
    for (const [unitType, count] of Object.entries(units ?? {})) {
      nextUnits[unitType] = (nextUnits[unitType] ?? 0) + count;
    }
    const resources = { ...faction.resources };
    for (const resource of RESOURCE_KEYS) {
      resources[resource] += cargo?.[resource] ?? 0;
    }
    return { ...faction, units: nextUnits, resources };
  });

  const territories = state.territories.map((territory) => {
    const returned = returnedSettlementUnits.get(territory.id);
    if (!returned || !territory.combatState) return territory;
    const localGarrison = { ...territory.combatState.localGarrison };
    for (const [unitType, count] of Object.entries(returned)) {
      localGarrison[unitType as UnitType] = (localGarrison[unitType as UnitType] ?? 0) + count;
    }
    return {
      ...territory,
      combatState: {
        ...territory.combatState,
        localGarrison: {
          spearman: localGarrison.spearman ?? 0,
          archer: localGarrison.archer ?? 0,
          cavalry: localGarrison.cavalry ?? 0,
          ram: localGarrison.ram ?? 0,
          catapult: localGarrison.catapult ?? 0,
        },
      },
    };
  });

  // elapsedSeconds is advanced by the central simulation clock (economy tick),
  // so this subsystem only advances its own timers.
  return {
    state: { ...state, factions, territories, marches: nextMarches },
    events,
  };
}

/** Adds battle/scouting loot to an active march before its return is processed. */
export function setMarchCargo(
  state: GameState,
  marchId: string,
  cargo: Partial<ResourceAmounts>,
): GameState {
  const march = state.marches.find((item) => item.id === marchId);
  if (!march) throw new Error(`Unknown march: ${marchId}.`);
  const nextCargo = cloneCargo(march.cargo);
  for (const resource of RESOURCE_KEYS) {
    const amount = cargo[resource] ?? 0;
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error(`Invalid cargo amount for ${resource}.`);
    }
    nextCargo[resource] = amount;
  }
  return {
    ...state,
    marches: state.marches.map((item) => item.id === marchId ? { ...item, cargo: nextCargo } : item),
  };
}
