import { RESOURCE_TYPES, type ResourceType } from "../types";
import { generateContinentalWorld, generateWorld } from "../worldGen";
import { canonicalJson, sha256Hex } from "./canonical";
import { COMBAT_PARAMETER_MANIFEST } from "./parameters";
import { BALANCE_PARAMETER_VERSION, COMBAT_Q_SCALE, COMBAT_RULESET_VERSION } from "./versions";
import type {
  CanonicalBuildingId,
  CombatTerrain,
  CombatUnitId,
  UnitStack,
  TerritoryCombatState,
} from "./types";
import type { CombatFactionAccount, CombatWorldState } from "./settlementTypes";
import {
  decimalTokenToSafeInteger,
  isLosslessJsonNumber,
  nonNegativeDecimalTokenToQ,
  parseLosslessJson,
  type LosslessJsonNumber,
  type LosslessJsonValue,
} from "./losslessJson";

type JsonObject = { readonly [key: string]: LosslessJsonValue };

export interface TerritoryMigrationInitialState {
  readonly loyalty: number;
  readonly loyaltyRecoveryProgressSecondsQ: bigint;
  readonly localGarrison: readonly UnitStack[];
  readonly localBuildings: Readonly<Partial<Record<CanonicalBuildingId, number>>>;
  readonly wallLevel: number;
  readonly captureProtection: TerritoryCombatState["captureProtection"];
  readonly occupation: TerritoryCombatState["occupation"];
}

export interface V3CombatMigrationConfig {
  readonly worldGenerationVersion: string;
  /** Must contain an explicit entry for every saved territory, including explicit empty garrisons/buildings. */
  readonly territoryInitialStates: Readonly<Record<string, TerritoryMigrationInitialState>>;
}

export interface ResourceConversionReport {
  readonly rawDecimalToken: string;
  readonly balanceQ: string;
  readonly residualNumerator: string;
  readonly residualDenominator: string;
}

export interface TerritoryTerrainPreview {
  readonly territoryId: string;
  readonly ownerFactionId: string | null;
  readonly visualTerrainId: string;
  readonly combatTerrainId: CombatTerrain | null;
  readonly hasExplicitInitialState: boolean;
}

export interface CombatMigrationProjection {
  readonly sourceSchemaVersion: 3;
  readonly targetSchemaVersion: 4;
  readonly sourcePayloadHash: string;
  readonly migrationId: string;
  readonly worldSeed: string;
  readonly worldWidth: number;
  readonly worldHeight: number;
  readonly worldGenerationVersion: string;
  readonly combatRulesetVersion: typeof COMBAT_RULESET_VERSION;
  readonly balanceParameterVersion: typeof BALANCE_PARAMETER_VERSION;
  readonly elapsedGameSecondsQ: bigint;
  readonly combatWorld: CombatWorldState;
  readonly legacyUnitReserveByFaction: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly legacyFactionBuildingsByFaction: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly legacyMarchIds: readonly string[];
}

export interface V3CombatMigrationPreview {
  readonly status: "blocked" | "ready_for_approval";
  readonly readyForApproval: boolean;
  readonly actualMigrationApplied: false;
  readonly requiresExplicitG3Approval: true;
  readonly originalPayloadUnchanged: true;
  readonly sourcePayloadHash: string;
  readonly migrationId: string;
  readonly sourceSchemaVersion: 3;
  readonly targetSchemaVersion: 4;
  readonly resourceConversions: Readonly<Record<string, Readonly<Record<ResourceType, ResourceConversionReport>>>>;
  readonly territoryTerrain: readonly TerritoryTerrainPreview[];
  readonly legacyMarchCount: number;
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
  readonly projection?: CombatMigrationProjection;
}

const TERRAIN_MAP: Readonly<Record<string, CombatTerrain>> = {
  snowfield: "snow",
  tundra: "snow",
  snow_mountain: "snow",
  coast: "plains",
  jungle: "forest",
  forest: "forest",
  grassland: "plains",
  highland: "highland",
  mountain: "highland",
  desert_mountain: "highland",
  desert: "plains",
  volcanic: "highland",
};
const CANONICAL_BUILDINGS = new Set<CanonicalBuildingId>([
  "barracks", "farm", "iron_mine", "legacy_hall", "lumber_mill",
  "quarry", "siege_workshop", "stable", "trading_post",
]);
/**
 * Explicit compatibility contract for persisted GameState v3 unit IDs.
 * No conversion is applied to active v3 saves. The old generic siege_engine
 * cannot be losslessly split into the C1 ram/catapult pair without player input.
 */
