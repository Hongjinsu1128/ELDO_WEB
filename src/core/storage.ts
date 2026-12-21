import type {
  BuildingType,
  FactionResources,
  HouseLegacyId,
  ImperialRelicEffect,
  LegacyProgress,
  ClimateZone,
  ResourceAmounts,
  UnitType,
  WorldTileState,
} from "./types";
import { isChronicleList, type ChronicleEvent } from "./chronicle";
import { generateContinentalWorld, generateWorld } from "./worldGen";

export interface BuildingQueueEntry {
  id: string;
  buildingType: BuildingType;
  targetLevel: number;
  remainingSeconds: number;
}

export interface UnitQueueEntry {
  id: string;
  unitType: UnitType | string;
  quantity: number;
  remainingSeconds: number;
}

export interface FactionQueues {
  buildings: BuildingQueueEntry[];
  units: UnitQueueEntry[];
}

export interface MarchState {
  id: string;
  factionId: string;
  origin: { x: number; y: number };
  destination: { x: number; y: number };
  units: Partial<Record<UnitType | string, number>>;
  status: "outbound" | "returning";
  /** Combat order selected at dispatch; legacy marches default to ASSAULT. */
  combatOrder?: "raid" | "skirmish" | "assault";
  remainingSeconds: number;
  cargo?: Partial<ResourceAmounts>;
  /** Current leg's deterministic movement route, encoded as "x,y" keys. */
  pathTileKeys?: string[];
}

export interface ResourceTransportState {
  id: string;
  factionId: string;
  originSettlementId: string;
  destinationSettlementId: string;
  cargo: ResourceAmounts;
  status: "outbound" | "returning";
  remainingSeconds: number;
  travelSeconds: number;
}

export interface TerritoryCombatRuntimeState {
  /** 0–100; siege assaults reduce this until ownership can change. */
  loyalty: number;
  /** Accumulated seconds toward the next deterministic loyalty recovery. */
  loyaltyRecoveryProgressSeconds: number;
  /** Settlement-local garrison quantities; canonical stack IDs are created at dispatch/arrival. */
  localGarrison: Partial<Record<UnitType, number>>;
  /** Settlement-local completed building levels. */
  localBuildings: Partial<Record<BuildingType, number>>;
  wallLevel: number;
  captureProtection: { protected: boolean; reason: string | null; source: string | null };
  occupation: { occupyingFactionId: string; sinceGameSecond: number } | null;
  combatTerrain: "plains" | "highland" | "forest" | "snow";
}

export interface SettlementEconomyState {
  /** Settlement-owned stockpile; no faction-wide pooling is implied. */
  resources: ResourceAmounts;
  /** Per-resource caps. Production and transfers may not exceed these values. */
  storageCapacity: ResourceAmounts;
  /** Population drives the settlement's gold income. */
  population: number;
  /** Lord-castle level is settlement-local and drives gold income/build speed. */
  lordCastleLevel: number;
  /** One active construction slot per settlement; recruitment is independent. */
  buildingQueue: BuildingQueueEntry[];
  unitQueue: UnitQueueEntry[];
}

export interface TerritoryState {
  id: string;
  ownerFactionId: string | null;
  position: { x: number; y: number };
  kind: "capital" | "city" | "village" | "ruin";
  houseLegacyId?: HouseLegacyId;
  imperialLegacyId?: string;
  /** Persisted local combat state used by the Combat V2 runtime. */
  combatState?: TerritoryCombatRuntimeState;
  /** Authoritative settlement stockpile, population and independent queues. */
  economyState?: SettlementEconomyState;
}

export interface VassalRelationState {
  overlordFactionId: string;
  vassalFactionId: string;
  tributeRate: number;
  tributeIntervalSeconds: number;
  nextTributeAt: number;
  /** Optional for legacy saves; defaults are derived from tributeRate and zero. */
  tributePolicy?: "generous" | "standard" | "harsh";
  discontent?: number;
  pendingAttackTargetTerritoryId?: string;
}

