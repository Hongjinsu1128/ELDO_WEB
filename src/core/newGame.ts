import { initializeAIFactions } from "./aiFactions";
import type { FactionGameState, GameState, TerritoryState } from "./storage";
import { GAME_STATE_SCHEMA_VERSION } from "./storage";
import { generateContinentalWorld } from "./worldGen";
import { PROVISIONAL_START_RESOURCES } from "./balance";
export { PROVISIONAL_START_RESOURCES } from "./balance";

export interface NewGameOptions {
  /** Seed is supplied by the caller so Core stays pure (no clock/random access). */
  readonly seed: string;
}

/** Builds a complete GameState/** Builds a complete GameState from a seeded world: capitals, neutral villages and ruins. No units or buildings yet. */
export function createInitialState(options: NewGameOptions): GameState {
  const world = generateContinentalWorld(options.seed);

  const factions: FactionGameState[] = world.factionSpawns.map((spawn) => ({
    id: spawn.factionId,
    // House names are undefined in the setting doc; use the ID until they are defined.
    name: spawn.factionId,
    prestige: 0,
    resources: { ...PROVISIONAL_START_RESOURCES },
    queues: { buildings: [], units: [] },
    legacyProgress: { houseLegacyLevels: {}, imperialLegacyIds: [] },
    relicEffects: [],
    units: {},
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
    worldGenerationVersion: "continental-v2",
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