export const LEGACY_V3_UNIT_COMPATIBILITY = {
  spearman: { kind: "direct", combatUnitId: "spearman" },
  archer: { kind: "direct", combatUnitId: "archer" },
  heavy_cavalry: { kind: "direct", combatUnitId: "cavalry" },
  siege_engine: { kind: "requires_choice", candidates: ["ram", "catapult"] },
} as const;

export type LegacyV3UnitId = keyof typeof LEGACY_V3_UNIT_COMPATIBILITY;
export type LegacyV3SiegeChoice = "ram" | "catapult";

export function resolveLegacyV3UnitCompatibility(
  legacyUnitId: LegacyV3UnitId,
  siegeChoice?: LegacyV3SiegeChoice,
): CombatUnitId | null {
  const mapping = LEGACY_V3_UNIT_COMPATIBILITY[legacyUnitId];
  if (mapping.kind === "direct") return mapping.combatUnitId;
  if (siegeChoice === undefined) return null;
  if (!mapping.candidates.includes(siegeChoice)) {
    throw new Error("Legacy siege_engine conversion requires an explicit ram or catapult choice.");
  }
  return siegeChoice;
}

const LEGACY_DEPLOYABLE_UNITS = new Set<CombatUnitId>(["spearman", "archer"]);
const ZERO_RESOURCES = (): Record<ResourceType, bigint> => ({
  wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n,
});

function asObject(value: LosslessJsonValue | undefined, label: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value) || isLosslessJsonNumber(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as JsonObject;
}

function asArray(value: LosslessJsonValue | undefined, label: string): readonly LosslessJsonValue[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}

function asString(value: LosslessJsonValue | undefined, label: string): string {
  if (typeof value !== "string") throw new Error(`${label} must be a string.`);
  return value;
}

function asNumberToken(value: LosslessJsonValue | undefined, label: string): LosslessJsonNumber {
  if (!isLosslessJsonNumber(value)) throw new Error(`${label} must be a JSON number token.`);
  return value;
}

function asSafeInteger(value: LosslessJsonValue | undefined, label: string): number {
  return decimalTokenToSafeInteger(asNumberToken(value, label), label);
}

function asNullableString(value: LosslessJsonValue | undefined, label: string): string | null {
  if (value === null) return null;
  return asString(value, label);
}

function addBlocker(blockers: string[], message: string): void {
  if (!blockers.includes(message)) blockers.push(message);
}

function roundResource(
  token: LosslessJsonNumber,
): ResourceConversionReport {
  const converted = nonNegativeDecimalTokenToQ(token, COMBAT_Q_SCALE);
  return {
    rawDecimalToken: token.raw,
    balanceQ: converted.valueQ.toString(),
    residualNumerator: converted.residualNumerator.toString(),
    residualDenominator: converted.residualDenominator.toString(),
  };
}

function mapCombatTerrain(visualTerrainId: string): CombatTerrain | null {
  return TERRAIN_MAP[visualTerrainId] ?? null;
}

