import type { ResourceType } from "../types";
import type { COMBAT_RULESET_VERSION, BALANCE_PARAMETER_VERSION } from "./versions";

export type CombatUnitId = "spearman" | "archer" | "cavalry" | "ram" | "catapult" | "imperial_guard";
export type CombatCommandType = "raid" | "skirmish" | "assault" | "reinforce" | "vassal_strike";
export type CombatTerrain = "plains" | "highland" | "forest" | "snow";
export type UnitStackState = "garrison" | "marching" | "reserved" | "returning" | "occupying" | "stationed" | "disbanded";
export type MarchLifecycleState = "outbound" | "awaiting_supply" | "returning" | "occupying" | "stationed";
export type CombatResultCode =
  | "attacker_win" | "defender_win" | "equal_exchange" | "even_skirmish"
  | "draw" | "unopposed" | "no_engagement" | "rejected";
export type CanonicalBuildingId =
  | "barracks" | "farm" | "iron_mine" | "legacy_hall" | "lumber_mill"
  | "quarry" | "siege_workshop" | "stable" | "trading_post";

export interface UnitCombatStatOverrides {\n  readonly atk: string; readonly defInf: string; readonly defCav: string;\n  readonly spd: string; readonly carry: string; readonly food: string;\n}\n\nexport interface UnitStack {
  readonly stackId: string;
  readonly ownerFactionId: string;
  readonly unitId: CombatUnitId;
  /** Original persisted unit key when a legacy special unit uses a shared V2 profile. */
  readonly sourceUnitId?: string;\n  /** Per-house numerical overrides; tactical class remains unitId for shared counters/terrain. */\n  readonly combatStats?: UnitCombatStatOverrides;
  readonly quantity: number;
  readonly sourceTerritoryId: string;
  readonly currentLocation: { readonly x: number; readonly y: number };
  readonly state: UnitStackState;
  readonly commandId?: string;
}

export interface CaptureProtection {
  readonly protected: boolean;
  readonly reason: string | null;
  readonly source: string | null;
}

export interface TerritoryCombatState {
  readonly territoryId: string;
  readonly ownerFactionId: string | null;
  readonly loyalty: number;
  readonly loyaltyRecoveryProgressSecondsQ: bigint;
  readonly localGarrison: readonly UnitStack[];
  readonly localBuildings: Readonly<Partial<Record<CanonicalBuildingId, number>>>;
  readonly wallLevel: number;
  readonly captureProtection: CaptureProtection;
  readonly occupation: { readonly occupyingFactionId: string; readonly sinceGameSecondQ: bigint } | null;
  readonly visualTerrainId: string;
  readonly combatTerrainId: CombatTerrain;
}

export interface CombatCommand {
  readonly commandId: string;
  readonly ownerFactionId: string;
  readonly commandType: CombatCommandType;
  readonly targetTerritoryId: string;
  readonly originTerritoryId: string;
  readonly arrivalGameSecondQ: bigint;
  readonly participantCommandIds: readonly string[];
  readonly targetBuildingId?: CanonicalBuildingId;
  readonly options?: Readonly<Record<string, boolean | string | number>>;
}

export interface CombatInputSnapshot {
  readonly battleId: string;
  readonly worldGenerationVersion: string;
  readonly command: CombatCommand;
  readonly attackerStacks: readonly UnitStack[];
  readonly territory: TerritoryCombatState;
  /** Field support is separate from the territory's local garrison to prevent wall bonus duplication. */
  readonly fieldSupportStacks: readonly UnitStack[];
  readonly lootableResourcesQ: Readonly<Record<ResourceType, bigint>>;
  readonly rulesetVersion: typeof COMBAT_RULESET_VERSION;
  readonly balanceParameterVersion: typeof BALANCE_PARAMETER_VERSION;
  readonly snapshotHash: string;
}

export interface StackCasualty {
  readonly stackId: string;
  readonly ownerFactionId: string;
  readonly unitId: CombatUnitId;
  readonly initial: number;
  readonly losses: number;
  readonly survivors: number;
}

export interface CombatResult {
  readonly battleId: string;
  readonly initiatingCommandId: string;
  readonly participantCommandIds: readonly string[];
  readonly rulesetVersion: typeof COMBAT_RULESET_VERSION;
  readonly balanceParameterVersion: typeof BALANCE_PARAMETER_VERSION;
  readonly resultCode: CombatResultCode;
  readonly winnerFactionId: string | null;
  readonly attackPowerQ: bigint;
  readonly defensePowerQ: bigint;
  readonly powerRatioQ: bigint | null;
  readonly casualties: readonly StackCasualty[];
  readonly wallDamage: number;
  readonly selectedBuildingId: CanonicalBuildingId | null;
  readonly buildingDamage: number;
  readonly loyaltyBefore: number;
  readonly loyaltyDamage: number;
  readonly loyaltyAfter: number;
  readonly captureEligible: boolean;
  readonly captureApplied: false;
  readonly lootQ: Readonly<Record<ResourceType, bigint>>;
  /** SHA-256 of the canonical immutable input snapshot. */
  readonly snapshotHash: string;
  /** SHA-256 of the canonical result DTO, excluding this field. */
  readonly canonicalOutputHash: string;
  readonly calculationTraceVersion: string;
}

export interface CombatParameterManifest {
  readonly version: typeof BALANCE_PARAMETER_VERSION;
  readonly qScale: 1_000_000;
  readonly units: Readonly<Record<CombatUnitId, {
    readonly atk: string; readonly defInf: string; readonly defCav: string;
    readonly spd: string; readonly carry: string; readonly food: string;
  }>>;
  readonly counters: Readonly<Record<CombatUnitId, Readonly<Record<CombatUnitId, string>>>>;
  readonly values: Readonly<Record<string, string>>;
  readonly terrain: Readonly<Record<CombatTerrain, Readonly<Record<string, string>>>>;
}
