import { calculateSettlementEconomyRates, UNIT_UPKEEP_PER_HOUR } from "./economy";
import { getSpecialUnitFoodUpkeep } from "./specialUnits";
import { AI_TEMPERAMENT_ENABLED, getAiTemperaments, getAiTemperamentHooks } from "./aiTemperament";
import type { AiTemperament, AiTemperamentRegion } from "./aiTemperament";
import { RESOURCE_TRANSPORT_RULES } from "./resourceTransport";
import { executeFactionCommand } from "./factionCommand";
import { canMarchReach } from "./pathfinding";
import type { BuildingType, ResourceType } from "./types";
import type { FactionGameState, GameState } from "./storage";
import { appendChronicle } from "./chronicle";
import { getUnlockedUnitTypes } from "./legacy";
import { countGarrisonByCombatProfile, getSpecialUnitCombatProfile } from "./specialUnits";
import { deserializeCombatReplayRecord, toCombatAIOutcome } from "./combatV2/consumers";

export type TributePolicy = "generous" | "standard" | "harsh";
export type VassalState = "loyal" | "restless" | "disloyal" | "rebellion";

export interface VassalRelation {
  overlordFactionId: string;
  vassalFactionId: string;
  /** Effective hourly tribute rate; retained for compatibility with older saves. */
  tributeRate: number;
  tributeIntervalSeconds: number;
  nextTributeAt: number;
  /** Missing policy/discontent fields are migrated in-memory from legacy tributeRate. */
  tributePolicy?: TributePolicy;
  discontent?: number;
  /** A pending target is consumed when the vassal next evaluates its orders. */
  pendingAttackTargetTerritoryId?: string;
}

export interface AIFactionTickResult {
  state: GameState;
  events: AIFactionEvent[];
}

export type AIFactionEvent =
  | { kind: "ai_building_queued"; factionId: string; buildingType: BuildingType }
  | { kind: "ai_training_queued"; factionId: string; unitType: string; quantity: number }
  | { kind: "tribute_paid"; overlordFactionId: string; vassalFactionId: string; resources: Record<ResourceType, number> }
  | { kind: "joint_attack_dispatched"; overlordFactionId: string; vassalFactionId: string; targetTerritoryId: string; marchId: string }
  | { kind: "joint_attack_unavailable"; overlordFactionId: string; vassalFactionId: string; targetTerritoryId: string }
  | { kind: "vassal_strike_refused"; overlordFactionId: string; vassalFactionId: string; targetTerritoryId: string }
  | { kind: "vassal_independence"; overlordFactionId: string; vassalFactionId: string; discontent: number }
  | { kind: "vassal_rebellion"; overlordFactionId: string; vassalFactionId: string; discontent: number; targetTerritoryId: string; marchId?: string }
  | { kind: "ai_resource_transport_dispatched"; factionId: string; originSettlementId: string; destinationSettlementId: string; resource: ResourceType; amount: number; transportId: string };

export const AI_FACTION_RULES = {
  decisionIntervalSeconds: 300,
  tributeRate: 0.2,
  tributeIntervalSeconds: 3600,
  jointAttackGarrisonShare: 0.5,
  trainingBatchSize: 5,
  maxVassals: 8,
  minimumAcceptanceScore: 100,
} as const;

/** D9/D10 parity settings approved against PrototypeCampaignBalanceSettings. */
export const VASSAL_ACCEPTANCE_RULES = {
  warPressureCap: 50,
  existingOverlordHigherPrestigePenalty: 20,
  existingOverlordPenalty: 40,
} as const;

const RESOURCE_KEYS: readonly ResourceType[] = ["wood", "stone", "iron", "food", "gold"];
export interface AITemperamentRuntimeOptions {
  /** Explicit opt-in for tests/controlled simulations. Production default remains disabled. */
  readonly enabled?: boolean;
  /** Deterministic fixture override; never persisted into GameState. */
  readonly overrides?: Readonly<Record<string, AiTemperament>>;
}

function temperamentEnabled(options: AITemperamentRuntimeOptions): boolean {
  return options.enabled ?? AI_TEMPERAMENT_ENABLED;
}

const temperamentWorldTileIndexCache = new WeakMap<object, ReadonlyMap<string, GameState["worldTiles"][number]>>();
const temperamentRosterCache = new WeakMap<object, Map<string, Readonly<Record<string, AiTemperament>>>>();

function getTemperamentWorldTileIndex(state: GameState): ReadonlyMap<string, GameState["worldTiles"][number]> {
  const cached = temperamentWorldTileIndexCache.get(state.worldTiles);
  if (cached) return cached;
  const index = new Map(state.worldTiles.map((tile) => [String(tile.x) + "," + String(tile.y), tile]));
  temperamentWorldTileIndexCache.set(state.worldTiles, index);
  return index;
}

/** Reuses a deterministic roster for unchanged world seed, AI roster and capital regions. */
function getTemperamentAssignments(state: GameState): Readonly<Record<string, AiTemperament>> {
  let worldCache = temperamentRosterCache.get(state.worldTiles);
  if (!worldCache) {
    worldCache = new Map();
    temperamentRosterCache.set(state.worldTiles, worldCache);
  }

  const capitalsByFaction = new Map<string, { x: number; y: number }>();
  for (const territory of state.territories) {
    if (territory.kind === "capital" && territory.ownerFactionId !== null) {
      capitalsByFaction.set(territory.ownerFactionId, territory.position);
    }
  }
  const tileIndex = getTemperamentWorldTileIndex(state);
  const seeds = state.factions.filter((faction) => faction.aiControlled).map((faction) => {
    const capital = capitalsByFaction.get(faction.id);
    const tile = capital ? tileIndex.get(String(capital.x) + "," + String(capital.y)) : undefined;
    const region = tile && ["north", "south", "west", "east"].includes(tile.climateZone)
      ? tile.climateZone as AiTemperamentRegion : undefined;
    return { factionId: faction.id, region };
  });
  const signature = state.worldSeed + "|" + seeds
    .map((seed) => seed.factionId + ":" + (seed.region ?? "-")).join("|");
  const cached = worldCache.get(signature);
  if (cached) return cached;

  const assigned = getAiTemperaments(state.worldSeed, seeds);
  worldCache.set(signature, assigned);
  return assigned;
}

function resolveFactionTemperament(
  state: GameState,
  factionId: string,
  options: AITemperamentRuntimeOptions,
  assigned?: Readonly<Record<string, AiTemperament>>,
): AiTemperament {
  if (options.overrides?.[factionId]) return options.overrides[factionId];
  const roster = assigned ?? getTemperamentAssignments(state);
  return roster[factionId] ?? { ambition: 0, means: 0, virtue: 0 };
}

