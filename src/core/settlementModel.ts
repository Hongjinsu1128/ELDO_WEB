import type { BuildingType, ResourceAmounts } from "./types";
import type { BuildingQueueEntry, FactionGameState, GameState, TerritoryState, UnitQueueEntry } from "./storage";

/**
 * Read-only bridge from the legacy faction-wide schema-v3 model to settlement UI.
 *
 * This is deliberately a projection, not persisted settlement state. Existing
 * faction buildings/queues/resources are attributed to the capital for display
 * only. Non-capital settlements are shown as having no local facilities until
 * the approved schema-v4/G4 migration introduces authoritative local state.
 */
export interface SettlementProjection {
  readonly territoryId: string;
  readonly ownerFactionId: string | null;
  readonly position: Readonly<{ x: number; y: number }>;
  readonly kind: TerritoryState["kind"];
  readonly isCapital: boolean;
  readonly buildingLevels: Readonly<Partial<Record<BuildingType, number>>>;
  readonly buildingQueue: readonly BuildingQueueEntry[];
  readonly unitQueue: readonly UnitQueueEntry[];
  /** Legacy faction wallet, not a settlement-local stockpile. Capital only. */
  readonly sharedFactionResources: Readonly<ResourceAmounts> | null;
  readonly compatibilityMode: "capital_legacy_projection" | "empty_non_capital_projection" | "unowned";
}

function findFaction(state: GameState, factionId: string | null): FactionGameState | undefined {
  return factionId === null ? undefined : state.factions.find((faction) => faction.id === factionId);
}

/** Returns a stable territory-ordered projection without mutating or extending GameState. */
export function projectSettlements(state: GameState): SettlementProjection[] {
  return state.territories.map((territory): SettlementProjection => {
    const faction = findFaction(state, territory.ownerFactionId);
    const isCapital = territory.kind === "capital" && faction !== undefined;
    if (!faction) {
      return {
        territoryId: territory.id,
        ownerFactionId: territory.ownerFactionId,
        position: { ...territory.position },
        kind: territory.kind,
        isCapital: territory.kind === "capital",
        buildingLevels: {},
        buildingQueue: [],
        unitQueue: [],
        sharedFactionResources: null,
        compatibilityMode: "unowned",
      };
    }
    if (!isCapital) {
      return {
        territoryId: territory.id,
        ownerFactionId: territory.ownerFactionId,
        position: { ...territory.position },
        kind: territory.kind,
        isCapital: false,
        buildingLevels: {},
        buildingQueue: [],
        unitQueue: [],
        sharedFactionResources: null,
        compatibilityMode: "empty_non_capital_projection",
      };
    }
    return {
      territoryId: territory.id,
      ownerFactionId: territory.ownerFactionId,
      position: { ...territory.position },
      kind: territory.kind,
      isCapital: true,
      buildingLevels: { ...(faction.buildings ?? {}) },
      buildingQueue: faction.queues.buildings.map((entry) => ({ ...entry })),
      unitQueue: faction.queues.units.map((entry) => ({ ...entry })),
      sharedFactionResources: { ...faction.resources },
      compatibilityMode: "capital_legacy_projection",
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
