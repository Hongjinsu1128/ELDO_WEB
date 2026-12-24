import type { BuildingType, ResourceAmounts } from "./types";
import type { BuildingQueueEntry, GameState, TerritoryState, UnitQueueEntry } from "./storage";

/**
 * Stable settlement UI projection. New games read persisted local stockpiles,
 * buildings and queues directly. Schema v4 has no faction-wide economy mirror.
 */
export interface SettlementProjection {
  readonly territoryId: string;
  readonly ownerFactionId: string | null;
  readonly position: Readonly<{ x: number; y: number }>;
  readonly kind: TerritoryState["kind"];
  readonly isCapital: boolean;
  readonly buildingLevels: Readonly<Partial<Record<BuildingType, number>>>;
  /** Settlement-owned stockpile; null only for legacy states not yet initialized. */
  readonly resources: Readonly<ResourceAmounts> | null;
  readonly storageCapacity: Readonly<ResourceAmounts> | null;
  readonly population: number;
  readonly lordCastleLevel: number;
  readonly buildingQueue: readonly BuildingQueueEntry[];
  readonly unitQueue: readonly UnitQueueEntry[];
  readonly compatibilityMode: "settlement_local" | "unowned";
}

/** Returns a stable territory-ordered projection without legacy faction fallbacks. */
export function projectSettlements(state: GameState): SettlementProjection[] {
  return state.territories.map((territory): SettlementProjection => {
    const local = territory.economyState;
    return {
      territoryId: territory.id,
      ownerFactionId: territory.ownerFactionId,
      position: { ...territory.position },
      kind: territory.kind,
      isCapital: territory.kind === "capital" && territory.ownerFactionId !== null,
      buildingLevels: { ...(territory.combatState?.localBuildings ?? {}) },
      resources: local ? { ...local.resources } : null,
      storageCapacity: local ? { ...local.storageCapacity } : null,
      population: local?.population ?? 0,
      lordCastleLevel: local?.lordCastleLevel ?? 0,
      buildingQueue: local?.buildingQueue.map((entry) => ({ ...entry })) ?? [],
      unitQueue: local?.unitQueue.map((entry) => ({ ...entry })) ?? [],
      compatibilityMode: territory.ownerFactionId === null ? "unowned" : "settlement_local",
    };
  });
}

/** Convenience lookup used by settlement detail screens. */
export function getSettlementProjection(
  state: GameState,
  territoryId: string,
): SettlementProjection | undefined {
  return projectSettlements(state).find((settlement) => settlement.territoryId === territoryId);
}
