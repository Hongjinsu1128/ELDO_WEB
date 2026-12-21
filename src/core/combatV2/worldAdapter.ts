import { RESOURCE_TYPES, type ResourceType } from "../types";
import type { GameState, TerritoryState } from "../storage";
import { COMBAT_UNIT_IDS } from "./parameters";
import { getHouseSpecialUnitDefinition, getSpecialUnitCombatProfile } from "../specialUnits";
import { decimalToQ } from "./fixedPoint";
import type {
  CanonicalBuildingId, TerritoryCombatState, UnitStack,
} from "./types";
import type { CombatWorldState } from "./settlementTypes";

const ZERO_RESOURCES_Q: Readonly<Record<ResourceType, bigint>> = {
  wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n,
};

function localStateFor(territory: TerritoryState) {
  const tileTerrain = territory.combatState.combatTerrain;
  return {
    loyalty: territory.combatState.loyalty,
    loyaltyRecoveryProgressSeconds: territory.combatState.loyaltyRecoveryProgressSeconds,
    localGarrison: territory.combatState.localGarrison,
    localBuildings: territory.combatState.localBuildings,
    wallLevel: territory.combatState.wallLevel,
    captureProtection: territory.combatState.captureProtection,
    occupation: territory.combatState.occupation,
    combatTerrain: tileTerrain,
    visualTerrainId: tileTerrain,
  };
}

/**
 * Builds the canonical V2 combat world from the persisted settlement-local
 * GameState fields. Schema v4 validation guarantees every territory has local data.
 *
 * This adapter is pure. It does not mutate GameState and produces stable IDs
 * and ordering so the same snapshot always yields the same combat world.
 */
export function createCombatWorldFromGameState(state: GameState): CombatWorldState {
  const factions: Record<string, CombatWorldState["factions"][string]> = {};
  for (const faction of state.factions) {
    const owned = state.territories.filter((territory) => territory.ownerFactionId === faction.id);
    const resources = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
    for (const territory of owned) {
      for (const resource of RESOURCE_TYPES) resources[resource] += territory.economyState.resources[resource];
    }
    const resourcesQ = Object.fromEntries(RESOURCE_TYPES.map((resource) =>
      [resource, decimalToQ(String(resources[resource]))])) as Record<ResourceType, bigint>;
    factions[faction.id] = {
      factionId: faction.id,
      resourcesQ,
      reservedResourcesQ: { ...ZERO_RESOURCES_Q },
    };
  }

  const unitStacks: Record<string, UnitStack> = {};
  const territories: Record<string, TerritoryCombatState> = {};
  for (const territory of state.territories) {
    const local = localStateFor(territory);
    const localGarrison: UnitStack[] = [];
    const stackOwnerId = territory.ownerFactionId ?? (territory.kind === "village" || territory.kind === "ruin" ? `neutral:${territory.id}` : null);
    if (stackOwnerId !== null && stackOwnerId.startsWith("neutral:")) {
      factions[stackOwnerId] = {
        factionId: stackOwnerId,
        resourcesQ: { ...ZERO_RESOURCES_Q },
        reservedResourcesQ: { ...ZERO_RESOURCES_Q },
      };
    }
    if (stackOwnerId !== null) {
      for (const [sourceUnitId, quantity] of Object.entries(local.localGarrison)) {
        if (!Number.isSafeInteger(quantity) || (quantity ?? 0) < 0) {
          throw new RangeError(`Invalid local garrison quantity at ${territory.id}: ${sourceUnitId}`);
        }
        if ((quantity ?? 0) === 0) continue;
        const unitId = COMBAT_UNIT_IDS.includes(sourceUnitId as typeof COMBAT_UNIT_IDS[number])
          ? sourceUnitId as typeof COMBAT_UNIT_IDS[number]
          : getSpecialUnitCombatProfile(sourceUnitId);
        if (!unitId) throw new Error(`Unsupported persisted garrison unit at ${territory.id}: ${sourceUnitId}`);
        const stackId = `garrison:${territory.id}:${sourceUnitId}`;
        const stack: UnitStack = {
          stackId,
          ownerFactionId: stackOwnerId,
          unitId,
          sourceUnitId,
          ...(getHouseSpecialUnitDefinition(sourceUnitId) ? { combatStats: getHouseSpecialUnitDefinition(sourceUnitId)!.stats } : {}),
          quantity: quantity ?? 0,
          sourceTerritoryId: territory.id,
          currentLocation: { ...territory.position },
          state: "garrison",
        };
        unitStacks[stackId] = stack;
        localGarrison.push(stack);
      }
    }
    const localBuildings = Object.fromEntries(
      Object.entries(local.localBuildings)
        .filter(([building, level]) => building !== "wall" && (level ?? 0) > 0),
    ) as Partial<Record<CanonicalBuildingId, number>>;
    territories[territory.id] = {
      territoryId: territory.id,
      ownerFactionId: territory.ownerFactionId,
      loyalty: local.loyalty,
      loyaltyRecoveryProgressSecondsQ: decimalToQ(String(local.loyaltyRecoveryProgressSeconds)),
      localGarrison,
      localBuildings,
      wallLevel: local.wallLevel,
      captureProtection: { ...local.captureProtection },
      occupation: local.occupation === null ? null : {
        occupyingFactionId: local.occupation.occupyingFactionId,
        sinceGameSecondQ: decimalToQ(String(local.occupation.sinceGameSecond)),
      },
      visualTerrainId: local.visualTerrainId,
      combatTerrainId: local.combatTerrain,
    };
  }

  return {
    revision: 0,
    factions,
    territories,
    unitStacks,
    reservations: {},
    territoryLocks: {},
    appliedBattles: {},
    chronicle: [],
  };
}
