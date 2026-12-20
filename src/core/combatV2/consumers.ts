import { RESOURCE_TYPES, type ResourceType } from "../types";
import { canonicalJson, sha256Hex } from "./canonical";
import { qToDecimal } from "./fixedPoint";
import { resolveCombat } from "./resolver";
import { COMBAT_PARAMETER_MANIFEST } from "./parameters";
import type { CombatInputSnapshot, CombatParameterManifest, CombatResult } from "./types";
import type { CombatChronicleEvent } from "./settlementTypes";
import { createCombatChronicleEvent } from "./events";

export const COMBAT_REPLAY_FORMAT = "eldoria-combat-replay" as const;
export const COMBAT_REPLAY_VERSION = 1 as const;

function compareUtf8(a: string, b: string): number {
  const encoder = new TextEncoder();
  const left = encoder.encode(a), right = encoder.encode(b);
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

export interface CombatCasualtyView {
  readonly stackId: string;
  readonly factionId: string;
  readonly unitId: string;
  readonly initial: number;
  readonly losses: number;
  readonly survivors: number;
}

export interface CombatReportViewModel {
  readonly battleId: string;
  readonly commandType: CombatInputSnapshot["command"]["commandType"];
  readonly resultCode: CombatResult["resultCode"];
  readonly winnerFactionId: string | null;
  readonly attackPower: string;
  readonly defensePower: string;
  readonly powerRatio: string | null;
  readonly casualties: readonly CombatCasualtyView[];
  readonly wallDamage: number;
  readonly selectedBuildingId: string | null;
  readonly buildingDamage: number;
  readonly loyaltyBefore: number;
  readonly loyaltyDamage: number;
  readonly loyaltyAfter: number;
  readonly captureEligible: boolean;
  readonly captureApplied: boolean;
  readonly loot: Readonly<Record<ResourceType, string>>;
  readonly rulesetVersion: string;
  readonly balanceParameterVersion: string;
  readonly worldGenerationVersion: string;
  readonly snapshotHash: string;
  readonly canonicalOutputHash: string;
}

export interface CombatAIOutcome {
  readonly battleId: string;
  readonly factionId: string;
  readonly won: boolean;
  readonly resultCode: CombatResult["resultCode"];
  readonly ownLosses: number;
  readonly friendlyLosses: number;
  readonly opposingLosses: number;
  readonly ownLossesByUnit: Readonly<Record<string, number>>;
  readonly captureEligible: boolean;
  readonly isAttackerSide: boolean;
  readonly rulesetVersion: string;
  readonly balanceParameterVersion: string;
  readonly worldGenerationVersion: string;
  readonly snapshotHash: string;
  readonly lootQ: Readonly<Record<ResourceType, bigint>>;
  readonly canonicalOutputHash: string;
}

export interface CombatReplayRecord {
  readonly format: typeof COMBAT_REPLAY_FORMAT;
  readonly version: typeof COMBAT_REPLAY_VERSION;
  readonly battleId: string;
  readonly rulesetVersion: string;
  readonly balanceParameterVersion: string;
  readonly saveSchemaVersion: number;
  readonly worldGenerationVersion: string;
  readonly snapshotHash: string;
  readonly canonicalOutputHash: string;
  readonly input: CombatInputSnapshot;
  readonly result: CombatResult;
}

export interface CombatConsumerBundle {
  readonly report: CombatReportViewModel;
  readonly chronicle: CombatChronicleEvent;
  readonly replay: CombatReplayRecord;
  readonly aiOutcomes: readonly CombatAIOutcome[];
}

export function toCombatReportViewModel(
  input: CombatInputSnapshot,
  result: CombatResult,
  settlementStatus: "pending" | "applied" = "pending",
): CombatReportViewModel {
  if (input.battleId !== result.battleId || input.snapshotHash !== result.snapshotHash) {
    throw new Error("Cannot project a report from mismatched combat input/result.");
  }
  return {
    battleId: result.battleId,
    commandType: input.command.commandType,
    resultCode: result.resultCode,
    winnerFactionId: result.winnerFactionId,
    attackPower: qToDecimal(result.attackPowerQ),
    defensePower: qToDecimal(result.defensePowerQ),
    powerRatio: result.powerRatioQ === null ? null : qToDecimal(result.powerRatioQ),
    casualties: result.casualties.map((casualty) => ({
      stackId: casualty.stackId,
      factionId: casualty.ownerFactionId,
      unitId: casualty.unitId,
      initial: casualty.initial,
      losses: casualty.losses,
      survivors: casualty.survivors,
    })),
    wallDamage: result.wallDamage,
    selectedBuildingId: result.selectedBuildingId,
    buildingDamage: result.buildingDamage,
    loyaltyBefore: result.loyaltyBefore,
    loyaltyDamage: result.loyaltyDamage,
    loyaltyAfter: result.loyaltyAfter,
    captureEligible: result.captureEligible,
    captureApplied: settlementStatus === "applied" && result.captureEligible,
    loot: Object.fromEntries(RESOURCE_TYPES.map((resource) =>
      [resource, qToDecimal(result.lootQ[resource])])) as Record<ResourceType, string>,
    rulesetVersion: result.rulesetVersion,
    balanceParameterVersion: result.balanceParameterVersion,
    worldGenerationVersion: input.worldGenerationVersion,
    snapshotHash: result.snapshotHash,
    canonicalOutputHash: result.canonicalOutputHash,
  };
}

/** AI consumes the same resolved result; this adapter never recalculates battle power or losses. */
export function toCombatAIOutcome(input: CombatInputSnapshot, result: CombatResult, factionId: string): CombatAIOutcome {
  if (input.battleId !== result.battleId || input.snapshotHash !== result.snapshotHash) {
    throw new Error("Cannot project AI outcome from mismatched combat input/result.");
  }
  if (!factionId.trim()) throw new Error("AI outcome requires a faction ID.");
  const attackerSide = new Set([input.command.ownerFactionId, ...input.attackerStacks.map((stack) => stack.ownerFactionId)]);
  const defenderSide = new Set([
    ...(input.territory.ownerFactionId === null ? [] : [input.territory.ownerFactionId]),
    ...input.territory.localGarrison.map((stack) => stack.ownerFactionId),
    ...input.fieldSupportStacks.map((stack) => stack.ownerFactionId),
  ]);
  const isAttackerSide = attackerSide.has(factionId);
  const isDefenderSide = defenderSide.has(factionId);
  if (!isAttackerSide && !isDefenderSide) throw new Error("AI faction is not a participant or command owner.");
  const ownLossesByUnit: Record<string, number> = {};
  let ownLosses = 0, friendlyLosses = 0, opposingLosses = 0;
  for (const casualty of result.casualties) {
    if (casualty.ownerFactionId === factionId) {
      ownLosses += casualty.losses;
      ownLossesByUnit[casualty.unitId] = (ownLossesByUnit[casualty.unitId] ?? 0) + casualty.losses;
    } else if ((isAttackerSide && attackerSide.has(casualty.ownerFactionId))
      || (isDefenderSide && defenderSide.has(casualty.ownerFactionId))) {
      friendlyLosses += casualty.losses;
    } else {
      opposingLosses += casualty.losses;
    }
  }
  const noLoot: Record<ResourceType, bigint> = { wood: 0n, stone: 0n, iron: 0n, food: 0n, gold: 0n };
  return {
    battleId: result.battleId,
    factionId,
    won: result.winnerFactionId !== null
      && (isAttackerSide ? attackerSide.has(result.winnerFactionId) : defenderSide.has(result.winnerFactionId)),
    resultCode: result.resultCode, ownLosses, friendlyLosses, opposingLosses, ownLossesByUnit,
    captureEligible: result.captureEligible && factionId === input.command.ownerFactionId,
    isAttackerSide,
    rulesetVersion: result.rulesetVersion,
    balanceParameterVersion: result.balanceParameterVersion,
    worldGenerationVersion: input.worldGenerationVersion,
    snapshotHash: result.snapshotHash,
    lootQ: factionId === input.command.ownerFactionId ? result.lootQ : noLoot,
    canonicalOutputHash: result.canonicalOutputHash,
  };
}

export const toCombatChronicleEvent = createCombatChronicleEvent;

/** AI planning uses the same pure resolver and then projects the result for the requesting faction. */
export function evaluateCombatForAI(
  input: CombatInputSnapshot,
  factionId: string,
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): { readonly result: CombatResult; readonly outcome: CombatAIOutcome } {
  const result = resolveCombat(input, manifest);
  return { result, outcome: toCombatAIOutcome(input, result, factionId) };
}

export function createCombatReplayRecord(
  input: CombatInputSnapshot,
  result: CombatResult,
  metadata: { readonly saveSchemaVersion: number },
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): CombatReplayRecord {
  if (input.battleId !== result.battleId || input.snapshotHash !== result.snapshotHash) {
    throw new Error("Cannot create replay record from mismatched combat input/result.");
  }
  const canonical = resolveCombat(input, manifest);
  if (canonical.canonicalOutputHash !== result.canonicalOutputHash) {
    throw new Error("Replay record result does not match the canonical resolver.");
  }
  if (!Number.isSafeInteger(metadata.saveSchemaVersion) || metadata.saveSchemaVersion < 1) {
    throw new RangeError("Replay save schema version must be a positive safe integer.");
  }
  return {
    format: COMBAT_REPLAY_FORMAT,
    version: COMBAT_REPLAY_VERSION,
    battleId: result.battleId,
    rulesetVersion: result.rulesetVersion,
    balanceParameterVersion: result.balanceParameterVersion,
    saveSchemaVersion: metadata.saveSchemaVersion,
    worldGenerationVersion: input.worldGenerationVersion,
    snapshotHash: result.snapshotHash,
    canonicalOutputHash: result.canonicalOutputHash,
    input,
    result,
  };
}

export function verifyCombatReplayRecord(
  record: CombatReplayRecord,
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): CombatResult {
  if (record.format !== COMBAT_REPLAY_FORMAT || record.version !== COMBAT_REPLAY_VERSION) {
    throw new Error("Unsupported combat replay record format/version.");
  }
  if (record.battleId !== record.input.battleId || record.battleId !== record.result.battleId
    || record.snapshotHash !== record.input.snapshotHash || record.snapshotHash !== record.result.snapshotHash
    || record.rulesetVersion !== record.result.rulesetVersion
    || record.balanceParameterVersion !== record.result.balanceParameterVersion
    || !Number.isSafeInteger(record.saveSchemaVersion) || record.saveSchemaVersion < 1
    || record.worldGenerationVersion !== record.input.worldGenerationVersion
    || record.canonicalOutputHash !== record.result.canonicalOutputHash) {
    throw new Error("Combat replay record metadata is inconsistent.");
  }
  const replayed = resolveCombat(record.input, manifest);
  if (replayed.canonicalOutputHash !== record.canonicalOutputHash) {
    throw new Error("Combat replay diverged from its canonical result hash.");
  }
  return replayed;
}

export function serializeCombatReplayRecord(
  record: CombatReplayRecord,
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): string {
  verifyCombatReplayRecord(record, manifest);
  return canonicalJson(record);
}

function reviveCombatQValues(value: unknown, key = "", qContainer = false): unknown {
  if (typeof value === "string" && (qContainer || key.endsWith("Q"))) return BigInt(value);
  if (Array.isArray(value)) return value.map((item) => reviveCombatQValues(item));
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const revived: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(record)) {
      revived[childKey] = reviveCombatQValues(child, childKey, qContainer || childKey.endsWith("Q"));
    }
    return revived;
  }
  return value;
}

