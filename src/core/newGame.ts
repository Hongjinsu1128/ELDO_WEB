import { initializeAIFactions } from "./aiFactions";
import type { FactionGameState, GameState, TerritoryState } from "./storage";
import { GAME_STATE_SCHEMA_VERSION } from "./storage";
import { generateContinentalWorld } from "./worldGen";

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
    territories,
  }, playerSpawn.factionId);
}