export interface FactionGameState {
  id: string;
  name: string;
  /** Set only after a successful coronation. */
  isKing?: boolean;
  /** Political rank; omitted in legacy saves and interpreted as lord (unless isKing). */
  rank?: "lord" | "grand_lord" | "king";
  /** Accumulated political prestige; absent in legacy saves and treated as zero. */
  prestige?: number;
  /** Marks a non-player faction for deterministic autonomous decisions. */
  aiControlled?: boolean;
  nextAiDecisionAt?: number;
  resources: FactionResources;
  queues: FactionQueues;
  legacyProgress: LegacyProgress;
  /** Effects are persisted as acquired relic state, not recalculated or discarded. */
  relicEffects: ImperialRelicEffect[];
  units: Partial<Record<UnitType | string, number>>;
  /** Resource building levels; omitted in older saves and treated as level zero. */
  buildings?: Partial<Record<BuildingType, number>>;
}

/** Complete serializable simulation snapshot. All timers are stored in seconds. */
export interface VictoryState {
  winnerFactionId: string;
  achievedAtSeconds: number;
  summary: {
    controlledRegions: ClimateZone[];
    controlledTerritoryCount: number;
    defeatedFactionIds: string[];
    elapsedSeconds: number;
  };
}

export interface GameState {
  schemaVersion: 3;
  worldSeed: string;
  /** Missing on older saves; absence selects the original quadrant generator. */
  worldGenerationVersion?: "continental-v2" | "continental-v3";
  worldWidth: number;
  worldHeight: number;
  /** Complete tile control layer; terrain is deterministic from worldSeed. */
  worldTiles: WorldTileState[];
  elapsedSeconds: number;
  factions: FactionGameState[];
  marches: MarchState[];
  /** Active settlement-to-settlement merchant convoys. */
  resourceTransports?: ResourceTransportState[];
  territories: TerritoryState[];
  /** Optional for backwards compatibility with saves created before Phase 4.2. */
  vassalRelations?: VassalRelationState[];
  /** Set once when a crowned faction achieves continental hegemony. */
  victory?: VictoryState;
  /** Append-only World Chronicle (Phase 8.1). Never pruned; see docs/PHASE8_WORLD_CHRONICLE.md. */
  chronicle: ChronicleEvent[];
  /** Canonical, JSON-safe Combat V2 replay envelopes, stored as verified serialized strings. */
  combatReplays?: string[];
  /** Compact AI-only projections of settled Combat V2 outcomes; never recomputed by AI. */
  aiCombatAssessments?: AICombatAssessment[];
}