export function deserializeCombatReplayRecord(
  serialized: string,
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): CombatReplayRecord {
  let parsed: unknown;
  try {
    parsed = reviveCombatQValues(JSON.parse(serialized) as unknown);
  } catch (error) {
    throw new Error(`Invalid combat replay serialization: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof parsed !== "object" || parsed === null) throw new Error("Combat replay must be an object.");
  const record = parsed as CombatReplayRecord;
  verifyCombatReplayRecord(record, manifest);
  return record;
}

export function buildCombatConsumerBundle(
  input: CombatInputSnapshot,
  result: CombatResult,
  factionIds: readonly string[],
  metadata: { readonly saveSchemaVersion: number },
  settlementStatus: "pending" | "applied" = "pending",
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): CombatConsumerBundle {
  const replay = createCombatReplayRecord(input, result, metadata, manifest);
  return {
    report: toCombatReportViewModel(input, result, settlementStatus),
    chronicle: toCombatChronicleEvent(input, result),
    replay,
    aiOutcomes: [...new Set(factionIds)].sort(compareUtf8).map((factionId) => toCombatAIOutcome(input, result, factionId)),
  };
}

/** Stable fingerprint for the complete consumer bundle, useful for cross-consumer regression tests. */
export function combatConsumerBundleHash(bundle: CombatConsumerBundle): string {
  return sha256Hex(canonicalJson(bundle));
}
