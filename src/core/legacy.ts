import { HOUSE_LEGACY_DEFINITIONS, UNIT_TYPE_LIST } from "./constants";
import { getImperialSpecialUnitForLegacyId } from "./balance/familyUnits";
import type { FactionGameState, GameState } from "./storage";
import { setTerritoryOwner } from "./tileTerritory";
import type {
  HouseLegacyId,
  ImperialLegacyDefinition,
  ImperialRelicEffect,
  ImperialRelicEffectType,
} from "./types";

/** Provisional number of ancient guardians (imperial guard units) stationed at a ruin. */
export const ANCIENT_GUARDIAN_COUNT = 20;

export type LegacyClaimKind = "house" | "imperial";

export interface LegacyClaim {
  kind: LegacyClaimKind;
  factionId: string;
  territoryId: string;
  /** Special unit made trainable (or further elevated) by this claim. */
  unitId: string;
  /** False when a duplicate house legacy only raised the elite level. */
  newlyUnlocked: boolean;
  houseLegacyId?: HouseLegacyId;
  previousLevel?: number;
  newLevel?: number;
  imperialLegacyId?: string;
  relicId?: string;
  relicEffects: ImperialRelicEffect[];
}

export interface LegacyClaimResult {
  state: GameState;
  claim: LegacyClaim | null;
}

function findFaction(state: GameState, factionId: string): FactionGameState {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  return faction;
}

/** Resolves an acquired imperial legacy to its canonical special-unit identity. */
function deriveImperialUnitId(legacyId: string): string | null {
  return getImperialSpecialUnitForLegacyId(legacyId)?.unitId ?? null;
}

/** Base units plus every special unit unlocked by the faction's inherited legacies. */
export function getUnlockedUnitTypes(
  faction: FactionGameState,
  imperialLegacies: readonly ImperialLegacyDefinition[] = [],
): string[] {
  const unlocked: string[] = [...UNIT_TYPE_LIST];
  for (const house of HOUSE_LEGACY_DEFINITIONS) {
    if ((faction.legacyProgress.houseLegacyLevels[house.id] ?? 0) > 0) {
      unlocked.push(house.specialUnitId);
    }
  }
  for (const legacyId of faction.legacyProgress.imperialLegacyIds) {
    const unitId = imperialLegacies.find((legacy) => legacy.id === legacyId)?.specialUnitId
      ?? deriveImperialUnitId(legacyId);
    if (unitId && !unlocked.includes(unitId)) unlocked.push(unitId);
  }
  return unlocked;
}

/** Sums the faction-wide passive relic bonuses by effect type. */
export function getRelicBuffTotals(
  faction: FactionGameState,
): Record<ImperialRelicEffectType, number> {
  const totals: Record<ImperialRelicEffectType, number> = {
    resource_production: 0,
    unit_attack: 0,
    unit_defense: 0,
    march_speed: 0,
    plunder_capacity: 0,
    food_upkeep_reduction: 0,
    gold_upkeep_reduction: 0,
    siege_damage: 0,
    legacy_unit_capacity: 0,
  };
  for (const effect of faction.relicEffects) {
    if (Number.isFinite(effect.value)) totals[effect.type] += Math.max(0, effect.value);
  }
  return totals;
}

/**
 * Claims a neutral village or ancient ruin for a faction and applies its legacy
 * immediately: a house legacy unlocks (or elevates) its special unit, an
 * imperial legacy unlocks its guard unit and adds the relic's passive effects.
 */
export function claimTerritoryLegacy(
  state: GameState,
  factionId: string,
  territoryId: string,
  imperialLegacies: readonly ImperialLegacyDefinition[] = [],
  ownershipAlreadyApplied = false,
): LegacyClaimResult {
  const faction = findFaction(state, factionId);
  const territory = state.territories.find((item) => item.id === territoryId);
  if (!territory) throw new Error(`Unknown territory: ${territoryId}.`);
  if (territory.kind !== "village" && territory.kind !== "ruin") {
    throw new Error(`Territory ${territoryId} does not carry a legacy.`);
  }
  if (territory.ownerFactionId !== null && !(ownershipAlreadyApplied && territory.ownerFactionId === factionId)) {
    throw new Error(`Territory ${territoryId} is not neutral.`);
  }

  let nextFaction: FactionGameState;
  let claim: LegacyClaim;
  if (territory.kind === "village") {
    if (territory.houseLegacyId === "house_none") {
      return { state: ownershipAlreadyApplied ? state : setTerritoryOwner(state, territoryId, factionId), claim: null };
    }
    const house = HOUSE_LEGACY_DEFINITIONS.find((item) => item.id === territory.houseLegacyId);
    if (!house) throw new Error(`Village ${territoryId} has no valid house legacy.`);
    const previousLevel = faction.legacyProgress.houseLegacyLevels[house.id] ?? 0;
    nextFaction = {
      ...faction,
      legacyProgress: {
        ...faction.legacyProgress,
        houseLegacyLevels: {
          ...faction.legacyProgress.houseLegacyLevels,
          [house.id]: previousLevel + 1,
        },
      },
    };
    claim = {
      kind: "house",
      factionId,
      territoryId,
      unitId: house.specialUnitId,
      newlyUnlocked: previousLevel === 0,
      houseLegacyId: house.id,
      previousLevel,
      newLevel: previousLevel + 1,
      relicEffects: [],
    };
  } else {
    const legacy = imperialLegacies.find((item) => item.id === territory.imperialLegacyId);
    if (!legacy) {
      throw new Error(`Imperial legacy definition not provided for ruin ${territoryId}.`);
    }
    if (faction.legacyProgress.imperialLegacyIds.includes(legacy.id)) {
      throw new Error(`Imperial legacy already inherited: ${legacy.id}.`);
    }
    const relicEffects = legacy.relic.effects.map((effect) => ({ ...effect }));
    nextFaction = {
      ...faction,
      legacyProgress: {
        ...faction.legacyProgress,
        imperialLegacyIds: [...faction.legacyProgress.imperialLegacyIds, legacy.id],
      },
      relicEffects: [...faction.relicEffects, ...relicEffects],
    };
    claim = {
      kind: "imperial",
      factionId,
      territoryId,
      unitId: legacy.specialUnitId,
      newlyUnlocked: true,
      imperialLegacyId: legacy.id,
      relicId: legacy.relic.id,
      relicEffects,
    };
  }

  const nextState = { ...state, factions: state.factions.map((item) => item.id === factionId ? nextFaction : item) };
  return { state: ownershipAlreadyApplied ? nextState : setTerritoryOwner(nextState, territoryId, factionId), claim };
}
