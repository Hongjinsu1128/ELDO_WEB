import { resolveMarchBattle } from "./combat";
import type { BattleReport, UnitCounts } from "./combat";
import { HOUSE_LEGACY_DEFINITIONS, UNIT_TYPE_LIST } from "./constants";
import type { FactionGameState, GameState } from "./storage";
import { setTerritoryOwner } from "./tileTerritory";
import type {
  HouseLegacyId,
  ImperialLegacyDefinition,
  ImperialRelicEffect,
  ImperialRelicEffectType,
} from "./types";

/**
 * Provisional garrison of a neutral village. The setting book does not specify
 * neutral defenders, so the value is centralized here for later balancing.
 */
export const NEUTRAL_VILLAGE_GARRISON: Readonly<Record<string, number>> = {
  spearman: 15,
  archer: 10,
};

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
  claim: LegacyClaim;
}

export interface ConquerNeutralOptions {
  marchId: string;
  /** Required when the target is an ancient ruin; the state only stores legacy IDs. */
  imperialLegacies?: readonly ImperialLegacyDefinition[];
  /** Overrides the provisional neutral garrison or ancient guardians. */
  defenderUnits?: UnitCounts;
}

export interface ConquestResult {
  state: GameState;
  report: BattleReport;
  /** Null when the attacker lost and the territory stays neutral. */
  claim: LegacyClaim | null;
}

function findFaction(state: GameState, factionId: string): FactionGameState {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  return faction;
}

/** Mirrors the queue rule that maps imperial_legacy_NN to imperial_guard_NN. */
function deriveImperialUnitId(legacyId: string): string | null {
  const match = /^imperial_legacy_(\d+)$/.exec(legacyId);
  return match ? `imperial_guard_${match[1]}` : null;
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
): LegacyClaimResult {
  const faction = findFaction(state, factionId);
  const territory = state.territories.find((item) => item.id === territoryId);
  if (!territory) throw new Error(`Unknown territory: ${territoryId}.`);
  if (territory.kind !== "village" && territory.kind !== "ruin") {
    throw new Error(`Territory ${territoryId} does not carry a legacy.`);
  }
  if (territory.ownerFactionId !== null) {
    throw new Error(`Territory ${territoryId} is not neutral.`);
  }

  let nextFaction: FactionGameState;
  let claim: LegacyClaim;
  if (territory.kind === "village") {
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
  return { state: setTerritoryOwner(nextState, territoryId, factionId), claim };
}

/**
 * Fights the neutral defenders of the territory at a returning march's
 * destination and, if the attacker wins, claims the territory and its legacy.
 * Like resolveMarchBattle, call it with a march that still exists after tickMarches.
 */
export function conquerNeutralTerritory(
  state: GameState,
  options: ConquerNeutralOptions,
): ConquestResult {
  const march = state.marches.find((item) => item.id === options.marchId);
  if (!march) throw new Error(`Unknown march: ${options.marchId}.`);
  const territory = state.territories.find((item) =>
    item.position.x === march.destination.x && item.position.y === march.destination.y);
  if (!territory || (territory.kind !== "village" && territory.kind !== "ruin")) {
    throw new Error("March destination is not a neutral village or ancient ruin.");
  }
  if (territory.ownerFactionId !== null) {
    throw new Error(`Territory ${territory.id} is not neutral.`);
  }

  let defenderUnits = options.defenderUnits;
  if (!defenderUnits) {
    if (territory.kind === "village") {
      defenderUnits = NEUTRAL_VILLAGE_GARRISON;
    } else {
      const legacy = options.imperialLegacies?.find((item) => item.id === territory.imperialLegacyId);
      if (!legacy) {
        throw new Error(`Imperial legacy definition not provided for ruin ${territory.id}.`);
      }
      defenderUnits = { [legacy.specialUnitId]: ANCIENT_GUARDIAN_COUNT };
    }
  }

  const battle = resolveMarchBattle(state, {
    marchId: options.marchId,
    defenderFactionId: null,
    defenderUnits,
  });
  if (battle.report.winner !== "attacker") {
    return { state: battle.state, report: battle.report, claim: null };
  }
  const claimed = claimTerritoryLegacy(
    battle.state,
    march.factionId,
    territory.id,
    options.imperialLegacies,
  );
  return { state: claimed.state, report: battle.report, claim: claimed.claim };
}
