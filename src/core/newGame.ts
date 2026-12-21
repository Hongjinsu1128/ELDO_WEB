import { initializeAIFactions } from "./aiFactions";
import type { FactionGameState, GameState, TerritoryState } from "./storage";
import { GAME_STATE_SCHEMA_VERSION } from "./storage";
import { generateContinentalWorld } from "./worldGen";
import { NEUTRAL_VILLAGE_GARRISON } from "./legacy";

export interface NewGameOptions {
  /** Seed is supplied by the caller so Core stays pure (no clock/random access). */
  readonly seed: string;
}

/**
 * ⚠ PROVISIONAL / OPEN: the setting doc does not define starting resources.
 * These values only let a new game start and queue its first buildings; replace after balance design.
 */
export const PROVISIONAL_START_RESOURCES = {
  wood: 500,
  stone: 300,
  iron: 200,
  food: 300,
  gold: 100,
} as const;

/** Builds a complete GameState from a seeded world: capitals, neutral villages and ruins. The player starts with five spearmen; AI factions start without troops or buildings. */
export function createInitialState(options: NewGameOptions): GameState {
  const world = generateContinentalWorld(options.seed, { terrainRevision: "v3" });

  const factions: FactionGameState[] = world.factionSpawns.map((spawn) => ({
    id: spawn.factionId,
    // House names are undefined in the setting doc; use the ID until they are defined.
    name: spawn.factionId,
    prestige: 0,
    resources: { ...PROVISIONAL_START_RESOURCES },
    queues: { buildings: [], units: [] },
    legacyProgress: { houseLegacyLevels: {}, imperialLegacyIds: [] },
    relicEffects: [],
    units: spawn.isPlayer ? { spearman: 5 } : {},
    buildings: {},
  }));

  const territories: TerritoryState[] = [
    ...world.factionSpawns.map((spawn): TerritoryState => ({
      id: `capital_${spawn.factionId}`,
      ownerFactionId: spawn.factionId,
      position: { ...spawn.position },
      kind: "capital",
    })),
    ...world.villages.map((village): TerritoryState => ({
      id: village.id,
      ownerFactionId: null,
      position: { ...village.position },
      kind: "village",
      houseLegacyId: village.houseLegacyId,
    })),
    ...world.ruins.map((ruin): TerritoryState => ({
      id: ruin.id,
      ownerFactionId: null,
      position: { ...ruin.position },
      kind: "ruin",
      imperialLegacyId: ruin.imperialLegacy.id,
    })),
  ];

  const playerSpawn = world.factionSpawns.find((spawn) => spawn.isPlayer);
  if (!playerSpawn) throw new Error("Generated world has no player spawn.");

  // Every generated settlement now receives an explicit local Combat V2 state.
  // During the cutover bridge, capital values mirror the legacy faction wallet/units;
  // non-capitals start with their own local garrisons; no faction-wide data is inherited.
  const territoriesWithCombatState = territories.map((territory): TerritoryState => {
    const isCapital = territory.kind === "capital" && territory.ownerFactionId !== null;
    const faction = isCapital
      ? factions.find((entry) => entry.id === territory.ownerFactionId)
      : undefined;
    const tile = world.tiles.find((entry) =>
      entry.x === territory.position.x && entry.y === territory.position.y);
    if (!tile) throw new Error(`Missing generated terrain for settlement ${territory.id}.`);
    const combatTerrain = tile.terrain === "forest" || tile.terrain === "jungle"
      ? "forest"
      : tile.terrain === "highland" || tile.terrain === "mountain"
        || tile.terrain === "snow_mountain" || tile.terrain === "desert_mountain"
        ? "highland"
        : tile.terrain === "snowfield" || tile.terrain === "tundra"
          ? "snow"
          : "plains";
    const localBuildings = { ...(faction?.buildings ?? {}) };
    return {
      ...territory,
      economyState: {
        resources: isCapital && faction ? { ...faction.resources } : { ...{"wood":0,"stone":0,"iron":0,"food":0,"gold":0} },
        storageCapacity: { ...{"wood":800,"stone":800,"iron":800,"food":800,"gold":800} },
        population: isCapital ? 1000 : territory.kind === "village" ? 250 : 0,
        lordCastleLevel: isCapital ? 1 : 0,
        buildingQueue: [],
        unitQueue: [],
      },
      combatState: {
        loyalty: isCapital || territory.kind !== "village" ? 100 : 0,
        loyaltyRecoveryProgressSeconds: 0,
        localGarrison: {
          spearman: faction?.units.spearman ?? (territory.kind === "village" ? NEUTRAL_VILLAGE_GARRISON.spearman : 0),
          archer: faction?.units.archer ?? (territory.kind === "village" ? NEUTRAL_VILLAGE_GARRISON.archer : 0),
          cavalry: faction?.units.cavalry ?? 0,
          ram: faction?.units.ram ?? 0,
          catapult: faction?.units.catapult ?? 0,
        },
        localBuildings,
        wallLevel: localBuildings.wall ?? 0,
        captureProtection: { protected: false, reason: null, source: null },
        occupation: null,
        combatTerrain,
      },
    };
  });

  return initializeAIFactions({
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    chronicle: [],
    worldSeed: options.seed,
    worldGenerationVersion: "continental-v3",
    worldWidth: world.width,
    worldHeight: world.height,
    worldTiles: world.tiles.map((tile) => {
      const territory = territories.find((entry) => entry.position.x === tile.x && entry.position.y === tile.y);
      return { ...tile, ownerFactionId: territory?.ownerFactionId ?? null };
    }),
    elapsedSeconds: 0,
    factions,
    marches: [],
    resourceTransports: [],
    territories: territoriesWithCombatState,
  }, playerSpawn.factionId);
}
