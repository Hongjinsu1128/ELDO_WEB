import type { ResourceAmounts } from "./types";
import type { GameState, ResourceTransportState, TerritoryState } from "./storage";

export const RESOURCE_TRANSPORT_RULES = {
  cargoCapacityPerMarketLevel: 500,
  travelSecondsPerTile: 60,
  minimumTravelSeconds: 60,
} as const;

const RESOURCE_KEYS = ["wood", "stone", "iron", "food", "gold"] as const;

function emptyCargo(): ResourceAmounts {
  return { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
}

function cargoTotal(cargo: ResourceAmounts): number {
  return RESOURCE_KEYS.reduce((total, resource) => total + cargo[resource], 0);
}

function assertCargo(cargo: Partial<ResourceAmounts>): ResourceAmounts {
  const normalized = emptyCargo();
  for (const resource of RESOURCE_KEYS) {
    const amount = cargo[resource] ?? 0;
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error(`Transport cargo ${resource} must be a non-negative safe integer.`);
    }
    normalized[resource] = amount;
  }
  if (cargoTotal(normalized) <= 0) throw new Error("A resource transport must carry at least one resource.");
  return normalized;
}

function getSettlement(state: GameState, settlementId: string, factionId: string): TerritoryState {
  const settlement = state.territories.find((territory) => territory.id === settlementId);
  if (!settlement || settlement.ownerFactionId !== factionId
    || !settlement.economyState || !settlement.combatState) {
    throw new Error("Both transport settlements must be owned and have local economy state.");
  }
  return settlement;
}

function reservedCargoForSettlement(
  state: GameState,
  settlementId: string,
  resource: keyof ResourceAmounts,
): number {
  return (state.resourceTransports ?? []).reduce((total, transport) => {
    if (transport.status === "outbound" && transport.destinationSettlementId === settlementId) {
      return total + transport.cargo[resource];
    }
    if (transport.originSettlementId === settlementId) return total + transport.cargo[resource];
    return total;
  }, 0);
}

/** Storage space reserved by cargo already committed to or from this settlement. */
export function getReservedTransportStorage(
  state: GameState,
  settlementId: string,
  resource: keyof ResourceAmounts,
): number {
  return reservedCargoForSettlement(state, settlementId, resource);
}

export function dispatchResourceTransport(
  state: GameState,
  factionId: string,
  originSettlementId: string,
  destinationSettlementId: string,
  cargoInput: Partial<ResourceAmounts>,
  transportId: string,
): GameState {
  if (!transportId.trim()) throw new Error("Transport ID must not be empty.");
  if ((state.resourceTransports ?? []).some((transport) => transport.id === transportId)) {
    throw new Error(`Duplicate transport ID: ${transportId}.`);
  }
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  if (originSettlementId === destinationSettlementId) {
    throw new Error("Transport origin and destination must be different settlements.");
  }
  const origin = getSettlement(state, originSettlementId, factionId);
  const destination = getSettlement(state, destinationSettlementId, factionId);
  const cargo = assertCargo(cargoInput);
  const marketLevel = origin.combatState!.localBuildings.trading_post ?? 0;
  if (marketLevel < 1) throw new Error("A completed market is required at the transport origin.");
  const capacity = marketLevel * RESOURCE_TRANSPORT_RULES.cargoCapacityPerMarketLevel;
  if (cargoTotal(cargo) > capacity) {
    throw new Error(`Transport cargo exceeds the origin market capacity of ${capacity}.`);
  }

  for (const resource of RESOURCE_KEYS) {
    if (cargo[resource] > origin.economyState!.resources[resource]) {
      throw new Error(`Insufficient ${resource} at the transport origin.`);
    }
    const originReserved = reservedCargoForSettlement(state, origin.id, resource);
    if (origin.economyState!.resources[resource] + originReserved > origin.economyState!.storageCapacity[resource]) {
      throw new Error(`Origin storage reservation is already over capacity for ${resource}.`);
    }
    const destinationReserved = (state.resourceTransports ?? []).reduce((total, transport) =>
      total + (transport.status === "outbound" && transport.destinationSettlementId === destination.id
        ? transport.cargo[resource] : 0), 0);
    if (destination.economyState!.resources[resource] + destinationReserved + cargo[resource]
      > destination.economyState!.storageCapacity[resource]) {
      throw new Error(`Destination has insufficient reserved storage capacity for ${resource}.`);
    }
  }

  const distance = Math.abs(origin.position.x - destination.position.x)
    + Math.abs(origin.position.y - destination.position.y);
  const travelSeconds = Math.max(
    RESOURCE_TRANSPORT_RULES.minimumTravelSeconds,
    distance * RESOURCE_TRANSPORT_RULES.travelSecondsPerTile,
  );
  const originResources = { ...origin.economyState!.resources };
  for (const resource of RESOURCE_KEYS) originResources[resource] -= cargo[resource];
  const transport: ResourceTransportState = {
    id: transportId,
    factionId,
    originSettlementId,
    destinationSettlementId,
    cargo,
    status: "outbound",
    remainingSeconds: travelSeconds,
    travelSeconds,
  };
  const territories = state.territories.map((territory) => territory.id === origin.id
    ? { ...territory, economyState: { ...origin.economyState!, resources: originResources } }
    : territory);
  return {
    ...state,
    territories,
    resourceTransports: [...(state.resourceTransports ?? []), transport],
  };
}