function isFactionInSurvivalMode(state: GameState, factionId: string): boolean {
  const owned = state.territories.filter((territory) => territory.ownerFactionId === factionId);
  const underIncomingMarch = state.marches.some((march) => march.factionId !== factionId
    && owned.some((territory) => territory.position.x === march.destination.x
      && territory.position.y === march.destination.y));
  if (underIncomingMarch) return true;
  const foodStockpile = owned.reduce((sum, territory) =>
    sum + (territory.economyState?.resources.food ?? 0), 0);
  const totals: Record<string, number> = factionLocalArmyTotals(state, factionId);
  for (const march of state.marches.filter((item) => item.factionId === factionId)) {
    for (const [unitId, quantity] of Object.entries(march.units)) {
      totals[unitId] = (totals[unitId] ?? 0) + (quantity ?? 0);
    }
  }
  const hourlyFoodUpkeep = Object.entries(totals).reduce((sum, [unitId, quantity]) => {
    const base = UNIT_UPKEEP_PER_HOUR[unitId as keyof typeof UNIT_UPKEEP_PER_HOUR]?.food;
    return sum + (quantity ?? 0) * (base ?? getSpecialUnitFoodUpkeep(unitId) ?? 1);
  }, 0);
  return hourlyFoodUpkeep > 0
    && foodStockpile < hourlyFoodUpkeep * 6;
}


/** Returns only an AI assessment that can be reproduced from its saved canonical replay. */
function latestVerifiedAICombatAssessment(
  state: GameState,
  factionId: string,
  targetTerritoryId: string,
) {
  const candidates = [...(state.aiCombatAssessments ?? [])]
    .filter((assessment) => assessment.factionId === factionId
      && assessment.targetTerritoryId === targetTerritoryId)
    .sort((a, b) => b.resolvedAtSeconds - a.resolvedAtSeconds || b.battleId.localeCompare(a.battleId));
  for (const assessment of candidates) {
    const serialized = (state.combatReplays ?? []).find((entry) => {
      try { return deserializeCombatReplayRecord(entry).battleId === assessment.battleId; }
      catch { return false; }
    });
    if (!serialized) continue;
    try {
      const replay = deserializeCombatReplayRecord(serialized);
      const outcome = toCombatAIOutcome(replay.input, replay.result, factionId);
      if (assessment.snapshotHash === replay.snapshotHash
        && assessment.canonicalOutputHash === replay.canonicalOutputHash
        && assessment.won === outcome.won
        && assessment.ownLosses === outcome.ownLosses
        && assessment.friendlyLosses === outcome.friendlyLosses
        && assessment.opposingLosses === outcome.opposingLosses
        && assessment.isAttackerSide === outcome.isAttackerSide
        && assessment.captureEligible === outcome.captureEligible
        && assessment.resultCode === outcome.resultCode) return assessment;
    } catch {
      // A malformed or non-matching assessment is ignored; the AI falls back to current force ratios.
    }
  }
  return undefined;
}

/** Deterministic AI order selection from local force ratio and target ownership. */
export function chooseAICombatOrder(
  state: GameState,
  factionId: string,
  targetTerritoryId: string,
  committedUnits: Readonly<Record<string, number>>,
): "raid" | "skirmish" | "assault" {
  const target = state.territories.find((territory) => territory.id === targetTerritoryId);
  if (!target || target.ownerFactionId === null) return "assault";
  if (target.ownerFactionId === factionId) throw new Error("AI cannot select a combat order against its own settlement.");
  const attackCount = Object.values(committedUnits).reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const defenseCount = Object.values(target.combatState?.localGarrison ?? {}).reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const ratio = defenseCount === 0 ? Number.POSITIVE_INFINITY : attackCount / defenseCount;
  const previous = latestVerifiedAICombatAssessment(state, factionId, targetTerritoryId);
  // A verified previous defeat with worse own losses makes the AI switch to a low-commitment raid.
  if (previous && !previous.won && previous.ownLosses > previous.opposingLosses) return "raid";
  const strong = state.factions.find(f => f.id === factionId)?.strongAi;
  if (ratio < (strong ? 0.85 : 0.65)) return "raid";
  if (ratio < (strong ? 1.35 : 1.15)) return "skirmish";
  return "assault";
}

export type RulerRank = "lord" | "grand_lord" | "king";
export const RANK_GOVERNANCE_RULES = {
  maxDirectVassals: { lord: 0, grand_lord: 3, king: 8 },
  acceptanceRankBonus: { lord: 0, grand_lord: 15, king: 45 },
} as const;

function getRulerRank(faction: FactionGameState): RulerRank {
  if (faction.isKing || faction.rank === "king") return "king";
  return faction.rank === "grand_lord" ? "grand_lord" : "lord";
}
const RESOURCE_BUILDINGS: readonly BuildingType[] = [
  "lumber_mill", "quarry", "iron_mine", "farm", "trading_post",
];

function factionById(state: GameState, factionId: string): FactionGameState {
  const faction = state.factions.find((item) => item.id === factionId);
  if (!faction) throw new Error(`Unknown faction: ${factionId}.`);
  return faction;
}