function validateInitialState(
  territoryId: string,
  ownerFactionId: string | null,
  position: { x: number; y: number },
  initial: TerritoryMigrationInitialState,
  factionIds: ReadonlySet<string>,
  legacyUnits: Record<string, Record<string, number>>,
  legacyBuildings: Record<string, Record<string, number>>,
  allocatedBuildings: Record<string, Record<string, number>>,
  allocatedWall: Record<string, number>,
  stackIds: Set<string>,
  elapsedGameSecondsQ: bigint,
  blockers: string[],
): TerritoryCombatState | null {
  const garrison = Array.isArray(initial.localGarrison) ? initial.localGarrison : [];
  const localBuildings = typeof initial.localBuildings === "object" && initial.localBuildings !== null
    && !Array.isArray(initial.localBuildings) ? initial.localBuildings : {};
  const wallLevel = Number.isSafeInteger(initial.wallLevel) && initial.wallLevel >= 0 ? initial.wallLevel : 0;
  const loyalty = Number.isSafeInteger(initial.loyalty) && initial.loyalty >= 0 && initial.loyalty <= 100
    ? initial.loyalty : 0;
  const loyaltyProgress = typeof initial.loyaltyRecoveryProgressSecondsQ === "bigint"
    && initial.loyaltyRecoveryProgressSecondsQ >= 0n ? initial.loyaltyRecoveryProgressSecondsQ : 0n;
  const captureProtectionValid = typeof initial.captureProtection === "object"
    && initial.captureProtection !== null && !Array.isArray(initial.captureProtection)
    && typeof initial.captureProtection.protected === "boolean"
    && (initial.captureProtection.reason === null || typeof initial.captureProtection.reason === "string")
    && (initial.captureProtection.source === null || typeof initial.captureProtection.source === "string");
  const captureProtection = captureProtectionValid
    ? initial.captureProtection : { protected: false, reason: null, source: null };
  const occupationValid = initial.occupation === null || (
    typeof initial.occupation === "object" && initial.occupation !== null
    && typeof initial.occupation.occupyingFactionId === "string"
    && typeof initial.occupation.sinceGameSecondQ === "bigint"
    && initial.occupation.sinceGameSecondQ >= 0n
    && initial.occupation.sinceGameSecondQ <= elapsedGameSecondsQ
    && factionIds.has(initial.occupation.occupyingFactionId)
  );
  const occupation = occupationValid ? initial.occupation : null;

  if (!Number.isSafeInteger(initial.loyalty) || initial.loyalty < 0 || initial.loyalty > 100) {
    addBlocker(blockers, `Territory ${territoryId}: loyalty must be an explicit integer from 0 to 100.`);
  }
  if (typeof initial.loyaltyRecoveryProgressSecondsQ !== "bigint" || initial.loyaltyRecoveryProgressSecondsQ < 0n) {
    addBlocker(blockers, `Territory ${territoryId}: loyalty recovery progress must be an explicit non-negative Q integer.`);
  }
  if (!Number.isSafeInteger(initial.wallLevel) || initial.wallLevel < 0
    || initial.wallLevel > Number(COMBAT_PARAMETER_MANIFEST.values.territoryBuildingLevelCap)) {
    addBlocker(blockers, `Territory ${territoryId}: wall level is outside the configured cap.`);
  }
  if (!captureProtectionValid) {
    addBlocker(blockers, `Territory ${territoryId}: capture protection must be explicitly configured.`);
  }
  if (!Array.isArray(initial.localGarrison)) {
    addBlocker(blockers, `Territory ${territoryId}: local garrison must be explicitly configured, including an empty array.`);
  }
  if (typeof initial.localBuildings !== "object" || initial.localBuildings === null || Array.isArray(initial.localBuildings)) {
    addBlocker(blockers, `Territory ${territoryId}: local buildings must be explicitly configured, including an empty object.`);
  }
  if (!occupationValid) addBlocker(blockers, `Territory ${territoryId}: occupation state is invalid.`);
  if (ownerFactionId === null && (garrison.length > 0 || wallLevel > 0
    || Object.values(localBuildings).some((level) => typeof level === "number" && level > 0))) {
    addBlocker(blockers, `Neutral territory ${territoryId} cannot receive faction-owned garrison/buildings in this migration preview.`);
  }
  if (ownerFactionId !== null && !factionIds.has(ownerFactionId)) {
    addBlocker(blockers, `Territory ${territoryId}: owner faction does not exist.`);
  }

  for (const candidate of garrison) {
    if (typeof candidate !== "object" || candidate === null) {
      addBlocker(blockers, `Territory ${territoryId}: garrison contains a non-object stack.`);
      continue;
    }
    const stack = candidate as UnitStack;
    if (typeof stack.stackId !== "string" || !stack.stackId.trim() || stackIds.has(stack.stackId)) {
      addBlocker(blockers, `Territory ${territoryId}: garrison stack IDs must be globally unique and non-empty.`);
      continue;
    }
    stackIds.add(stack.stackId);
    if (!LEGACY_DEPLOYABLE_UNITS.has(stack.unitId)) {
      addBlocker(blockers, `Territory ${territoryId}: ${String(stack.unitId)} cannot be sourced from v3 units without a separately approved conversion.`);
    }
    const locationValid = typeof stack.currentLocation === "object" && stack.currentLocation !== null
      && stack.currentLocation.x === position.x && stack.currentLocation.y === position.y;
    if (stack.ownerFactionId !== ownerFactionId || stack.sourceTerritoryId !== territoryId
      || !locationValid || stack.state !== "garrison"
      || !Number.isSafeInteger(stack.quantity) || stack.quantity <= 0
      || !factionIds.has(stack.ownerFactionId)) {
      addBlocker(blockers, `Territory ${territoryId}: garrison stack ${stack.stackId} has invalid ownership, location, state or quantity.`);
      continue;
    }
    const reserve = legacyUnits[stack.ownerFactionId]?.[stack.unitId] ?? 0;
    if (reserve < stack.quantity) {
      addBlocker(blockers, `Territory ${territoryId}: garrison ${stack.stackId} exceeds the faction legacy ${stack.unitId} reserve.`);
    } else {
      legacyUnits[stack.ownerFactionId][stack.unitId] = reserve - stack.quantity;
    }
  }

  const levelCap = Number(COMBAT_PARAMETER_MANIFEST.values.territoryBuildingLevelCap);
  for (const [buildingId, level] of Object.entries(localBuildings)) {
    if (!CANONICAL_BUILDINGS.has(buildingId as CanonicalBuildingId)
      || !Number.isSafeInteger(level) || (level as number) < 0 || (level as number) > levelCap) {
      addBlocker(blockers, `Territory ${territoryId}: invalid local building ${buildingId}.`);
      continue;
    }
    if (ownerFactionId === null) continue;
    const sourceLevel = legacyBuildings[ownerFactionId]?.[buildingId] ?? 0;
    const alreadyAllocated = allocatedBuildings[ownerFactionId]?.[buildingId] ?? 0;
    if (alreadyAllocated + (level as number) > sourceLevel) {
      addBlocker(blockers, `Territory ${territoryId}: local ${buildingId} exceeds the faction-level building pool.`);
    } else {
      allocatedBuildings[ownerFactionId] ??= {};
      allocatedBuildings[ownerFactionId][buildingId] = alreadyAllocated + (level as number);
    }
  }
  if (ownerFactionId !== null) {
    const wallAvailable = legacyBuildings[ownerFactionId]?.wall ?? 0;
    const wallAllocated = allocatedWall[ownerFactionId] ?? 0;
    if (wallAllocated + wallLevel > wallAvailable) {
      addBlocker(blockers, `Territory ${territoryId}: local wall level exceeds the faction-level wall pool.`);
    } else {
      allocatedWall[ownerFactionId] = wallAllocated + wallLevel;
    }
  }

  return {
    territoryId,
    ownerFactionId,
    loyalty,
    loyaltyRecoveryProgressSecondsQ: loyaltyProgress,
    localGarrison: [...garrison],
    localBuildings: { ...localBuildings },
    wallLevel,
    captureProtection,
    occupation,
    visualTerrainId: "",
    combatTerrainId: "plains",
  };
}

