import { RESOURCE_TYPES, type ResourceType } from "../types";
import type { GameState, TerritoryState } from "../storage";
import { COMBAT_UNIT_IDS } from "./parameters";
import { decimalToQ } from "./fixedPoint";
import type {
  CanonicalBuildingId, CombatTerrain, TerritoryCombatState, UnitStack,
} from "./types";
import type { CombatWorldState } from "./settlementTypes";
import { NEUTRAL_VILLAGE_GARRISON } from "../legacy";

const ZERO_RESOURCES_Q: Readonly<Record<ResourceType, bigint>> = {
  wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n,
};

function toCombatTerrain(terrain: string | undefined): CombatTerrain {
  if (terrain === "forest" || terrain === "jungle") return "forest";
  if (terrain === "highland" || terrain === "mountain"
    || terrain === "snow_mountain" || terrain === "desert_mountain") return "highland";
  if (terrain === "snowfield" || terrain === "tundra") return "snow";
  return "plains";
}

function localStateFor(state: GameState, territory: TerritoryState) {
  const faction = territory.ownerFactionId === null
    ? undefined
    : state.factions.find((entry) => entry.id === territory.ownerFactionId);
  const tile = state.worldTiles.find((entry) =>
    entry.x === territory.position.x && entry.y === territory.position.y);
  const legacyCapital = territory.kind === "capital" ? faction : undefined;
  return {
    loyalty: territory.combatState?.loyalty ?? 100,
    loyaltyRecoveryProgressSeconds: territory.combatState?.loyaltyRecoveryProgressSeconds ?? 0,
    localGarrison: territory.combatState?.localGarrison ?? {
      spearman: legacyCapital?.units.spearman ?? (territory.kind === "village" ? NEUTRAL_VILLAGE_GARRISON.spearman : 0),
      archer: legacyCapital?.units.archer ?? (territory.kind === "village" ? NEUTRAL_VILLAGE_GARRISON.archer : 0),
      cavalry: legacyCapital?.units.cavalry ?? 0,
      ram: legacyCapital?.units.ram ?? 0,
      catapult: legacyCapital?.units.catapult ?? 0,
    },
    localBuildings: territory.combatState?.localBuildings ?? (legacyCapital?.buildings ?? {}),
    wallLevel: territory.combatState?.wallLevel ?? legacyCapital?.buildings?.wall ?? 0,
    captureProtection: territory.combatState?.captureProtection
      ?? { protected: false, reason: null, source: null },
    occupation: territory.combatState?.occupation ?? null,
    combatTerrain: territory.combatState?.combatTerrain ?? toCombatTerrain(tile?.terrain),
    visualTerrainId: tile?.terrain ?? "unknown",
  };
}

/**
 * Builds the canonical V2 combat world from the persisted settlement-local
 * GameState fields. Legacy schema-v3 snapshots are projected capital-only:
 * no non-capital garrison, building or faction wallet is fabricated.
 *
 * This adapter is pure. It does not mutate GameState and produces stable IDs
 * and ordering so the same snapshot always yields the same combat world.
 */
export function createCombatWorldFromGameState(state: GameState): CombatWorldState {
  const factions: Record<string, CombatWorldState["factions"][string]> = {};
  for (const faction of state.factions) {
    const owned = state.territories.filter((territory) => territory.ownerFactionId === faction.id
      && territory.economyState !== undefined);
    const resources = { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
    if (owned.length > 0) {
      for (const territory of owned) {
        for (const resource of RESOURCE_TYPES) resources[resource] += territory.economyState!.resources[resource];
      }
    } else {
      // Read-only bridge for legacy snapshots that have not acquired local economy records.
      Object.assign(resources, faction.resources);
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
    const local = localStateFor(state, territory);
    const localGarrison: UnitStack[] = [];
    const stackOwnerId = territory.ownerFactionId ?? (territory.kind === "village" ? `neutral:${territory.id}` : null);
    if (stackOwnerId !== null && stackOwnerId.startsWith("neutral:")) {
      factions[stackOwnerId] = {
        factionId: stackOwnerId,
        resourcesQ: { ...ZERO_RESOURCES_Q },
        reservedResourcesQ: { ...ZERO_RESOURCES_Q },
      };
    }
    if (stackOwnerId !== null) {
      for (const unitId of COMBAT_UNIT_IDS) {
        const quantity = local.localGarrison[unitId] ?? 0;
        if (!Number.isSafeInteger(quantity) || quantity < 0) {
          throw new RangeError(`Invalid local garrison quantity at ${territory.id}: ${unitId}`);
        }
        if (quantity === 0) continue;
        const stackId = `garrison:${territory.id}:${unitId}`;
        const stack: UnitStack = {
          stackId,
          ownerFactionId: stackOwnerId,
          unitId,
          quantity,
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