export interface AICombatAssessment {
  battleId: string;
  factionId: string;
  targetTerritoryId: string;
  commandType: "raid" | "skirmish" | "assault" | "reinforce" | "vassal_strike";
  resolvedAtSeconds: number;
  won: boolean;
  isAttackerSide: boolean;
  ownLosses: number;
  friendlyLosses: number;
  opposingLosses: number;
  captureEligible: boolean;
  resultCode: string;
  snapshotHash: string;
  canonicalOutputHash: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const GAME_STATE_SCHEMA_VERSION = 3;
export const DEFAULT_SAVE_KEY = "eldoria:save:v1";

interface SaveEnvelope {
  format: "eldoria-save";
  version: typeof GAME_STATE_SCHEMA_VERSION;
  savedAt: string;
  state: GameState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isCoordinate(value: unknown): value is { x: number; y: number } {
  return isRecord(value)
    && Number.isSafeInteger(value.x)
    && Number.isSafeInteger(value.y)
    && (value.x as number) >= 0
    && (value.y as number) >= 0;
}

function isResourceAmounts(value: unknown): value is ResourceAmounts {
  if (!isRecord(value)) return false;
  return ["wood", "stone", "iron", "food", "gold"].every(
    (key) => isFiniteNonNegative(value[key]),
  );
}

function isLegacyProgress(value: unknown): value is LegacyProgress {
  if (!isRecord(value) || !isRecord(value.houseLegacyLevels) || !Array.isArray(value.imperialLegacyIds)) {
    return false;
  }
  return Object.entries(value.houseLegacyLevels).every(
    ([key, level]) => key.startsWith("house_") && Number.isSafeInteger(level) && (level as number) >= 0,
  ) && value.imperialLegacyIds.every((id) => typeof id === "string" && id.length > 0);
}

function isBuildingQueue(value: unknown): value is BuildingQueueEntry[] {
  return Array.isArray(value) && value.every((entry) =>
    isRecord(entry)
    && typeof entry.id === "string"
    && typeof entry.buildingType === "string"
    && ["lumber_mill", "quarry", "iron_mine", "farm", "trading_post", "barracks", "stable", "siege_workshop", "wall", "legacy_hall"].includes(entry.buildingType)
    && Number.isSafeInteger(entry.targetLevel)
    && (entry.targetLevel as number) > 0
    && isFiniteNonNegative(entry.remainingSeconds),
  );
}

function isUnitQueue(value: unknown): value is UnitQueueEntry[] {
  return Array.isArray(value) && value.every((entry) =>
    isRecord(entry)
    && typeof entry.id === "string"
    && typeof entry.unitType === "string"
    && Number.isSafeInteger(entry.quantity)
    && (entry.quantity as number) > 0
    && isFiniteNonNegative(entry.remainingSeconds),
  );
}

function isFaction(value: unknown): value is FactionGameState {
  if (!isRecord(value) || !isRecord(value.queues)) return false;
  return typeof value.id === "string"
    && value.id.length > 0
    && typeof value.name === "string"
    && (value.isKing === undefined || typeof value.isKing === "boolean")
    && (value.rank === undefined || ["lord", "grand_lord", "king"].includes(String(value.rank)))
    && (value.rank !== "king" || value.isKing === true)
    && (value.prestige === undefined || isFiniteNonNegative(value.prestige))
    && (value.aiControlled === undefined || typeof value.aiControlled === "boolean")
    && (value.nextAiDecisionAt === undefined || isFiniteNonNegative(value.nextAiDecisionAt))
    && isResourceAmounts(value.resources)
    && isBuildingQueue(value.queues.buildings)
    && isUnitQueue(value.queues.units)
    && isLegacyProgress(value.legacyProgress)
    && Array.isArray(value.relicEffects)
    && value.relicEffects.every((effect) =>
      isRecord(effect)
      && typeof effect.type === "string"
      && typeof effect.value === "number"
      && Number.isFinite(effect.value),
    )
    && isRecord(value.units)
    && Object.values(value.units).every(isFiniteNonNegative)
    && (value.buildings === undefined || isRecord(value.buildings)
      && Object.entries(value.buildings).every(([building, level]) =>
        ["lumber_mill", "quarry", "iron_mine", "farm", "trading_post", "barracks", "stable", "siege_workshop", "wall", "legacy_hall"].includes(building)
        && Number.isSafeInteger(level)
        && (level as number) >= 0));
}

function isMarch(value: unknown): value is MarchState {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.factionId === "string"
    && isCoordinate(value.origin)
    && isCoordinate(value.destination)
    && isRecord(value.units)
    && Object.values(value.units).every(isFiniteNonNegative)
    && (value.status === "outbound" || value.status === "returning")
    && (value.combatOrder === undefined || ["raid", "skirmish", "assault"].includes(String(value.combatOrder)))
    && isFiniteNonNegative(value.remainingSeconds)
    && (value.cargo === undefined || isRecord(value.cargo)
      && Object.values(value.cargo).every(isFiniteNonNegative))
    && (value.pathTileKeys === undefined || Array.isArray(value.pathTileKeys)
      && value.pathTileKeys.every((key) => typeof key === "string" && key.length > 0));
}

function isResourceTransport(value: unknown): value is ResourceTransportState {
  return isRecord(value)
    && typeof value.id === "string" && value.id.length > 0
    && typeof value.factionId === "string" && value.factionId.length > 0
    && typeof value.originSettlementId === "string" && value.originSettlementId.length > 0
    && typeof value.destinationSettlementId === "string" && value.destinationSettlementId.length > 0
    && value.originSettlementId !== value.destinationSettlementId
    && isResourceAmounts(value.cargo)
    && Object.values(value.cargo).some((amount) => amount > 0)
    && (value.status === "outbound" || value.status === "returning")
    && isFiniteNonNegative(value.remainingSeconds)
    && Number.isSafeInteger(value.travelSeconds) && (value.travelSeconds as number) > 0
    && value.remainingSeconds <= value.travelSeconds;
}

function isSettlementEconomy(value: unknown): value is SettlementEconomyState {
  if (!isRecord(value)
    || !isResourceAmounts(value.resources)
    || !isResourceAmounts(value.storageCapacity)
    || !Number.isSafeInteger(value.population) || (value.population as number) < 0
    || !Number.isSafeInteger(value.lordCastleLevel) || (value.lordCastleLevel as number) < 0
    || !isBuildingQueue(value.buildingQueue)
    || !isUnitQueue(value.unitQueue)
    || value.buildingQueue.length > 1) return false;
  const resources = value.resources as ResourceAmounts;
  const capacity = value.storageCapacity as ResourceAmounts;
  return (Object.keys(resources) as Array<keyof ResourceAmounts>).every((key) =>
    resources[key] <= capacity[key]);
}

function isTerritory(value: unknown): value is TerritoryState {
  if (!isRecord(value)
    || typeof value.id !== "string"
    || (typeof value.ownerFactionId !== "string" && value.ownerFactionId !== null)
    || !isCoordinate(value.position)
    || !["capital", "city", "village", "ruin"].includes(String(value.kind))
    || (value.houseLegacyId !== undefined && typeof value.houseLegacyId !== "string")
    || (value.imperialLegacyId !== undefined && typeof value.imperialLegacyId !== "string")
    || (value.economyState !== undefined && !isSettlementEconomy(value.economyState))) return false;
  if (value.combatState === undefined) return true;
  const combat = value.combatState;
  return isRecord(combat)
    && Number.isSafeInteger(combat.loyalty) && (combat.loyalty as number) >= 0 && (combat.loyalty as number) <= 100
    && isFiniteNonNegative(combat.loyaltyRecoveryProgressSeconds)
    && isRecord(combat.localGarrison)
    && Object.entries(combat.localGarrison).every(([unit, count]) =>
      ["spearman", "archer", "cavalry", "ram", "catapult"].includes(unit) && isFiniteNonNegative(count))
    && isRecord(combat.localBuildings)
    && Object.entries(combat.localBuildings).every(([building, level]) =>
      ["lumber_mill", "quarry", "iron_mine", "farm", "trading_post", "barracks", "stable", "siege_workshop", "wall", "legacy_hall"].includes(building)
      && Number.isSafeInteger(level) && (level as number) >= 0)
    && Number.isSafeInteger(combat.wallLevel) && (combat.wallLevel as number) >= 0
    && isRecord(combat.captureProtection)
    && typeof combat.captureProtection.protected === "boolean"
    && (combat.captureProtection.reason === null || typeof combat.captureProtection.reason === "string")
    && (combat.captureProtection.source === null || typeof combat.captureProtection.source === "string")
    && (combat.occupation === null || isRecord(combat.occupation)
      && typeof combat.occupation.occupyingFactionId === "string"
      && isFiniteNonNegative(combat.occupation.sinceGameSecond))
    && ["plains", "highland", "forest", "snow"].includes(String(combat.combatTerrain));
}

/** Validates a state before it can be serialized or accepted from a save file. */
export function isGameState(value: unknown): value is GameState {
  return isRecord(value)
    && value.schemaVersion === GAME_STATE_SCHEMA_VERSION
    && isChronicleList(value.chronicle)
    && (value.resourceTransports === undefined || Array.isArray(value.resourceTransports)
      && value.resourceTransports.length <= 10000
      && value.resourceTransports.every(isResourceTransport)
      && new Set(value.resourceTransports.map((transport) => transport.id)).size === value.resourceTransports.length)
    && (value.combatReplays === undefined || Array.isArray(value.combatReplays)
      && value.combatReplays.every((record) => typeof record === "string"))
    && (value.aiCombatAssessments === undefined || Array.isArray(value.aiCombatAssessments)
      && value.aiCombatAssessments.length <= 500
      && value.aiCombatAssessments.every((assessment) => isRecord(assessment)
        && typeof assessment.battleId === "string" && assessment.battleId.length > 0
        && typeof assessment.factionId === "string" && assessment.factionId.length > 0
        && typeof assessment.targetTerritoryId === "string" && assessment.targetTerritoryId.length > 0
        && ["raid", "skirmish", "assault", "reinforce", "vassal_strike"].includes(String(assessment.commandType))
        && isFiniteNonNegative(assessment.resolvedAtSeconds)
        && typeof assessment.won === "boolean" && typeof assessment.isAttackerSide === "boolean"
        && [assessment.ownLosses, assessment.friendlyLosses, assessment.opposingLosses].every((count) =>
          Number.isSafeInteger(count) && (count as number) >= 0)
        && typeof assessment.captureEligible === "boolean"
        && typeof assessment.resultCode === "string"
        && typeof assessment.snapshotHash === "string" && /^[0-9a-f]{64}$/.test(assessment.snapshotHash)
        && typeof assessment.canonicalOutputHash === "string" && /^[0-9a-f]{64}$/.test(assessment.canonicalOutputHash)))
    && isGameStateBody(value);
}

/**
 * Checks cross-entity references and deterministic world invariants that cannot be
 * validated by checking individual object shapes alone.
 */
function hasValidGameStateReferences(value: Record<string, unknown>): boolean {
  const factions = value.factions as FactionGameState[];
  const factionIds = new Set(factions.map((faction) => faction.id));
  if (factionIds.size !== factions.length) return false;

  const width = value.worldWidth as number;
  const height = value.worldHeight as number;
  const worldSeed = value.worldSeed as string;
  if (!worldSeed.trim()) return false;

  let generated: ReturnType<typeof generateWorld>;
  try {
    generated = (value.worldGenerationVersion === "continental-v2" || value.worldGenerationVersion === "continental-v3" ? generateContinentalWorld : generateWorld)(worldSeed, {
      width,
      height,
      villageCount: 0,
      ruinCount: 0,
      aiFactionCount: 0,
      terrainRevision: value.worldGenerationVersion === "continental-v2" ? "v2" : "v3",
    });
  } catch {
    return false;
  }

  const tileByKey = new Map<string, WorldTileState>();
  const expectedTiles = new Map(generated.tiles.map((tile) => [tile.x + "," + tile.y, tile]));
  for (const tile of value.worldTiles as WorldTileState[]) {
    const key = tile.x + "," + tile.y;
    const expected = expectedTiles.get(key);
    if (!expected
      || expected.climateZone !== tile.climateZone
      || expected.terrain !== tile.terrain
      || (tile.ownerFactionId !== null && !factionIds.has(tile.ownerFactionId))) {
      return false;
    }
    tileByKey.set(key, tile);
  }
  if (tileByKey.size !== width * height) return false;

  const territories = value.territories as TerritoryState[];
  const territoryIds = new Set<string>();
  const territoryCoordinates = new Set<string>();
  for (const territory of territories) {
    const key = territory.position.x + "," + territory.position.y;
    if (territoryIds.has(territory.id)
      || territoryCoordinates.has(key)
      || territory.position.x >= width
      || territory.position.y >= height
      || (territory.ownerFactionId !== null && !factionIds.has(territory.ownerFactionId))
      || !tileByKey.has(key)) {
      return false;
    }
    territoryIds.add(territory.id);
    territoryCoordinates.add(key);
  }

  const assessments = (value.aiCombatAssessments ?? []) as AICombatAssessment[];
  if (assessments.some((assessment) => !factionIds.has(assessment.factionId)
    || !territoryIds.has(assessment.targetTerritoryId))) return false;

  const transports = (value.resourceTransports ?? []) as ResourceTransportState[];
  if (transports.some((transport) => {
    const origin = territories.find((territory) => territory.id === transport.originSettlementId);
    const destination = territories.find((territory) => territory.id === transport.destinationSettlementId);
    return !factionIds.has(transport.factionId)
      || !origin || !destination
      || !origin.economyState || !destination.economyState
      || (transport.status === "outbound" && origin.ownerFactionId !== transport.factionId)
      || (transport.status === "returning" && destination.ownerFactionId === transport.factionId
        && origin.ownerFactionId !== transport.factionId);
  })) return false;

  const marches = value.marches as MarchState[];
  const marchIds = new Set<string>();
  const isValidPath = (keys: string[]): boolean => {
    for (let index = 0; index < keys.length; index += 1) {
      const match = /^(\d+),(\d+)$/.exec(keys[index]);
      if (!match) return false;
      const x = Number(match[1]);
      const y = Number(match[2]);
      if (x >= width || y >= height || !tileByKey.has(keys[index])) return false;
      if (index > 0) {
        const previous = /^(\d+),(\d+)$/.exec(keys[index - 1]);
        if (!previous) return false;
        const dx = Math.abs(x - Number(previous[1]));
        const dy = Math.abs(y - Number(previous[2]));
        if (dx + dy !== 1) return false;
      }
    }
    return true;
  };

  for (const march of marches) {
    if (marchIds.has(march.id)
      || !factionIds.has(march.factionId)
      || march.origin.x >= width || march.origin.y >= height
      || march.destination.x >= width || march.destination.y >= height
      || (march.pathTileKeys !== undefined && !isValidPath(march.pathTileKeys))) {
      return false;
    }
    if (march.pathTileKeys && march.pathTileKeys.length > 0) {
      const expectedStart = march.status === "outbound" ? march.origin : march.destination;
      const expectedEnd = march.status === "outbound" ? march.destination : march.origin;
      if (march.pathTileKeys[0] !== expectedStart.x + "," + expectedStart.y
        || march.pathTileKeys[march.pathTileKeys.length - 1] !== expectedEnd.x + "," + expectedEnd.y) {
        return false;
      }
    }
    marchIds.add(march.id);
  }

  const relations = (value.vassalRelations ?? []) as VassalRelationState[];
  const parentByVassal = new Map<string, string>();
  for (const relation of relations) {
    if (!factionIds.has(relation.overlordFactionId)
      || !factionIds.has(relation.vassalFactionId)
      || parentByVassal.has(relation.vassalFactionId)
      || (relation.pendingAttackTargetTerritoryId !== undefined
        && !territoryIds.has(relation.pendingAttackTargetTerritoryId))) {
      return false;
    }
    parentByVassal.set(relation.vassalFactionId, relation.overlordFactionId);
  }
  for (const vassalId of parentByVassal.keys()) {
    const visited = new Set<string>();
    let currentId: string | undefined = vassalId;
    while (currentId !== undefined) {
      if (visited.has(currentId)) return false;
      visited.add(currentId);
      currentId = parentByVassal.get(currentId);
    }
  }

  const victory = value.victory as VictoryState | undefined;
  if (victory && (!factionIds.has(victory.winnerFactionId)
    || victory.summary.defeatedFactionIds.some((id) => !factionIds.has(id)))) {
    return false;
  }
  return true;
}

/** Validates everything shared by schema v2 and v3 (all fields except schemaVersion/chronicle). */
function isGameStateBody(value: Record<string, unknown>): boolean {
  return true
    && (value.worldGenerationVersion === undefined || value.worldGenerationVersion === "continental-v2" || value.worldGenerationVersion === "continental-v3")
    && typeof value.worldSeed === "string"
    && Number.isSafeInteger(value.worldWidth) && (value.worldWidth as number) >= 2
    && Number.isSafeInteger(value.worldHeight) && (value.worldHeight as number) >= 2
    && Array.isArray(value.worldTiles) && value.worldTiles.length === (value.worldWidth as number) * (value.worldHeight as number)
    && value.worldTiles.every((tile) => isRecord(tile)
      && Number.isSafeInteger(tile.x) && (tile.x as number) >= 0 && (tile.x as number) < (value.worldWidth as number)
      && Number.isSafeInteger(tile.y) && (tile.y as number) >= 0 && (tile.y as number) < (value.worldHeight as number)
      && ["north", "south", "west", "east"].includes(String(tile.climateZone))
      && ["snowfield", "tundra", "coast", "jungle", "forest", "highland", "desert", "volcanic", "grassland", "mountain", "snow_mountain", "desert_mountain", "ocean", "shallow_water", "rocky_shore", "river", "wasteland"].includes(String(tile.terrain))
      && (typeof tile.ownerFactionId === "string" || tile.ownerFactionId === null))
    && new Set(value.worldTiles.map((tile) => `${String((tile as Record<string, unknown>).x)},${String((tile as Record<string, unknown>).y)}`)).size === value.worldTiles.length
    && typeof value.worldSeed === "string"
    && isFiniteNonNegative(value.elapsedSeconds)
    && Array.isArray(value.factions)
    && value.factions.every(isFaction)
    && Array.isArray(value.marches)
    && value.marches.every(isMarch)
    && Array.isArray(value.territories)
    && value.territories.every(isTerritory)
    && (value.victory === undefined || isRecord(value.victory)
      && typeof value.victory.winnerFactionId === "string" && value.victory.winnerFactionId.length > 0
      && isFiniteNonNegative(value.victory.achievedAtSeconds)
      && isRecord(value.victory.summary)
      && Array.isArray(value.victory.summary.controlledRegions)
      && value.victory.summary.controlledRegions.every((zone) => ["north", "south", "west", "east"].includes(String(zone)))
      && Number.isSafeInteger(value.victory.summary.controlledTerritoryCount)
      && (value.victory.summary.controlledTerritoryCount as number) >= 0
      && Array.isArray(value.victory.summary.defeatedFactionIds)
      && value.victory.summary.defeatedFactionIds.every((id) => typeof id === "string" && id.length > 0)
      && isFiniteNonNegative(value.victory.summary.elapsedSeconds))
    && (value.vassalRelations === undefined || Array.isArray(value.vassalRelations)
      && value.vassalRelations.every((relation) => isRecord(relation)
        && typeof relation.overlordFactionId === "string" && relation.overlordFactionId.length > 0
        && typeof relation.vassalFactionId === "string" && relation.vassalFactionId.length > 0
        && relation.overlordFactionId !== relation.vassalFactionId
        && typeof relation.tributeRate === "number" && Number.isFinite(relation.tributeRate)
        && relation.tributeRate >= 0 && relation.tributeRate <= 1
        && isFiniteNonNegative(relation.tributeIntervalSeconds) && relation.tributeIntervalSeconds > 0
        && isFiniteNonNegative(relation.nextTributeAt)
        && (relation.tributePolicy === undefined || ["generous", "standard", "harsh"].includes(String(relation.tributePolicy)))
        && (relation.discontent === undefined || typeof relation.discontent === "number"
          && Number.isFinite(relation.discontent) && relation.discontent >= 0 && relation.discontent <= 100)
        && (relation.pendingAttackTargetTerritoryId === undefined
          || typeof relation.pendingAttackTargetTerritoryId === "string")))
    && hasValidGameStateReferences(value);
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}


/**
 * Migrates a validated schema-v1 snapshot by regenerating its deterministic map.
 * Only existing settlement coordinates receive ownership; no territorial expansion is inferred.
 */
export function migrateGameState(value: unknown, fromVersion: number): GameState {
  if (fromVersion === GAME_STATE_SCHEMA_VERSION) {
    if (!isGameState(value)) throw new Error("Save data is incomplete or contains invalid game state values.");
    return cloneJson(value);
  }
  if (fromVersion === 2) {
    // v2 -> v3: add an empty chronicle. No history is invented for legacy progress.
    if (!isRecord(value) || value.schemaVersion !== 2 || !isGameStateBody(value)) {
      throw new Error("Save data is incomplete or contains invalid game state values.");
    }
    const upgraded = { ...value, schemaVersion: GAME_STATE_SCHEMA_VERSION, chronicle: [] };
    if (!isGameState(upgraded)) throw new Error("Migrated save failed current schema validation.");
    return cloneJson(upgraded);
  }
  if (fromVersion !== 1 || !isRecord(value) || value.schemaVersion !== 1) {
    throw new Error(`Unsupported save version: ${String(fromVersion)}.`);
  }

  const worldSeed = value.worldSeed;
  if (typeof worldSeed !== "string" || !worldSeed.trim() || !Array.isArray(value.territories)) {
    throw new Error("Legacy save is missing world generation or territory data.");
  }
  const isContinental = value.worldGenerationVersion === "continental-v2"
    || value.worldGenerationVersion === "continental-v3";
  const generated = isContinental
    ? generateContinentalWorld(worldSeed, {
      terrainRevision: value.worldGenerationVersion === "continental-v2" ? "v2" : "v3",
    })
    : generateWorld(worldSeed);
  const ownerByCoordinate = new Map<string, string | null>();
  for (const territory of value.territories) {
    if (!isTerritory(territory)
      || territory.position.x >= generated.width
      || territory.position.y >= generated.height) {
      throw new Error("Legacy save contains a territory outside the generated world.");
    }
    const key = `${territory.position.x},${territory.position.y}`;
    if (ownerByCoordinate.has(key)) throw new Error("Legacy save contains overlapping territories.");
    ownerByCoordinate.set(key, territory.ownerFactionId);
  }
  const worldTiles: WorldTileState[] = generated.tiles.map((tile) => ({
    ...tile,
    ownerFactionId: ownerByCoordinate.get(`${tile.x},${tile.y}`) ?? null,
  }));
  const migrated = {
    ...value,
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    worldWidth: generated.width,
    worldHeight: generated.height,
    worldTiles,
    chronicle: [],
  };
  if (!isGameState(migrated)) throw new Error("Migrated save failed current schema validation.");
  return cloneJson(migrated);
}

/** Converts a validated game snapshot into a versioned JSON save document. */
export function serializeGameState(state: GameState): string {
  if (!isGameState(state)) {
    throw new Error("Cannot serialize an invalid ELDORIA game state.");
  }
  const envelope: SaveEnvelope = {
    format: "eldoria-save",
    version: GAME_STATE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    state: cloneJson(state),
  };
  return JSON.stringify(envelope);
}

/** Parses and validates a save document. Unknown schema versions fail explicitly. */
export function deserializeGameState(serialized: string): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized) as unknown;
  } catch {
    throw new Error("Save data is not valid JSON.");
  }

  if (!isRecord(parsed) || parsed.format !== "eldoria-save") {
    throw new Error("Unrecognized ELDORIA save format.");
  }
  if (typeof parsed.version !== "number" || !Number.isSafeInteger(parsed.version)
    || parsed.version < 1 || parsed.version > GAME_STATE_SCHEMA_VERSION) {
    throw new Error(`Unsupported save version: ${String(parsed.version)}.`);
  }
  return migrateGameState(parsed.state, parsed.version);
}

/** Saves to an injected Storage-compatible adapter (pass window.localStorage in the browser). */
export function saveGameState(
  state: GameState,
  storage: StorageLike,
  key = DEFAULT_SAVE_KEY,
): void {
  if (!key) throw new Error("Save key must not be empty.");
  storage.setItem(key, serializeGameState(state));
}

/** Returns null when no save exists; malformed or incompatible saves throw an error. */
export function loadGameState(
  storage: StorageLike,
  key = DEFAULT_SAVE_KEY,
): GameState | null {
  if (!key) throw new Error("Save key must not be empty.");
  const serialized = storage.getItem(key);
  return serialized === null ? null : deserializeGameState(serialized);
}

export function deleteGameState(
  storage: StorageLike,
  key = DEFAULT_SAVE_KEY,
): void {
  if (!key) throw new Error("Save key must not be empty.");
  storage.removeItem(key);
}

/** File export/import use the same portable JSON format as local storage. */
export function exportGameState(state: GameState): string {
  return serializeGameState(state);
}

export function importGameState(fileContents: string): GameState {
  return deserializeGameState(fileContents);
}