function addCargo(territory: TerritoryState, cargo: ResourceAmounts): TerritoryState {
  if (!territory.economyState) return territory;
  const resources = { ...territory.economyState.resources };
  for (const resource of RESOURCE_KEYS) {
    if (resources[resource] + cargo[resource] > territory.economyState.storageCapacity[resource]) {
      throw new Error(`Reserved transport arrival exceeded ${resource} storage capacity.`);
    }
    resources[resource] += cargo[resource];
  }
  return { ...territory, economyState: { ...territory.economyState, resources } };
}

/** Advances convoys in stable ID order; arrival and return are deterministic and idempotent per tick. */
export interface ResourceTransportEvent {
  readonly transportId: string;
  readonly factionId: string;
  readonly settlementId: string;
  readonly kind: "delivered" | "returned" | "lost";
}

export function tickResourceTransportsDetailed(state: GameState, dtSeconds: number): { state: GameState; events: ResourceTransportEvent[] } {
  const events: ResourceTransportEvent[] = [];
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new Error("Transport delta must be a finite, non-negative number of seconds.");
  }
  if (dtSeconds === 0 || !(state.resourceTransports?.length)) return { state, events };
  let territories = [...state.territories];
  const remaining: ResourceTransportState[] = [];
  const transports = [...state.resourceTransports].sort((a, b) => a.id.localeCompare(b.id));

  for (const transport of transports) {
    const nextSeconds = Math.max(0, transport.remainingSeconds - dtSeconds);
    if (nextSeconds > 0) {
      remaining.push({ ...transport, remainingSeconds: nextSeconds });
      continue;
    }
    const originIndex = territories.findIndex((territory) => territory.id === transport.originSettlementId);
    const destinationIndex = territories.findIndex((territory) => territory.id === transport.destinationSettlementId);
    const origin = territories[originIndex];
    const destination = territories[destinationIndex];
    if (transport.status === "outbound") {
      if (destination?.ownerFactionId === transport.factionId && destination.economyState) {
        territories[destinationIndex] = addCargo(destination, transport.cargo);
        events.push({ transportId: transport.id, factionId: transport.factionId, settlementId: transport.destinationSettlementId, kind: "delivered" });
      } else if (origin?.ownerFactionId === transport.factionId && origin.economyState) {
        remaining.push({ ...transport, status: "returning", remainingSeconds: transport.travelSeconds });
      } else {
        events.push({ transportId: transport.id, factionId: transport.factionId, settlementId: transport.destinationSettlementId, kind: "lost" });
      }
      continue;
    }
    if (origin?.ownerFactionId === transport.factionId && origin.economyState) {
      territories[originIndex] = addCargo(origin, transport.cargo);
      events.push({ transportId: transport.id, factionId: transport.factionId, settlementId: transport.originSettlementId, kind: "returned" });
    } else {
      events.push({ transportId: transport.id, factionId: transport.factionId, settlementId: transport.originSettlementId, kind: "lost" });
    }
  }

  return { state: { ...state, territories, resourceTransports: remaining }, events };
}

export function tickResourceTransports(state: GameState, dtSeconds: number): GameState {
  return tickResourceTransportsDetailed(state, dtSeconds).state;
}