export function previewV3CombatMigration(
  rawSavePayload: string,
  config?: V3CombatMigrationConfig,
): V3CombatMigrationPreview {
  const parsed = parseLosslessJson(rawSavePayload);
  const envelope = asObject(parsed, "save envelope");
  if (envelope.format !== "eldoria-save") throw new Error("Unrecognized ELDORIA save format.");
  if (decimalTokenToSafeInteger(asNumberToken(envelope.version, "save version"), "save version") !== 3) {
    throw new Error("Only GameState v3 saves can be previewed by this migration.");
  }
  const state = asObject(envelope.state, "save state");
  if (decimalTokenToSafeInteger(asNumberToken(state.schemaVersion, "state schemaVersion"), "state schemaVersion") !== 3) {
    throw new Error("Save envelope and state schema versions do not match v3.");
  }

  const sourcePayloadHash = sha256Hex(rawSavePayload);
  const configHash = config ? sha256Hex(canonicalJson(config)) : sha256Hex("no-migration-config");
  const migrationId = sha256Hex(canonicalJson({
    sourcePayloadHash, targetSchemaVersion: 4, configHash,
  }));
  const blockers: string[] = [];
  const warnings: string[] = [
    "Preview only: no save, local storage, or GameState object is written or modified.",
    "Actual schema conversion requires explicit G3 approval after review of this dry-run report.",
    "G-01 through G-04 combat vectors remain unresolved; a ready migration preview does not authorize live combat activation.",
    "Existing in-flight v3 marches remain in the untouched legacy payload; no CombatMarchOrder is inferred from partial legacy state.",
  ];

  const worldSeed = asString(state.worldSeed, "state.worldSeed");
  if (!worldSeed.trim()) addBlocker(blockers, "World seed is empty.");
  const worldWidth = asSafeInteger(state.worldWidth, "state.worldWidth");
  const worldHeight = asSafeInteger(state.worldHeight, "state.worldHeight");
  if (worldWidth < 2 || worldHeight < 2) addBlocker(blockers, "World dimensions are invalid.");
  const elapsedToken = asNumberToken(state.elapsedSeconds, "state.elapsedSeconds");
  const elapsed = nonNegativeDecimalTokenToQ(elapsedToken, COMBAT_Q_SCALE);
  const elapsedGameSecondsQ = elapsed.valueQ;

  const factionValues = asArray(state.factions, "state.factions");
  const territoryValues = asArray(state.territories, "state.territories");
  const tileValues = asArray(state.worldTiles, "state.worldTiles");
  const marchValues = asArray(state.marches, "state.marches");
  if (factionValues.length === 0) addBlocker(blockers, "A v3 save must contain at least one faction.");
  if (territoryValues.length === 0) addBlocker(blockers, "A v3 save must contain at least one territory.");

  const factionIds = new Set<string>();
  const factionAccounts: Record<string, CombatFactionAccount> = {};
  const legacyUnits: Record<string, Record<string, number>> = {};
  const legacyBuildings: Record<string, Record<string, number>> = {};
  const resourceConversions: Record<string, Record<ResourceType, ResourceConversionReport>> = {};

  for (const [index, value] of factionValues.entries()) {
    const faction = asObject(value, `faction[${index}]`);
    const factionId = asString(faction.id, `faction[${index}].id`);
    if (!factionId.trim() || factionIds.has(factionId)) addBlocker(blockers, `Duplicate or empty faction ID: ${factionId}`);
    factionIds.add(factionId);
    const resources = asObject(faction.resources, `faction ${factionId} resources`);
    const resourcesQ = ZERO_RESOURCES();
    const conversions = {} as Record<ResourceType, ResourceConversionReport>;
    for (const resource of RESOURCE_TYPES) {
      const report = roundResource(asNumberToken(resources[resource], `faction ${factionId} resource ${resource}`));
      conversions[resource] = report;
      resourcesQ[resource] = BigInt(report.balanceQ);
    }
    resourceConversions[factionId] = conversions;

    const units = asObject(faction.units, `faction ${factionId} units`);
    legacyUnits[factionId] = {};
    for (const [unitId, count] of Object.entries(units)) {
      legacyUnits[factionId][unitId] = decimalTokenToSafeInteger(
        asNumberToken(count, `faction ${factionId} unit ${unitId}`),
        `faction ${factionId} unit ${unitId}`,
      );
    }
    const buildings = faction.buildings === undefined ? {} : asObject(faction.buildings, `faction ${factionId} buildings`);
    legacyBuildings[factionId] = {};
    for (const [buildingId, level] of Object.entries(buildings)) {
      legacyBuildings[factionId][buildingId] = decimalTokenToSafeInteger(
        asNumberToken(level, `faction ${factionId} building ${buildingId}`),
        `faction ${factionId} building ${buildingId}`,
      );
    }
    factionAccounts[factionId] = {
      factionId,
      resourcesQ,
      reservedResourcesQ: ZERO_RESOURCES(),
    };
  }

  let generatedTiles = new Map<string, { terrain: string; climateZone: string }>();
  if (Number.isSafeInteger(worldWidth * worldHeight) && worldWidth * worldHeight <= 100_000) {
    try {
      const generator = state.worldGenerationVersion === "continental-v2" ? generateContinentalWorld : generateWorld;
      const generated = generator(worldSeed, {
        width: worldWidth, height: worldHeight, villageCount: 0, ruinCount: 0, aiFactionCount: 0,
      });
      generatedTiles = new Map(generated.tiles.map((tile) => [
        `${tile.x},${tile.y}`, { terrain: tile.terrain, climateZone: tile.climateZone },
      ]));
    } catch {
      addBlocker(blockers, "Deterministic world regeneration failed for the saved world seed/dimensions.");
    }
  } else {
    addBlocker(blockers, "World dimensions exceed the migration preview safety limit.");
  }
  const savedTiles = new Map<string, { terrain: string; climateZone: string; ownerFactionId: string | null }>();
  for (const [index, value] of tileValues.entries()) {
    const tile = asObject(value, `worldTiles[${index}]`);
    const x = asSafeInteger(tile.x, `worldTiles[${index}].x`);
    const y = asSafeInteger(tile.y, `worldTiles[${index}].y`);
    const key = `${x},${y}`;
    if (savedTiles.has(key)) addBlocker(blockers, `Duplicate world tile coordinate: ${key}`);
    const terrain = asString(tile.terrain, `worldTiles[${index}].terrain`);
    const climateZone = asString(tile.climateZone, `worldTiles[${index}].climateZone`);
    const tileOwner = asNullableString(tile.ownerFactionId, `worldTiles[${index}].ownerFactionId`);
    if (tileOwner !== null && !factionIds.has(tileOwner)) addBlocker(blockers, `World tile ${key} references unknown faction ${tileOwner}.`);
    savedTiles.set(key, { terrain, climateZone, ownerFactionId: tileOwner });
    const generatedTile = generatedTiles.get(key);
    if (!generatedTile || generatedTile.terrain !== terrain || generatedTile.climateZone !== climateZone) {
      addBlocker(blockers, `Saved world tile ${key} does not match deterministic world generation.`);
    }
  }
  if (savedTiles.size !== worldWidth * worldHeight) addBlocker(blockers, "Saved world tile count does not match world dimensions.");

  const initialStates = config?.territoryInitialStates ?? {};
  const territoryTerrain: TerritoryTerrainPreview[] = [];
  const territoryRows: Array<{
    id: string; ownerFactionId: string | null; position: { x: number; y: number }; visualTerrainId: string; combatTerrainId: CombatTerrain | null;
  }> = [];
  const territoryIds = new Set<string>();
  const territoryCoordinates = new Set<string>();
  for (const [index, value] of territoryValues.entries()) {
    const territory = asObject(value, `territories[${index}]`);
    const territoryId = asString(territory.id, `territories[${index}].id`);
    const ownerFactionId = asNullableString(territory.ownerFactionId, `territories[${index}].ownerFactionId`);
    const position = asObject(territory.position, `territory ${territoryId} position`);
    const x = asSafeInteger(position.x, `territory ${territoryId} x`);
    const y = asSafeInteger(position.y, `territory ${territoryId} y`);
    if (territoryIds.has(territoryId)) addBlocker(blockers, `Duplicate territory ID: ${territoryId}`);
    territoryIds.add(territoryId);
    const coordinateKey = `${x},${y}`;
    if (territoryCoordinates.has(coordinateKey)) addBlocker(blockers, `Multiple territories occupy coordinate ${coordinateKey}.`);
    territoryCoordinates.add(coordinateKey);
    if (ownerFactionId !== null && !factionIds.has(ownerFactionId)) addBlocker(blockers, `Territory ${territoryId} references unknown owner ${ownerFactionId}.`);
    const savedTile = savedTiles.get(`${x},${y}`);
    const visualTerrainId = savedTile?.terrain ?? "";
    if (!visualTerrainId) addBlocker(blockers, `Territory ${territoryId} has no matching world tile.`);
    if (savedTile && savedTile.ownerFactionId !== ownerFactionId) {
      addBlocker(blockers, `Territory ${territoryId} owner does not match its world tile control.`);
    }
    const combatTerrainId = mapCombatTerrain(visualTerrainId);
    if (!combatTerrainId) addBlocker(blockers, `Territory ${territoryId} has unmapped visual terrain ${visualTerrainId}.`);
    if (visualTerrainId === "volcanic") warnings.push("Volcanic terrain maps provisionally to highland combat terrain.");
    territoryRows.push({ id: territoryId, ownerFactionId, position: { x, y }, visualTerrainId, combatTerrainId });
    territoryTerrain.push({
      territoryId, ownerFactionId, visualTerrainId, combatTerrainId,
      hasExplicitInitialState: initialStates[territoryId] !== undefined,
    });
  }

  if (!config || typeof config.worldGenerationVersion !== "string" || !config.worldGenerationVersion.trim()) {
    addBlocker(blockers, "An explicit WorldGenerationVersion is required; v3 saves did not persist it.");
  }
  if (!config) addBlocker(blockers, "An explicit per-territory initial-state table is required.");
  for (const territoryId of territoryIds) {
    if (!initialStates[territoryId]) addBlocker(blockers, `Territory ${territoryId} is missing explicit loyalty/garrison/building/capture-protection state.`);
  }
  for (const territoryId of Object.keys(initialStates)) {
    if (!territoryIds.has(territoryId)) addBlocker(blockers, `Migration config contains unknown territory ${territoryId}.`);
  }

  const stackIds = new Set<string>();
  const allocatedBuildings: Record<string, Record<string, number>> = {};
  const allocatedWall: Record<string, number> = {};
  const combatTerritories: Record<string, TerritoryCombatState> = {};
  const combatStacks: Record<string, UnitStack> = {};
  for (const row of territoryRows) {
    const initial = initialStates[row.id];
    if (!initial || typeof initial !== "object" || !row.combatTerrainId) continue;
    const territoryState = validateInitialState(
      row.id, row.ownerFactionId, row.position, initial, factionIds,
      legacyUnits, legacyBuildings, allocatedBuildings, allocatedWall, stackIds, elapsedGameSecondsQ, blockers,
    );
    if (!territoryState) continue;
    const completed: TerritoryCombatState = {
      ...territoryState,
      visualTerrainId: row.visualTerrainId,
      combatTerrainId: row.combatTerrainId,
    };
    combatTerritories[row.id] = completed;
    for (const stack of completed.localGarrison) combatStacks[stack.stackId] = stack;
  }

  for (const factionId of factionIds) {
    for (const [buildingId, allocated] of Object.entries(allocatedBuildings[factionId] ?? {})) {
      legacyBuildings[factionId][buildingId] = (legacyBuildings[factionId][buildingId] ?? 0) - allocated;
    }
    const wallAllocated = allocatedWall[factionId] ?? 0;
    legacyBuildings[factionId].wall = (legacyBuildings[factionId].wall ?? 0) - wallAllocated;
    if (Object.values(legacyBuildings[factionId]).some((level) => level < 0)) {
      addBlocker(blockers, `Faction ${factionId} local building allocation exceeds its legacy building pool.`);
    }
  }

  const legacyMarchIds: string[] = [];
  for (const [index, value] of marchValues.entries()) {
    const march = asObject(value, `marches[${index}]`);
    const id = asString(march.id, `marches[${index}].id`);
    if (legacyMarchIds.includes(id)) addBlocker(blockers, `Duplicate legacy march ID: ${id}`);
    legacyMarchIds.push(id);
  }

  if (blockers.length > 0) {
    return {
      status: "blocked",
      readyForApproval: false,
      actualMigrationApplied: false,
      requiresExplicitG3Approval: true,
      originalPayloadUnchanged: true,
      sourcePayloadHash,
      migrationId,
      sourceSchemaVersion: 3,
      targetSchemaVersion: 4,
      resourceConversions,
      territoryTerrain,
      legacyMarchCount: legacyMarchIds.length,
      blockers,
      warnings: [...new Set(warnings)],
    };
  }

  const projection: CombatMigrationProjection = {
    sourceSchemaVersion: 3,
    targetSchemaVersion: 4,
    sourcePayloadHash,
    migrationId,
    worldSeed,
    worldWidth,
    worldHeight,
    worldGenerationVersion: config!.worldGenerationVersion,
    combatRulesetVersion: COMBAT_RULESET_VERSION,
    balanceParameterVersion: BALANCE_PARAMETER_VERSION,
    elapsedGameSecondsQ,
    combatWorld: {
      revision: 0,
      factions: factionAccounts,
      territories: combatTerritories,
      unitStacks: combatStacks,
      reservations: {},
      territoryLocks: {},
      appliedBattles: {},
      chronicle: [],
    },
    legacyUnitReserveByFaction: legacyUnits,
    legacyFactionBuildingsByFaction: legacyBuildings,
    legacyMarchIds,
  };
  return {
    status: "ready_for_approval",
    readyForApproval: true,
    actualMigrationApplied: false,
    requiresExplicitG3Approval: true,
    originalPayloadUnchanged: true,
    sourcePayloadHash,
    migrationId,
    sourceSchemaVersion: 3,
    targetSchemaVersion: 4,
    resourceConversions,
    territoryTerrain,
    legacyMarchCount: legacyMarchIds.length,
    blockers: [],
    warnings: [...new Set(warnings)],
    projection,
  };
}
