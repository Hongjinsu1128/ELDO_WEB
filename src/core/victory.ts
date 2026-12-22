import { appendChronicle } from "./chronicle";
import { CLIMATE_ZONES, type ClimateZone } from "./types";
import type { GameState, VictoryState } from "./storage";
import { generateWorld } from "./worldGen";

export interface HegemonyVictoryEligibility {
  eligible: boolean;
  factionId: string;
  isKing: boolean;
  controlledRegions: ClimateZone[];
  requiredRegions: readonly ClimateZone[];
  controlledTerritoryCount: number;
  remainingHostileFactionIds: string[];
  defeatedFactionIds: string[];
}

function getVassalCoalition(state: GameState, kingFactionId: string): Set<string> {
  const coalition = new Set<string>([kingFactionId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const relation of state.vassalRelations ?? []) {
      if (coalition.has(relation.overlordFactionId) && !coalition.has(relation.vassalFactionId)) {
        coalition.add(relation.vassalFactionId);
        changed = true;
      }
    }
  }
  return coalition;
}

/**
 * Checks continental hegemony after coronation.
 * A region is represented as one of the four climate zones from the setting/world generator.
 * The king's direct and vassal territories collectively represent regional control.
 * Every hostile faction must have lost all territories and have no active march.
 */
export function checkHegemonyVictory(state: GameState, factionId: string): HegemonyVictoryEligibility {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  const coalition = getVassalCoalition(state, factionId);
  const world = generateWorld(state.worldSeed);
  const climateByPosition = new Map(world.tiles.map((tile) => [`${tile.x},${tile.y}`, tile.climateZone]));
  const controlled = state.territories.filter((territory) =>
    territory.ownerFactionId !== null && coalition.has(territory.ownerFactionId));
  const controlledRegions = CLIMATE_ZONES.filter((zone) => controlled.some((territory) =>
    climateByPosition.get(`${territory.position.x},${territory.position.y}`) === zone));
  const hostileFactions = state.factions.filter((item) => !coalition.has(item.id));
  const remainingHostileFactionIds = hostileFactions
    .filter((hostile) => state.territories.some((territory) => territory.ownerFactionId === hostile.id)
      || state.marches.some((march) => march.factionId === hostile.id))
    .map((hostile) => hostile.id);
  const defeatedFactionIds = hostileFactions
    .filter((hostile) => !remainingHostileFactionIds.includes(hostile.id))
    .map((hostile) => hostile.id);

  return {
    eligible: Boolean(faction.isKing)
      && controlledRegions.length === CLIMATE_ZONES.length
      && remainingHostileFactionIds.length === 0,
    factionId,
    isKing: Boolean(faction.isKing),
    controlledRegions,
    requiredRegions: CLIMATE_ZONES,
    controlledTerritoryCount: controlled.length,
    remainingHostileFactionIds,
    defeatedFactionIds,
  };
}

/** Stores the first achieved victory as immutable, serializable chronology data. */
export function recordHegemonyVictory(state: GameState): GameState {
  if (state.victory) return state;
  for (const faction of state.factions) {
    if (!faction.isKing) continue;
    const eligibility = checkHegemonyVictory(state, faction.id);
    if (!eligibility.eligible) continue;
    const victory: VictoryState = {
      winnerFactionId: faction.id,
      achievedAtSeconds: state.elapsedSeconds,
      summary: {
        controlledRegions: [...eligibility.controlledRegions],
        controlledTerritoryCount: eligibility.controlledTerritoryCount,
        defeatedFactionIds: [...eligibility.defeatedFactionIds],
        elapsedSeconds: state.elapsedSeconds,
      },
    };
    return appendChronicle({ ...state, victory }, [{
      type: "hegemony_victory",
      primaryFactionId: faction.id,
      data: {
        controlledTerritoryCount: victory.summary.controlledTerritoryCount,
        defeatedFactionIds: [...victory.summary.defeatedFactionIds],
      },
    }]);
  }
  return state;
}

/**
 * Player defeat uses the same elimination boundary as hegemony:
 * no controlled territory and no surviving field march. A march in transit
 * keeps the campaign alive so a returning or conquering force can still recover.
 * This is derived from existing state and does not add a save-schema field.
 */
export function isPlayerDefeated(state: GameState): boolean {
  const player = state.factions.find((faction) => !faction.aiControlled);
  if (!player) return false;
  const controlsTerritory = state.territories.some((territory) => territory.ownerFactionId === player.id);
  const hasActiveMarch = state.marches.some((march) => march.factionId === player.id);
  return !controlsTerritory && !hasActiveMarch;
}
