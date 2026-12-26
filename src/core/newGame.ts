import { CAMPAIGN_BALANCE } from "./balance/campaignBalance";
import { initializeAIFactions } from "./aiFactions";
import type { FactionGameState, GameState, TerritoryState } from "./storage";
import { GAME_STATE_SCHEMA_VERSION } from "./storage";
import { generateContinentalWorld } from "./worldGen";

export const MAP_SIZE_PRESETS = {
  small: { width: 64, height: 64, defaultFactions: 6, minFactions: 4, maxFactions: 8 },
  medium: { width: 96, height: 96, defaultFactions: 12, minFactions: 8, maxFactions: 16 },
  large: { width: 128, height: 128, defaultFactions: 20, minFactions: 12, maxFactions: 24 },
} as const;
export type MapSize = keyof typeof MAP_SIZE_PRESETS;
export type Difficulty = "beginner" | "intermediate" | "advanced";
export const STRONG_AI_RATIO = { beginner: 0.2, intermediate: 0.5, advanced: 0.8 } as const;

export interface NewGameOptions {
  readonly mapSize?: MapSize;
  readonly difficulty?: Difficulty;
  /** Total factions, including the player. */
  readonly factionCount?: number;
  /** Seed is supplied by the caller so Core stays pure (no clock/random access). */
  readonly seed: string;
}

/**
 * ⚠ PROVISIONAL / OPEN: the setting doc does not define starting resources.
 * These values only let a new game start and queue its first buildings; replace after balance design.
 */
export const PROVISIONAL_START_RESOURCES = CAMPAIGN_BALANCE.start.resources;

const FANTASY_HOUSES = ["아르켄", "벨로르", "세르딘", "칼드라", "루메인", "드라벤", "에르실", "바르칸", "네르시아", "라비엔", "크로반", "실베른", "모르가르", "테르온", "이르델", "브라스틴", "오르벨", "페르카스", "미르덴", "카르시온"] as const;

/** Stable display names; internal faction IDs remain unchanged for saves and commands. */
export function getFactionDisplayName(id: string, name: string): string {
  const match = /^ai_(\d+)$/.exec(id);
  if (!match || name !== id) return name;
  const index = Math.max(0, Number(match[1]) - 1);
  return FANTASY_HOUSES[index % FANTASY_HOUSES.length] + (index >= FANTASY_HOUSES.length ? " " + (Math.floor(index / FANTASY_HOUSES.length) + 1) + "가문" : "");
}

/** Builds a complete GameState from a seeded world: capitals, neutral villages and ruins. All factions start without troops or buildings. */
export function createInitialState(options: NewGameOptions): GameState {
  const preset = options.mapSize ? MAP_SIZE_PRESETS[options.mapSize] : undefined;
  const factionCount = options.factionCount ?? preset?.defaultFactions;
  if (preset && factionCount !== undefined && (!Number.isInteger(factionCount) || factionCount < preset.minFactions || factionCount > preset.maxFactions)) {
    throw new Error("Faction count is outside the selected map size range.");
  }
  const world = generateContinentalWorld(options.seed, {
    terrainRevision: "v3", width: preset?.width, height: preset?.height,
    aiFactionCount: factionCount === undefined ? undefined : factionCount - 1,
  });

  const aiIds = world.factionSpawns.filter(s => !s.isPlayer).map(s => s.factionId).sort((a,b) => {
    const score = (id: string) => { let h = 2166136261; for (const c of options.seed + ":" + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
    return score(a) - score(b) || a.localeCompare(b);
  });
  const strongIds = new Set(aiIds.slice(0, Math.round(aiIds.length * STRONG_AI_RATIO[options.difficulty ?? "intermediate"])));
  const factions: FactionGameState[] = world.factionSpawns.map((spawn) => ({
    strongAi: strongIds.has(spawn.factionId),
    id: spawn.factionId,
    name: getFactionDisplayName(spawn.factionId, spawn.factionId),
    prestige: 0,
    legacyProgress: { houseLegacyLevels: {}, imperialLegacyIds: [] },
    relicEffects: [],
  }));

  const territories: Array<Omit<TerritoryState, "economyState" | "combatState">> = [
    ...world.factionSpawns.map((spawn): Omit<TerritoryState, "economyState" | "combatState"> => ({
      id: `capital_${spawn.factionId}`,
      ownerFactionId: spawn.factionId,
      position: { ...spawn.position },
      kind: "capital",
    })),
    ...world.villages.map((village): Omit<TerritoryState, "economyState" | "combatState"> => ({
      id: village.id,
      ownerFactionId: null,
      position: { ...village.position },
      kind: "village",
      houseLegacyId: village.houseLegacyId,
    })),
    ...world.ruins.map((ruin): Omit<TerritoryState, "economyState" | "combatState"> => ({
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
  // All economic and military state is born directly on each settlement in schema v4.
  let villageIndex = 0;
  const tierCycle = CAMPAIGN_BALANCE.neutralVillages.flatMap(tier => Array.from({length:tier.weight},()=>tier));
  const territoriesWithCombatState: TerritoryState[] = territories.map((territory): TerritoryState => {
    const isCapital = territory.kind === "capital" && territory.ownerFactionId !== null;
    const spawn = isCapital
      ? world.factionSpawns.find((entry) => entry.factionId === territory.ownerFactionId)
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
    const neutralTier = territory.kind === "village" && territory.ownerFactionId === null
      ? tierCycle[(villageIndex++ * 7) % tierCycle.length] : undefined;
    const localBuildings: Partial<Record<import("./types").BuildingType, number>> = neutralTier?.wall ? { wall: neutralTier.wall } : {};
    return {
      ...territory,
      economyState: {
        resources: isCapital ? { ...PROVISIONAL_START_RESOURCES } : { ...{"wood":0,"stone":0,"iron":0,"food":0,"gold":0} },
        storageCapacity: { ...CAMPAIGN_BALANCE.start.storage },
        population: isCapital ? CAMPAIGN_BALANCE.start.capitalPopulation : neutralTier?.population ?? 0,
        lordCastleLevel: isCapital ? 1 : 0,
        buildingQueue: [],
        unitQueue: [],
      },
      combatState: {
        loyalty: neutralTier?.loyalty ?? 100,
        loyaltyRecoveryProgressSeconds: 0,
        localGarrison: {
          spearman: isCapital ? CAMPAIGN_BALANCE.start.spearmen : neutralTier?.spearman ?? 0,
          archer: neutralTier?.archer ?? 0,
          cavalry: neutralTier?.cavalry ?? 0,
          ram: 0,
          catapult: 0,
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
