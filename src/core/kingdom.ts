import { appendChronicle } from "./chronicle";
import type { GameState } from "./storage";
import { generateWorld } from "./worldGen";

/** Latest thresholds from ELDORIA CORE SPEC v1.0. */
export const CORONATION_RULES = {
  minimumSettlements: 8,
  minimumRegionsControlled: 2,
  minimumPrestige: 1200,
  minimumDistinctHouseLegacies: 5,
  minimumImperialLegacies: 2,
  prestigePerCapturedTerritory: 150,
} as const;

export interface CoronationEligibility {
  eligible: boolean;
  requirements: {
    settlements: { current: number; required: number; met: boolean };
    regionsControlled: { current: number; required: number; met: boolean };
    prestige: { current: number; required: number; met: boolean };
    houseLegacies: { current: number; required: number; met: boolean };
    imperialLegacies: { current: number; required: number; met: boolean };
  };
}

/** Map the current world dimensions into nine deterministic, equal-sized regions. */
export function getWorldRegionId(x: number, y: number, width: number, height: number): string {
  const column = Math.min(2, Math.floor((x / width) * 3));
  const row = Math.min(2, Math.floor((y / height) * 3));
  return "region_" + (row + 1) + "_" + (column + 1);
}

export function countControlledRegions(state: GameState, factionId: string): number {
  const world = generateWorld(state.worldSeed);
  const regions = new Set(state.territories
    .filter((territory) => territory.ownerFactionId === factionId
      && (territory.kind === "capital" || territory.kind === "city" || territory.kind === "village"))
    .map((territory) => getWorldRegionId(
      territory.position.x, territory.position.y, world.width, world.height,
    )));
  return regions.size;
}

/** Provisional prestige award: 150 for each successfully captured territory. */
export function awardCapturePrestige(state: GameState, factionId: string): GameState {
  return {
    ...state,
    factions: state.factions.map((faction) => faction.id === factionId
      ? { ...faction, prestige: (faction.prestige ?? 0) + CORONATION_RULES.prestigePerCapturedTerritory }
      : faction),
  };
}

export function checkCoronationEligibility(state: GameState, factionId: string): CoronationEligibility {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error("Unknown faction: " + factionId + ".");

  const settlements = state.territories.filter((item) =>
    item.ownerFactionId === factionId
      && (item.kind === "capital" || item.kind === "city" || item.kind === "village")).length;
  const regionsControlled = countControlledRegions(state, factionId);
  const prestige = faction.prestige ?? 0;
  const houseLegacies = Object.values(faction.legacyProgress.houseLegacyLevels)
    .filter((level) => (level ?? 0) > 0).length;
  const imperialLegacies = new Set(faction.legacyProgress.imperialLegacyIds).size;

  const requirements = {
    settlements: { current: settlements, required: CORONATION_RULES.minimumSettlements,
      met: settlements >= CORONATION_RULES.minimumSettlements },
    regionsControlled: { current: regionsControlled, required: CORONATION_RULES.minimumRegionsControlled,
      met: regionsControlled >= CORONATION_RULES.minimumRegionsControlled },
    prestige: { current: prestige, required: CORONATION_RULES.minimumPrestige,
      met: prestige >= CORONATION_RULES.minimumPrestige },
    houseLegacies: { current: houseLegacies, required: CORONATION_RULES.minimumDistinctHouseLegacies,
      met: houseLegacies >= CORONATION_RULES.minimumDistinctHouseLegacies },
    imperialLegacies: { current: imperialLegacies, required: CORONATION_RULES.minimumImperialLegacies,
      met: imperialLegacies >= CORONATION_RULES.minimumImperialLegacies },
  };
  return { eligible: Object.values(requirements).every((requirement) => requirement.met), requirements };
}

export const GRAND_LORD_PROMOTION_RULES = {
  minimumSettlements: 3,
  minimumPrestige: 300,
  minimumDistinctHouseLegacies: 2,
} as const;

export interface GrandLordPromotionEligibility {
  eligible: boolean;
  requirements: {
    settlements: { current: number; required: number; met: boolean };
    prestige: { current: number; required: number; met: boolean };
    houseLegacies: { current: number; required: number; met: boolean };
  };
}

/** Checks the CORE SPEC v1.0 requirements for promotion to grand lord. */
export function checkGrandLordPromotionEligibility(
  state: GameState,
  factionId: string,
): GrandLordPromotionEligibility {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error("Unknown faction: " + factionId + ".");

  const settlements = state.territories.filter((item) =>
    item.ownerFactionId === factionId
      && (item.kind === "capital" || item.kind === "city" || item.kind === "village")).length;
  const prestige = faction.prestige ?? 0;
  const houseLegacies = Object.values(faction.legacyProgress.houseLegacyLevels)
    .filter((level) => (level ?? 0) > 0).length;
  const requirements = {
    settlements: { current: settlements, required: GRAND_LORD_PROMOTION_RULES.minimumSettlements,
      met: settlements >= GRAND_LORD_PROMOTION_RULES.minimumSettlements },
    prestige: { current: prestige, required: GRAND_LORD_PROMOTION_RULES.minimumPrestige,
      met: prestige >= GRAND_LORD_PROMOTION_RULES.minimumPrestige },
    houseLegacies: { current: houseLegacies, required: GRAND_LORD_PROMOTION_RULES.minimumDistinctHouseLegacies,
      met: houseLegacies >= GRAND_LORD_PROMOTION_RULES.minimumDistinctHouseLegacies },
  };
  return { eligible: Object.values(requirements).every((requirement) => requirement.met), requirements };
}

/** Applies grand-lord promotion without changing resources or coronation requirements. */
export function performGrandLordPromotion(state: GameState, factionId: string): GameState {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error("Unknown faction: " + factionId + ".");
  if (faction.isKing || faction.rank === "king") {
    throw new Error("A crowned king cannot be promoted to grand lord.");
  }
  if (faction.rank === "grand_lord") {
    throw new Error("Faction is already a grand lord: " + factionId + ".");
  }
  const eligibility = checkGrandLordPromotionEligibility(state, factionId);
  if (!eligibility.eligible) {
    const unmet = Object.entries(eligibility.requirements)
      .filter(([, requirement]) => !requirement.met)
      .map(([key]) => key);
    throw new Error("Grand lord promotion requirements not met: " + unmet.join(", ") + ".");
  }
  return appendChronicle({
    ...state,
    factions: state.factions.map((item) => item.id === factionId
      ? { ...item, rank: "grand_lord" as const }
      : item),
  }, [{ type: "grand_lord_promotion", primaryFactionId: factionId, data: {} }]);
}

/** CORE SPEC v1.0 does not define a coronation resource cost. */
export function performCoronation(state: GameState, factionId: string): GameState {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error("Unknown faction: " + factionId + ".");
  if (faction.isKing) throw new Error("Faction is already crowned: " + factionId + ".");
  const eligibility = checkCoronationEligibility(state, factionId);
  if (!eligibility.eligible) {
    const unmet = Object.entries(eligibility.requirements)
      .filter(([, requirement]) => !requirement.met)
      .map(([key]) => key);
    throw new Error("Coronation requirements not met: " + unmet.join(", ") + ".");
  }
  return appendChronicle({
    ...state,
    factions: state.factions.map((item) => item.id === factionId ? { ...item, isKing: true, rank: "king" as const } : item),
  }, [{ type: "coronation", primaryFactionId: factionId, data: {} }]);
}