function ownedLocalSettlements(state: GameState, factionId: string) {
  return state.territories
    .filter((territory) => territory.ownerFactionId === factionId
      && territory.combatState !== undefined && territory.economyState !== undefined)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Aggregates settlement-local garrisons only; factions without initialized local settlements have no field army. */
function factionLocalArmyTotals(state: GameState, factionId: string): Record<string, number> {
  const settlements = ownedLocalSettlements(state, factionId);
  const totals: Record<string, number> = {};
  for (const settlement of settlements) {
    for (const [unit, count] of Object.entries(settlement.combatState!.localGarrison)) {
      totals[unit] = (totals[unit] ?? 0) + (count ?? 0);
    }
  }
  return totals;
}

/** Chooses one settlement as the AI march origin using local garrison strength and stable tie-breaks. */
function selectMilitaryOrigin(state: GameState, factionId: string) {
  const settlements = ownedLocalSettlements(state, factionId);
  return [...settlements].sort((a, b) => {
    const total = (territory: typeof a) => Object.values(territory.combatState!.localGarrison)
      .reduce<number>((sum, count) => sum + (count ?? 0), 0);
    return total(b) - total(a)
      || Number(b.kind === "capital") - Number(a.kind === "capital")
      || a.id.localeCompare(b.id);
  })[0] ?? state.territories.find((territory) =>
    territory.ownerFactionId === factionId && territory.kind === "capital");
}

/** Marks every non-player faction as independently simulated AI. */
export function initializeAIFactions(state: GameState, playerFactionId: string): GameState {
  if (!state.factions.some((faction) => faction.id === playerFactionId)) {
    throw new Error(`Unknown player faction: ${playerFactionId}.`);
  }
  return {
    ...state,
    factions: state.factions.map((faction) => faction.id === playerFactionId
      ? { ...faction, aiControlled: false, nextAiDecisionAt: undefined }
      : { ...faction, aiControlled: true, nextAiDecisionAt: state.elapsedSeconds }),
  };
}

function wouldCreateCycle(
  relations: readonly VassalRelation[],
  overlordFactionId: string,
  vassalFactionId: string,
): boolean {
  let current = overlordFactionId;
  const visited = new Set<string>([vassalFactionId]);
  while (true) {
    if (visited.has(current)) return true;
    visited.add(current);
    const parent = relations.find((relation) => relation.vassalFactionId === current);
    if (!parent) return false;
    current = parent.overlordFactionId;
  }
}

/**
 * Provisional diplomacy score based on CORE SPEC v1.0.
 * Army strength is the sum of deployed unit counts; adjacency uses cardinally
 * neighboring owned tiles. War pressure is derived only from active marches:
 * each distinct hostile faction both sides are targeting adds 15, capped at 50.
 */
export function calculateVassalAcceptanceScore(
  state: GameState,
  overlordFactionId: string,
  vassalFactionId: string,
  temperamentOptions: AITemperamentRuntimeOptions = {},
): number {
  const overlord = factionById(state, overlordFactionId);
  const vassal = factionById(state, vassalFactionId);
  const army = (factionId: string) => Object.values(factionLocalArmyTotals(state, factionId))
    .reduce<number>((sum, count) => sum + count, 0);
  const overlordArmy = army(overlord.id);
  const vassalArmy = army(vassal.id);
  const powerRatio = vassalArmy > 0 ? overlordArmy / vassalArmy : overlordArmy > 0 ? 3 : 0;
  const overlordTiles = state.territories.filter((t) => t.ownerFactionId === overlordFactionId);
  const vassalTiles = state.territories.filter((t) => t.ownerFactionId === vassalFactionId);
  const isAdjacent = overlordTiles.some((a) => vassalTiles.some((b) =>
    Math.abs(a.position.x - b.position.x) + Math.abs(a.position.y - b.position.y) === 1));
  const targetIds = (factionId: string) => new Set(state.marches
    .filter((march) => march.factionId === factionId)
    .map((march) => state.territories.find((t) =>
      t.position.x === march.destination.x && t.position.y === march.destination.y)?.ownerFactionId)
    .filter((id): id is string => !!id && id !== overlordFactionId && id !== vassalFactionId));
  const overlordTargets = targetIds(overlordFactionId);
  const sharedHostileFactionCount = [...targetIds(vassalFactionId)]
    .filter((factionId) => overlordTargets.has(factionId)).length;
  const powerScore = Math.min(75, Math.max(0, powerRatio * 25));
  const rankBonus = RANK_GOVERNANCE_RULES.acceptanceRankBonus[getRulerRank(overlord)];
  const geoScore = isAdjacent ? 15 : 0;
  // Each distinct hostile faction both sides are actively marching against
  // contributes 15 pressure; cap the state-derived bonus at the approved 50.
  const cappedWarPressure = Math.min(
    VASSAL_ACCEPTANCE_RULES.warPressureCap,
    sharedHostileFactionCount * 15,
  );
  const existingOverlord = (state.vassalRelations ?? []).find((r) => r.vassalFactionId === vassalFactionId);
  const overlordPenalty = existingOverlord
    ? (factionById(state, existingOverlord.overlordFactionId).prestige ?? 0) > (overlord.prestige ?? 0)
      ? -VASSAL_ACCEPTANCE_RULES.existingOverlordHigherPrestigePenalty
      : -VASSAL_ACCEPTANCE_RULES.existingOverlordPenalty
    : 0;
  const temperamentAdjustment = temperamentEnabled(temperamentOptions) && vassal.aiControlled
    ? getAiTemperamentHooks(resolveFactionTemperament(state, vassalFactionId, temperamentOptions)).vassalAcceptanceAdjustment
    : 0;
  return Math.round(powerScore + rankBonus + geoScore + cappedWarPressure + overlordPenalty + temperamentAdjustment);
}

/** Establishes a separate vassal faction; territory, troops and identity are not absorbed. */
export function establishVassalage(
  state: GameState,
  overlordFactionId: string,
  vassalFactionId: string,
  temperamentOptions: AITemperamentRuntimeOptions = {},
): GameState {
  if (overlordFactionId === vassalFactionId) throw new Error("A faction cannot become its own vassal.");
  const overlord = factionById(state, overlordFactionId);
  const vassal = factionById(state, vassalFactionId);
  if (vassal.isKing || vassal.rank === "king") throw new Error("A crowned king cannot become a vassal.");
  const overlordRank = getRulerRank(overlord);
  if (overlordRank === "lord") throw new Error("Only a grand lord or king can establish vassalage.");
  const relations = state.vassalRelations ?? [];
  if (relations.some((relation) => relation.vassalFactionId === vassalFactionId)) {
    throw new Error("Faction is already a vassal.");
  }
  const maxDirectVassals = RANK_GOVERNANCE_RULES.maxDirectVassals[overlordRank];
  if (relations.filter((relation) => relation.overlordFactionId === overlordFactionId).length >= maxDirectVassals) {
    throw new Error(`A ${overlordRank.replace("_", " ")} may have at most ${maxDirectVassals} direct vassals.`);
  }
  const acceptanceScore = calculateVassalAcceptanceScore(state, overlordFactionId, vassalFactionId, temperamentOptions);
  if (acceptanceScore < AI_FACTION_RULES.minimumAcceptanceScore) {
    throw new Error(`Vassal acceptance score ${acceptanceScore} is below the required ${AI_FACTION_RULES.minimumAcceptanceScore}.`);
  }
  if (wouldCreateCycle(relations, overlordFactionId, vassalFactionId)) {
    throw new Error("Vassalage would create a hierarchy cycle.");
  }
  const now = state.elapsedSeconds;
  return appendChronicle({
    ...state,
    factions: state.factions.map((item) => item.id === vassalFactionId
      ? { ...item, aiControlled: true }
      : item),
    vassalRelations: [...relations, {
      overlordFactionId,
      vassalFactionId,
      tributeRate: AI_FACTION_RULES.tributeRate,
      tributeIntervalSeconds: AI_FACTION_RULES.tributeIntervalSeconds,
      nextTributeAt: now + AI_FACTION_RULES.tributeIntervalSeconds,
      tributePolicy: "standard",
      discontent: 0,
    }],
  }, [{ type: "vassalage_established", primaryFactionId: overlordFactionId, secondaryFactionId: vassalFactionId, data: {} }]);
}

/** Queues a joint attack request; the vassal remains an independently controlled faction. */
function isFriendlyTerritory(
  state: GameState,
  overlordFactionId: string,
  ownerFactionId: string | null,
): boolean {
  if (ownerFactionId === null) return false;
  if (ownerFactionId === overlordFactionId) return true;
  return (state.vassalRelations ?? []).some((relation) =>
    relation.overlordFactionId === overlordFactionId
    && relation.vassalFactionId === ownerFactionId);
}

export function requestJointAttack(
  state: GameState,
  overlordFactionId: string,
  targetTerritoryId: string,
): GameState {
  const target = state.territories.find((territory) => territory.id === targetTerritoryId);
  if (!target) throw new Error(`Unknown target territory: ${targetTerritoryId}.`);
  if (target.ownerFactionId === null || isFriendlyTerritory(state, overlordFactionId, target.ownerFactionId)) {
    throw new Error("Joint attacks require a territory owned by a hostile faction.");
  }
  const overlordRank = getRulerRank(factionById(state, overlordFactionId));
  if (overlordRank === "lord") {
    throw new Error("Only a grand lord or king can issue joint attack orders.");
  }
  const matching = (state.vassalRelations ?? []).filter((relation) =>
    relation.overlordFactionId === overlordFactionId);
  if (matching.length === 0) throw new Error("The ruler has no direct vassal factions.");
  return {
    ...state,
    vassalRelations: (state.vassalRelations ?? []).map((relation) =>
      relation.overlordFactionId === overlordFactionId
        ? { ...relation, pendingAttackTargetTerritoryId: targetTerritoryId }
        : relation),
  };
}

export const VASSAL_POLICY_RULES = {
  tributeRate: { generous: 0.1, standard: 0.2, harsh: 0.35 },
  discontentPerHour: { generous: -2, standard: 0, harsh: 3 },
  strikeDispatchRate: { generous: 0.4, standard: 0.25, harsh: 0.1 },
  stateThresholds: { restless: 40, disloyal: 70, rebellion: 90 },
  weakOverlordDiscontentPerHour: 4,
} as const;

export function getVassalPolicy(relation: VassalRelation): TributePolicy {
  if (relation.tributePolicy) return relation.tributePolicy;
  // Preserve the old fixed 10% tribute behavior for saves created before policies existed.
  if (relation.tributeRate <= 0.1) return "generous";
  if (relation.tributeRate <= 0.2) return "standard";
  return "harsh";
}

/** Stable seeded FNV-1a roll in [0, 1), independent of runtime RNG and call order. */
export function getVassalDecisionRoll(worldSeed: string, vassalFactionId: string, gameHour: number,
  decision: "strike_refusal" | "independence"): number {
  const input = worldSeed + "|" + vassalFactionId + "|" + gameHour + "|" + decision;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) { hash ^= input.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return (hash >>> 0) / 0x1_0000_0000;
}

export function getVassalState(discontent: number): VassalState {
  if (discontent >= VASSAL_POLICY_RULES.stateThresholds.rebellion) return "rebellion";
  if (discontent >= VASSAL_POLICY_RULES.stateThresholds.disloyal) return "disloyal";
  if (discontent >= VASSAL_POLICY_RULES.stateThresholds.restless) return "restless";
  return "loyal";
}

export function setVassalTributePolicy(
  state: GameState,
  overlordFactionId: string,
  vassalFactionId: string,
  policy: TributePolicy,
): GameState {
  if (!(policy in VASSAL_POLICY_RULES.tributeRate)) throw new Error("Unknown vassal tribute policy.");
  const relation = (state.vassalRelations ?? []).find((item) =>
    item.overlordFactionId === overlordFactionId && item.vassalFactionId === vassalFactionId);
  if (!relation) throw new Error("The faction is not a direct vassal of this overlord.");
  const tributeRate = VASSAL_POLICY_RULES.tributeRate[policy];
  const previousPolicy = getVassalPolicy(relation);
  const updated: GameState = {
    ...state,
    vassalRelations: (state.vassalRelations ?? []).map((item) =>
      item === relation ? { ...item, tributePolicy: policy, tributeRate } : item),
  };
  // Only a real change is history; re-selecting the current policy records nothing.
  if (previousPolicy === policy) return updated;
  return appendChronicle(updated, [{
    type: "tribute_policy_changed",
    primaryFactionId: overlordFactionId,
    secondaryFactionId: vassalFactionId,
    data: { from: previousPolicy, to: policy },
  }]);
}

function factionPowerRatio(state: GameState, relation: VassalRelation): number {
  const army = (factionId: string) => Object.values(factionLocalArmyTotals(state, factionId))
    .reduce<number>((sum, count) => sum + count, 0);
  const overlordArmy = army(relation.overlordFactionId);
  const vassalArmy = army(relation.vassalFactionId);
  return vassalArmy > 0 ? overlordArmy / vassalArmy : overlordArmy > 0 ? 3 : 0;
}

function payTribute(
  state: GameState,
  relation: VassalRelation,
  policy: TributePolicy,
  discontent: number,
): { state: GameState; paid: Record<ResourceType, number> } {
  const vassal = factionById(state, relation.vassalFactionId);
  const overlord = factionById(state, relation.overlordFactionId);
  const stateAtPayment = getVassalState(discontent);
  const stateMultiplier = stateAtPayment === "loyal" ? 1 : stateAtPayment === "restless" ? 0.75 : 0;
  const rate = VASSAL_POLICY_RULES.tributeRate[policy] * stateMultiplier;
  const vassalCapital = state.territories.find((territory) =>
    territory.ownerFactionId === vassal.id && territory.kind === "capital");
  const overlordCapital = state.territories.find((territory) =>
    territory.ownerFactionId === overlord.id && territory.kind === "capital");
  if (vassalCapital?.economyState && overlordCapital?.economyState) {
    const hourlyRates = calculateSettlementEconomyRates(state, vassalCapital.id);
    const sourceResources = { ...vassalCapital.economyState.resources };
    const destinationResources = { ...overlordCapital.economyState.resources };
    const paid = {} as Record<ResourceType, number>;
    for (const key of RESOURCE_KEYS) {
      const producedPerHour = Math.max(0, hourlyRates[key]);
      const destinationSpace = Math.max(0, overlordCapital.economyState.storageCapacity[key] - destinationResources[key]);
      const amount = Math.min(sourceResources[key], destinationSpace, Math.floor(producedPerHour * rate));
      paid[key] = amount;
      sourceResources[key] -= amount;
      destinationResources[key] += amount;
    }
    const territories = state.territories.map((territory) => {
      if (territory.id === vassalCapital.id) return {
        ...territory, economyState: { ...vassalCapital.economyState!, resources: sourceResources },
      };
      if (territory.id === overlordCapital.id) return {
        ...territory, economyState: { ...overlordCapital.economyState!, resources: destinationResources },
      };
      return territory;
    });
    return {
      state: { ...state, territories },
      paid,
    };
  }
  // Local economy is authoritative. If either capital lacks its local stockpile,
  // this legacy relation cannot move tribute through a faction-wide wallet.
  const paid = Object.fromEntries(RESOURCE_KEYS.map((key) => [key, 0])) as Record<ResourceType, number>;
  return { state, paid };
}

function queueAutonomousDecision(
  state: GameState,
  factionId: string,
  now: number,
  trainingBatchSize: number = AI_FACTION_RULES.trainingBatchSize,
): { state: GameState; events: AIFactionEvent[] } {
  let next = state;
  const capital = next.territories.find((territory) =>
    territory.ownerFactionId === factionId && territory.kind === "capital");
  if (!capital) return { state: next, events: [] };
  const decisionSlot = Math.floor(now / AI_FACTION_RULES.decisionIntervalSeconds);
  // A new capital must establish its first barracks before recruitment can succeed.
  // Once that prerequisite exists, alternate economy development and recruitment.
  const needsBasicBarracks = (capital.combatState?.localBuildings.barracks ?? 0) < 1;
  // A zero-wood economy cannot fund a second batch after the first recruitment.
  const needsWoodProduction = (capital.combatState?.localBuildings.lumber_mill ?? 0) < 1
    && !capital.economyState!.buildingQueue.some(entry => entry.buildingType === "lumber_mill");
  const needsIronProduction = (capital.combatState?.localBuildings.iron_mine ?? 0) < 1
    && !capital.economyState!.buildingQueue.some(entry => entry.buildingType === "iron_mine");
  // Establish the wood upgrade early enough to repay its construction cost before
  // the first expansion force is complete. Recruitment resumes after the queue starts.
  const capitalTroops = Object.values(capital.combatState!.localGarrison)
    .reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const earlyProductionUpgrade: BuildingType | null =
    capitalTroops >= 5 && ownedLocalSettlements(next, factionId).length === 1
    && (capital.combatState?.localBuildings.lumber_mill ?? 0) >= 1
    && (capital.combatState?.localBuildings.iron_mine ?? 0) >= 1
    && ((capital.combatState?.localBuildings.lumber_mill ?? 0) < 2
      || (capital.combatState?.localBuildings.iron_mine ?? 0) < 2)
    && ((capital.economyState?.resources.wood ?? 0) < 200
      || (capital.economyState?.resources.iron ?? 0) < 150)
      ? (capital.combatState?.localBuildings.lumber_mill ?? 0) <=
        (capital.combatState?.localBuildings.iron_mine ?? 0) ? "lumber_mill" : "iron_mine"
      : null;
  // Construction and training have independent queues. Reserve production costs
  // only while the capital can actually start a production building.
  const reserveCapitalProduction = capital.economyState!.buildingQueue.length === 0
    && (needsWoodProduction || needsIronProduction || (earlyProductionUpgrade === "lumber_mill" && capitalTroops < 15));
  // Reserve the next affordable recruitment batch until at least ten local troops
  // exist. Spending the remaining wood on buildings can otherwise stall every
  // faction at five troops for hours.
  const needsExpansionForce = ownedLocalSettlements(next, factionId).some((settlement) =>
    (settlement.combatState?.localBuildings.barracks ?? 0) > 0
    && Object.entries(settlement.combatState?.localGarrison ?? {})
      .reduce((sum, [unit, count]) => unit === "imperial_guard" ? sum : sum + (count ?? 0), 0) < 15);
  const ownedSettlementsForPriority = ownedLocalSettlements(next, factionId);
  const needsVillageBarracks = ownedSettlementsForPriority.some((settlement) =>
    settlement.kind !== "capital"
    && (settlement.combatState?.localBuildings.barracks ?? 0) < 1);
  const needsFirstMarket = ownedSettlementsForPriority.length > 1
    && !ownedSettlementsForPriority.some((settlement) =>
      (settlement.combatState?.localBuildings.trading_post ?? 0) > 0
      || settlement.economyState!.buildingQueue.some((entry) => entry.buildingType === "trading_post"));
  // Establish the first logistics market before spending a captured village's
  // stockpile. Otherwise give every understrength settlement (including the capital)
  // the first affordable recruitment opportunity through its own validated queue.
  const deferRecruitmentForMarket = needsFirstMarket && decisionSlot % 2 !== 0;
  // A completed legacy hall delegates recruitment to the role-aware path below.
  // This preserves missing-role priority instead of always selecting spearmen first.
  const hasCapitalSpecialRecruitment =
    (capital.combatState!.localBuildings.legacy_hall ?? 0) > 0
    && getUnlockedUnitTypes(factionById(next, factionId))
      .some(unitId => !["spearman", "archer", "cavalry", "ram", "catapult"].includes(unitId));
  const localRecruitment = deferRecruitmentForMarket ? [] : ownedSettlementsForPriority
    .filter((settlement) => (settlement.combatState!.localBuildings.barracks ?? 0) > 0
      && !(settlement.id === capital.id && (reserveCapitalProduction || hasCapitalSpecialRecruitment))
      && settlement.economyState!.unitQueue.length === 0
      && Object.values(settlement.combatState!.localGarrison)
        .reduce<number>((sum, count) => sum + (count ?? 0), 0) < 15)
    .sort((a, b) => Number(a.kind === "capital") - Number(b.kind === "capital")
      || a.id.localeCompare(b.id));
  for (const settlement of localRecruitment) {
    const garrisonSize = Object.values(settlement.combatState!.localGarrison)
      .reduce<number>((sum, count) => sum + (count ?? 0), 0);
    const maximumBatch = Math.min(trainingBatchSize, 15 - garrisonSize);
    // Try the largest affordable batch first. A fixed five-unit minimum can
    // permanently strand a low-production capital despite sufficient stock for one unit.
    for (let quantity = maximumBatch; quantity >= 1; quantity--) {
      const result = executeFactionCommand(next, {
        type: "EnqueueUnitTraining", factionId, unitType: "spearman",
        quantity,
        queueId: `ai-training-${factionId}-${Math.floor(now)}-${settlement.id}`,
        settlementId: settlement.id,
      });
      if (result.ok) return { state: result.state, events: [{
        kind: "ai_training_queued", factionId, unitType: "spearman", quantity,
      }] };
    }
  }
  // A single-capital faction reserves recruitment resources; newly expanded
  // factions must still be able to establish local recruitment and logistics.
  // Do not freeze construction while an existing recruitment queue consumes time.
  // Once the queue is empty, reserve resources for the next expansion batch.
  const hasPendingRecruitment = ownedSettlementsForPriority.some((settlement) =>
    settlement.economyState!.unitQueue.length > 0);
  const prioritizeRecruitment = !needsBasicBarracks && !reserveCapitalProduction
    && !needsVillageBarracks && !deferRecruitmentForMarket
    && !hasPendingRecruitment && (needsExpansionForce || earlyProductionUpgrade === null && decisionSlot % 2 === 0);
  if (!prioritizeRecruitment && !(needsExpansionForce && hasPendingRecruitment && !needsBasicBarracks && !reserveCapitalProduction && !needsVillageBarracks && !deferRecruitmentForMarket)) {
    // Keep the capital first, then let captured settlements develop from their own
    // stockpiles and construction slots through the same validated queue reducer.
    const buildingSettlements = ownedLocalSettlements(next, factionId)
      .filter((settlement) => settlement.economyState!.buildingQueue.length === 0)
      .sort((a, b) =>
        Number((a.combatState!.localBuildings.barracks ?? 0) > 0)
        - Number((b.combatState!.localBuildings.barracks ?? 0) > 0)
        || Number(b.kind === "capital") - Number(a.kind === "capital")
        || a.id.localeCompare(b.id));
    const unlockedSpecialUnits = getUnlockedUnitTypes(factionById(next, factionId))
      .filter((unitId) => !["spearman", "archer", "cavalry", "ram", "catapult"].includes(unitId))
      .sort();
    for (const settlement of buildingSettlements) {
      const localBuildings = settlement.combatState!.localBuildings;
      const ownedSettlements = ownedLocalSettlements(next, factionId);
      const hasMarket = ownedSettlements.some((owned) =>
        (owned.combatState!.localBuildings.trading_post ?? 0) > 0
        || owned.economyState!.buildingQueue.some((entry) => entry.buildingType === "trading_post"));
      const needsLogisticsMarket = ownedSettlements.length > 1 && !hasMarket;
      const buildingType: BuildingType = (localBuildings.barracks ?? 0) < 1
        ? "barracks"
        : settlement.id === capital.id && needsWoodProduction
          ? "lumber_mill"
          : settlement.id === capital.id && needsIronProduction
            ? "iron_mine"
          : settlement.id === capital.id && earlyProductionUpgrade
            ? earlyProductionUpgrade
        : unlockedSpecialUnits.length > 0 && (localBuildings.legacy_hall ?? 0) < 1
          ? "legacy_hall"
          : needsLogisticsMarket
            ? "trading_post"
            : [...RESOURCE_BUILDINGS].sort((a, b) =>
              (localBuildings[a] ?? 0) - (localBuildings[b] ?? 0))[0];
      const queueId = `ai-building-${factionId}-${Math.floor(now)}-${settlement.id}`;
      const result = executeFactionCommand(next, {
        type: "EnqueueBuilding", factionId, buildingType, queueId, settlementId: settlement.id,
      });
      if (result.ok) {
        next = result.state;
        return { state: next, events: [{ kind: "ai_building_queued", factionId, buildingType }] };
      }
      // A local shortage or blocked prerequisite falls through to the next owned settlement.
    }
  }
  const recruitmentSettlements = ownedLocalSettlements(next, factionId)
    // The fallback must honor the same capital reserve as the primary path.
    .filter((settlement) => settlement.economyState!.unitQueue.length === 0
      && !(settlement.id === capital.id && reserveCapitalProduction && !hasCapitalSpecialRecruitment))
    .sort((a, b) => {
      const count = (settlement: typeof a) => Object.values(settlement.combatState!.localGarrison)
        .reduce<number>((sum, value) => sum + (value ?? 0), 0);
      return count(a) - count(b) || Number(b.kind === "capital") - Number(a.kind === "capital")
        || a.id.localeCompare(b.id);
    });
  const unlockedSpecialUnits = getUnlockedUnitTypes(factionById(next, factionId))
    .filter((unitId) => !["spearman", "archer", "cavalry", "ram", "catapult"].includes(unitId))
    .sort();
  for (const settlement of recruitmentSettlements) {
    const localGarrison = settlement.combatState!.localGarrison;
    const trainingCandidates = (settlement.combatState!.localBuildings.legacy_hall ?? 0) > 0
      ? [...unlockedSpecialUnits].sort((a, b) => {
        const exactCountA = localGarrison[a] ?? 0;
        const exactCountB = localGarrison[b] ?? 0;
        const profileA = getSpecialUnitCombatProfile(a);
        const profileB = getSpecialUnitCombatProfile(b);
        const roleCountA = profileA ? countGarrisonByCombatProfile(localGarrison, profileA) : 0;
        const roleCountB = profileB ? countGarrisonByCombatProfile(localGarrison, profileB) : 0;
        return exactCountA - exactCountB || roleCountA - roleCountB || a.localeCompare(b);
      }).concat("spearman")
      : ["spearman"];
    for (const unitType of trainingCandidates) {
      const localCount = Object.values(localGarrison).reduce<number>((sum, count) => sum + (count ?? 0), 0);
      const maxQuantity = unitType === "spearman" && needsExpansionForce
        ? Math.min(trainingBatchSize, Math.max(0, 15 - localCount)) : trainingBatchSize;
      for (let quantity = maxQuantity; quantity >= 1; quantity--) {
      const result = executeFactionCommand(next, {
        type: "EnqueueUnitTraining",
        factionId,
        unitType,
        quantity,
        queueId: `ai-training-${factionId}-${Math.floor(now)}-${settlement.id}`,
        settlementId: settlement.id,
      });
      if (result.ok) {
        next = result.state;
        return {
          state: next,
          events: [{ kind: "ai_training_queued", factionId, unitType,
            quantity }],
        };
      }
      // Try the next smaller affordable batch before changing unit or settlement.
      }
    }
  }
  return { state: next, events: [] };
}

function dispatchVassalAttack(
  state: GameState,
  relation: VassalRelation,
  targetTerritoryId: string,
  now: number,
  dispatchRate: number,
): { state: GameState; event: AIFactionEvent } {
  if (state.marches.some((march) => march.factionId === relation.vassalFactionId)) {
    return { state, event: { kind: "joint_attack_unavailable", overlordFactionId: relation.overlordFactionId,
      vassalFactionId: relation.vassalFactionId, targetTerritoryId } };
  }
  const target = state.territories.find((territory) => territory.id === targetTerritoryId);
  if (!target || target.ownerFactionId === null
    || isFriendlyTerritory(state, relation.overlordFactionId, target.ownerFactionId)) {
    return { state, event: { kind: "joint_attack_unavailable", overlordFactionId: relation.overlordFactionId,
      vassalFactionId: relation.vassalFactionId, targetTerritoryId } };
  }
  const origin = selectMilitaryOrigin(state, relation.vassalFactionId);
  if (!origin?.combatState) {
    return { state, event: { kind: "joint_attack_unavailable", overlordFactionId: relation.overlordFactionId,
      vassalFactionId: relation.vassalFactionId, targetTerritoryId } };
  }
  const units: Record<string, number> = {};
  for (const [unitType, garrison] of Object.entries(origin.combatState.localGarrison).sort(([a], [b]) => a.localeCompare(b))) {
    if (unitType === "imperial_guard") continue;
    const amount = Math.floor((garrison ?? 0) * dispatchRate);
    if (amount > 0) units[unitType] = amount;
  }
  if (Object.keys(units).length === 0) {
    return { state, event: { kind: "joint_attack_unavailable", overlordFactionId: relation.overlordFactionId,
      vassalFactionId: relation.vassalFactionId, targetTerritoryId } };
  }
  const marchId = `vassal-attack-${relation.vassalFactionId}-${targetTerritoryId}-${Math.floor(now)}`;
  const result = executeFactionCommand(state, {
    type: "DispatchMarch",
    marchId,
    factionId: relation.vassalFactionId,
    targetTerritoryId,
    units,
    originTerritoryId: origin.id,
    combatOrder: chooseAICombatOrder(state, relation.vassalFactionId, targetTerritoryId, units),
  });
  return result.ok
    ? {
      state: result.state,
      event: { kind: "joint_attack_dispatched", overlordFactionId: relation.overlordFactionId,
        vassalFactionId: relation.vassalFactionId, targetTerritoryId, marchId },
    }
    : { state, event: { kind: "joint_attack_unavailable", overlordFactionId: relation.overlordFactionId,
      vassalFactionId: relation.vassalFactionId, targetTerritoryId } };
}

/**
 * Advances deterministic AI decisions and vassal services using game time.
 * Call from the central simulation tick alongside economy, queues and marches.
 */
function dispatchAutonomousExpansion(
  state: GameState,
  factionId: string,
  now: number,
  dispatchShare: number = AI_FACTION_RULES.jointAttackGarrisonShare,
  survivalMode = false,
): GameState {
  if (survivalMode || state.marches.some((march) => march.factionId === factionId)) return state;
  const capital = state.territories.find((territory) =>
    territory.ownerFactionId === factionId && territory.kind === "capital");
  if (!capital) return state;

  const overlordId = (state.vassalRelations ?? []).find((relation) =>
    relation.vassalFactionId === factionId)?.overlordFactionId;
  const distance = (territory: GameState["territories"][number]): number =>
    Math.hypot(territory.position.x - capital.position.x, territory.position.y - capital.position.y);
  const targetPool = state.territories.filter((territory) =>
    (territory.ownerFactionId === null && (territory.kind === "village" || territory.kind === "ruin"))
    || (territory.ownerFactionId !== null
      && territory.ownerFactionId !== factionId
      && territory.ownerFactionId !== overlordId));
  const originCandidates = ownedLocalSettlements(state, factionId).sort((a, b) => {
    const strength = (territory: typeof a) => Object.values(territory.combatState!.localGarrison)
      .reduce<number>((sum, count) => sum + (count ?? 0), 0);
    return strength(b) - strength(a)
      || Number(b.kind === "capital") - Number(a.kind === "capital")
      || a.id.localeCompare(b.id);
  });
  // Prefer the strongest garrison, but fall back to the next settlement if the
  // stronger origin is isolated from every legal expansion target by impassable terrain.
  let origin: (typeof originCandidates)[number] | undefined;
  let candidates: GameState["territories"] = [];
  for (const candidateOrigin of originCandidates) {
    const availableCount = Object.entries(candidateOrigin.combatState!.localGarrison)
      .reduce((sum, [unitType, garrison]) => unitType === "imperial_guard"
        ? sum : sum + (garrison ?? 0), 0);
    const dispatchableCount = Math.max(Math.floor(availableCount * dispatchShare), availableCount - 5);
    if (dispatchableCount < 5) continue;
    // The immutable world connectivity index is built once and reused for every target.
    const reachable = (territory: GameState["territories"][number]): boolean =>
      canMarchReach(state, candidateOrigin.position, territory.position);
    const reachableNeutralVillages = targetPool.filter((territory) =>
      territory.ownerFactionId === null && territory.kind === "village" && reachable(territory));
    const neutralVillages = reachableNeutralVillages.filter((territory) =>
      dispatchableCount >= Math.max(5, 2 * Object.values(territory.combatState?.localGarrison ?? {})
        .reduce<number>((sum, count) => sum + (count ?? 0), 0)));
    // Do not abandon reachable neutral villages for ruins or faction warfare
    // merely because the current force is too small to defeat their defenders.
    if (reachableNeutralVillages.length > 0 && neutralVillages.length === 0) continue;
    const neutralRuins = targetPool.filter((territory) =>
      territory.ownerFactionId === null && territory.kind === "ruin" && reachable(territory));
    const hostileTargets = targetPool.filter((territory) =>
      territory.ownerFactionId !== null && reachable(territory));
    const reachableTargets = neutralVillages.length > 0
      ? neutralVillages
      : neutralRuins.length > 0 ? neutralRuins : hostileTargets;
    if (reachableTargets.length > 0) {
      origin = candidateOrigin;
      candidates = reachableTargets;
      break;
    }
  }
  if (!origin?.combatState) return state;
  const retryPenalty = (territoryId: string): number => {
    const previous = latestVerifiedAICombatAssessment(state, factionId, territoryId);
    if (!previous) return 0;
    return previous.won ? 0 : 1000 + Math.max(0, previous.ownLosses - previous.opposingLosses);
  };
  const target = [...candidates].sort((a, b) =>
    retryPenalty(a.id) - retryPenalty(b.id)
    // All neutral candidates already meet the force threshold. Prefer the
    // nearest viable village so the first expansion does not waste travel time.
    || distance(a) - distance(b)
    || Object.values(a.combatState?.localGarrison ?? {}).reduce<number>((sum, count) => sum + (count ?? 0), 0)
      - Object.values(b.combatState?.localGarrison ?? {}).reduce<number>((sum, count) => sum + (count ?? 0), 0)
    || a.id.localeCompare(b.id))[0];
  if (!target) return state;

  const eligible = Object.entries(origin.combatState.localGarrison)
    .filter(([unitType, count]) => unitType !== "imperial_guard" && (count ?? 0) > 0)
    .map(([unitType, count]) => ({ unitType, count: count ?? 0 }))
    .sort((a, b) => a.unitType.localeCompare(b.unitType));
  const available = eligible.reduce((sum, entry) => sum + entry.count, 0);
  const defenders = Object.values(target.combatState?.localGarrison ?? {})
    .reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const required = Math.max(5, defenders * 2);
  const desired = Math.max(Math.floor(available * dispatchShare), required);
  // Keep at least five troops at the origin; never dispatch more than needed
  // merely because the garrison is large.
  if (desired > available - 5) return state;
  const allocations = eligible.map((entry) => {
    const exact = entry.count * desired / available;
    return { ...entry, amount: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = desired - allocations.reduce((sum, entry) => sum + entry.amount, 0);
  for (const entry of [...allocations].sort((a, b) =>
    b.remainder - a.remainder || a.unitType.localeCompare(b.unitType))) {
    if (remaining <= 0) break;
    if (entry.amount < entry.count) { entry.amount++; remaining--; }
  }
  const units: Record<string, number> = {};
  for (const entry of allocations) if (entry.amount > 0) units[entry.unitType] = entry.amount;
  const result = executeFactionCommand(state, {
    type: "DispatchMarch",
    marchId: `ai-expansion-${factionId}-${target.id}-${Math.floor(now)}`,
    factionId,
    targetTerritoryId: target.id,
    units,
    originTerritoryId: origin.id,
    combatOrder: chooseAICombatOrder(state, factionId, target.id, units),
  });
  return result.ok ? result.state : state;
}

/**
 * AI logistics is deliberately conservative: one active convoy per faction,
 * only completed origin markets can ship, and stockpiles retain a 25% reserve.
 * Candidate ranking and IDs are stable so identical states produce identical orders.
 */
export function dispatchAILogistics(
  state: GameState,
  factionId: string,
  now: number,
): { state: GameState; event?: AIFactionEvent } {
  const faction = factionById(state, factionId);
  if (!faction.aiControlled || (state.resourceTransports ?? []).some((item) => item.factionId === factionId)) {
    return { state };
  }
  const settlements = state.territories
    .filter((territory) => territory.ownerFactionId === factionId && territory.economyState && territory.combatState)
    .sort((a, b) => a.id.localeCompare(b.id));
  const resources: ResourceType[] = ["food", "wood", "stone", "iron", "gold"];
  const candidates: Array<{
    originId: string; destinationId: string; resource: ResourceType;
    amount: number; deficitRatio: number;
  }> = [];
  for (const origin of settlements) {
    const marketLevel = origin.combatState!.localBuildings.trading_post ?? 0;
    if (marketLevel < 1) continue;
    const capacity = marketLevel * RESOURCE_TRANSPORT_RULES.cargoCapacityPerMarketLevel;
    for (const destination of settlements) {
      if (destination.id === origin.id) continue;
      for (const resource of resources) {
        const source = origin.economyState!.resources[resource];
        const reserve = Math.floor(origin.economyState!.storageCapacity[resource] * 0.25);
        const surplus = Math.max(0, source - reserve);
        const target = destination.economyState!.resources[resource];
        const targetThreshold = Math.floor(destination.economyState!.storageCapacity[resource] * 0.5);
        const deficit = Math.max(0, targetThreshold - target);
        const amount = Math.min(capacity, surplus, deficit);
        if (amount <= 0) continue;
        candidates.push({
          originId: origin.id,
          destinationId: destination.id,
          resource,
          amount,
          deficitRatio: deficit / Math.max(1, destination.economyState!.storageCapacity[resource]),
        });
      }
    }
  }
  candidates.sort((a, b) =>
    b.deficitRatio - a.deficitRatio
    || b.amount - a.amount
    || a.destinationId.localeCompare(b.destinationId)
    || a.originId.localeCompare(b.originId)
    || a.resource.localeCompare(b.resource));
  const chosen = candidates[0];
  if (!chosen) return { state };
  const transportId = `ai-logistics-${factionId}-${chosen.originId}-${chosen.destinationId}-${chosen.resource}-${Math.floor(now)}`;
  const result = executeFactionCommand(state, {
    type: "DispatchResourceTransport",
    factionId,
    originSettlementId: chosen.originId,
    destinationSettlementId: chosen.destinationId,
    cargo: { [chosen.resource]: chosen.amount },
    transportId,
  });
  if (!result.ok) {
    // Stale reservations or ownership changes cause a safe no-op; the next decision retries.
    return { state };
  }
  return {
    state: result.state,
    event: {
      kind: "ai_resource_transport_dispatched",
      factionId,
      originSettlementId: chosen.originId,
      destinationSettlementId: chosen.destinationId,
      resource: chosen.resource,
      amount: chosen.amount,
      transportId,
    },
  };
}

export function tickAIFactions(
  state: GameState,
  dtSeconds: number,
  temperamentOptions: AITemperamentRuntimeOptions = {},
): AIFactionTickResult {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new Error("AI tick delta must be a finite, non-negative number of seconds.");
  }
  const now = state.elapsedSeconds + dtSeconds;
  let next: GameState = { ...state };
  // Temperament assignment is deterministic for an unchanged world roster.
  // Cache it across ticks; rebuild only if AI membership or a capital region changes.
  const temperamentAssignments = temperamentEnabled(temperamentOptions)
    ? getTemperamentAssignments(next)
    : undefined;
  const events: AIFactionEvent[] = [];
  const activeRelations: VassalRelation[] = [];
  for (const original of next.vassalRelations ?? []) {
    const relation: VassalRelation = { ...original };
    let ended = false;
    while (now >= relation.nextTributeAt) {
      const policy = getVassalPolicy(relation);
      const powerRatio = factionPowerRatio(next, relation);
      const delta = VASSAL_POLICY_RULES.discontentPerHour[policy]
        + (powerRatio < 1.5 ? VASSAL_POLICY_RULES.weakOverlordDiscontentPerHour : 0);
      const discontent = Math.min(100, Math.max(0, (relation.discontent ?? 0) + delta));
      relation.tributePolicy = policy; relation.discontent = discontent;
      relation.tributeRate = VASSAL_POLICY_RULES.tributeRate[policy];
      const paid = payTribute(next, relation, policy, discontent);
      next = paid.state;
      events.push({ kind: "tribute_paid", overlordFactionId: relation.overlordFactionId,
        vassalFactionId: relation.vassalFactionId, resources: paid.paid });
      const hour = Math.floor(relation.nextTributeAt / relation.tributeIntervalSeconds);
      const vassalState = getVassalState(discontent);
      if (vassalState === "rebellion") {
        const vassal = factionById(next, relation.vassalFactionId);
        const overlordCapital = next.territories.find(t => t.ownerFactionId === relation.overlordFactionId && t.kind === "capital");
        const origin = selectMilitaryOrigin(next, vassal.id);
        let marchId: string | undefined;
        if (overlordCapital && origin?.combatState && !next.marches.some(m => m.factionId === vassal.id)) {
          const units: Record<string, number> = {};
          const share = VASSAL_POLICY_RULES.strikeDispatchRate[policy];
          for (const [type, garrison] of Object.entries(origin.combatState.localGarrison).sort(([a], [b]) => a.localeCompare(b))) {
            if (type === "imperial_guard") continue;
            const count = Math.floor((garrison ?? 0) * share);
            if (count > 0) units[type] = count;
          }
          if (Object.keys(units).length) {
            marchId = "vassal-rebellion-" + vassal.id + "-" + hour;
            const result = executeFactionCommand(next, {
              type: "DispatchMarch",
              marchId,
              factionId: vassal.id,
              targetTerritoryId: overlordCapital.id,
              units,
              originTerritoryId: origin.id,
              combatOrder: chooseAICombatOrder(next, vassal.id, overlordCapital.id, units),
            });
            if (result.ok) next = result.state;
            else marchId = undefined;
          }
        }
        events.push({ kind: "vassal_rebellion", overlordFactionId: relation.overlordFactionId,
          vassalFactionId: relation.vassalFactionId, discontent, targetTerritoryId: overlordCapital?.id ?? "", marchId });
        next = appendChronicle(next, [{ type: "vassalage_ended", primaryFactionId: relation.overlordFactionId,
          secondaryFactionId: relation.vassalFactionId, data: { reason: "rebellion" } }]);
        ended = true; break;
      }
      const vassalFaction = factionById(next, relation.vassalFactionId);
      const vassalHooks = temperamentEnabled(temperamentOptions) && vassalFaction.aiControlled
        ? getAiTemperamentHooks(resolveFactionTemperament(next, relation.vassalFactionId, temperamentOptions, temperamentAssignments))
        : null;
      if (vassalState === "disloyal"
        && getVassalDecisionRoll(next.worldSeed, relation.vassalFactionId, hour, "independence")
          < (vassalHooks?.independenceProbability ?? 0.15)) {
        events.push({ kind: "vassal_independence", overlordFactionId: relation.overlordFactionId,
          vassalFactionId: relation.vassalFactionId, discontent });
        next = appendChronicle(next, [{ type: "vassalage_ended", primaryFactionId: relation.overlordFactionId,
          secondaryFactionId: relation.vassalFactionId, data: { reason: "independence" } }]);
        ended = true; break;
      }
      relation.nextTributeAt += relation.tributeIntervalSeconds;
    }
    if (ended) continue;
    if (relation.pendingAttackTargetTerritoryId) {
      const state = getVassalState(relation.discontent ?? 0);
      const hour = Math.floor(now / relation.tributeIntervalSeconds);
      const vassalFaction = factionById(next, relation.vassalFactionId);
      const vassalHooks = temperamentEnabled(temperamentOptions) && vassalFaction.aiControlled
        ? getAiTemperamentHooks(resolveFactionTemperament(next, relation.vassalFactionId, temperamentOptions, temperamentAssignments))
        : null;
      if (state === "restless"
        && getVassalDecisionRoll(next.worldSeed, relation.vassalFactionId, hour, "strike_refusal")
          < (vassalHooks?.strikeRefusalProbability ?? 0.30)) {
        events.push({ kind: "vassal_strike_refused", overlordFactionId: relation.overlordFactionId,
          vassalFactionId: relation.vassalFactionId, targetTerritoryId: relation.pendingAttackTargetTerritoryId });
      } else {
        const dispatched = dispatchVassalAttack(next, relation, relation.pendingAttackTargetTerritoryId, now,
          VASSAL_POLICY_RULES.strikeDispatchRate[getVassalPolicy(relation)]);
        next = dispatched.state; events.push(dispatched.event);
      }
    }
    activeRelations.push({ ...relation, pendingAttackTargetTerritoryId: undefined });
  }
  next = { ...next, vassalRelations: activeRelations };

  for (const faction of [...next.factions]) {
    if (!faction.aiControlled) continue;
    const lastDecision = faction.nextAiDecisionAt ?? 0;
    if (now < lastDecision) continue;
    const personality = temperamentEnabled(temperamentOptions)
      ? getAiTemperamentHooks(resolveFactionTemperament(next, faction.id, temperamentOptions, temperamentAssignments))
      : null;
    const survivalMode = temperamentEnabled(temperamentOptions)
      && isFactionInSurvivalMode(next, faction.id);
    const trainingBatchSize = personality && !survivalMode
      ? personality.trainingBatchSize : AI_FACTION_RULES.trainingBatchSize;
    const result = queueAutonomousDecision(next, faction.id, now, trainingBatchSize);
    next = {
      ...result.state,
      factions: result.state.factions.map((item) => item.id === faction.id
        ? { ...item, nextAiDecisionAt: now + AI_FACTION_RULES.decisionIntervalSeconds }
        : item),
    };
    next = dispatchAutonomousExpansion(next, faction.id, now,
      personality && !survivalMode ? personality.expansionShare : AI_FACTION_RULES.jointAttackGarrisonShare,
      survivalMode);
    const logistics = dispatchAILogistics(next, faction.id, now);
    next = logistics.state;
    if (logistics.event) events.push(logistics.event);
    events.push(...result.events);
  }

  return { state: next, events };
}
