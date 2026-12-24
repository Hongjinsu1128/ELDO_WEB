import { RESOURCE_TYPES, type ResourceAmounts, type ResourceType, type UnitType } from "../types";
import type { GameState, MarchState, TerritoryState } from "../storage";
import { getReservedTransportStorage } from "../resourceTransport";
import { setTerritoryOwner } from "../tileTerritory";
import { COMBAT_UNIT_IDS } from "./parameters";
import { getSpecialUnitCombatProfile, getSpecialUnitCombatStats } from "../specialUnits";
import { COMBAT_RULESET_VERSION, BALANCE_PARAMETER_VERSION } from "./versions";
import { decimalToQ, qToDecimal } from "./fixedPoint";
import { hashCombatInputSnapshot } from "./canonical";
import { resolveCombat } from "./resolver";
import { serializeCombatReplayRecord, createCombatReplayRecord, toCombatAIOutcome } from "./consumers";
import { GAME_STATE_SCHEMA_VERSION } from "../storage";
import { applyCombatResult, lockCombatTerritory, reserveCombatStacks } from "./settlement";
import { createCombatWorldFromGameState } from "./worldAdapter";
import type { CombatCommandType, CombatInputSnapshot, UnitStack } from "./types";

const RESOURCES: readonly ResourceType[] = RESOURCE_TYPES;

export interface RuntimeCombatOutcome {
  readonly state: GameState;
  readonly winner: "attacker" | "defender";
  readonly captured: boolean;
  readonly attackerLosses: number;
  readonly defenderLosses: number;
  readonly attackerFactionId: string;
  readonly defenderFactionId: string | null;
  readonly input: CombatInputSnapshot;
  readonly result: ReturnType<typeof resolveCombat>;
}

function originTerritoryFor(state: GameState, march: MarchState): TerritoryState {
  // Ownership can change while a march is travelling. Its departure point is
  // immutable historical context for combat/replay and must not invalidate an
  // already-dispatched order.
  const origin = state.territories.find((territory) =>
    territory.position.x === march.origin.x && territory.position.y === march.origin.y);
  if (!origin) throw new Error(`March ${march.id} references a missing origin settlement.`);
  return origin;
}

function lootReturnSettlementFor(
  state: GameState,
  march: MarchState,
  origin: TerritoryState,
): TerritoryState | null {
  if (origin.ownerFactionId === march.factionId) return origin;
  // If the departure settlement changed hands in transit, raid loot must not
  // be deposited into the new owner's stockpile. Use the attacker's capital,
  // then its first owned settlement, as a deterministic fallback.
  return state.territories.find((territory) =>
    territory.ownerFactionId === march.factionId && territory.kind === "capital")
    ?? state.territories.filter((territory) => territory.ownerFactionId === march.factionId)
      .sort((a, b) => a.id.localeCompare(b.id))[0]
    ?? null;
}

function stackLosses(result: ReturnType<typeof resolveCombat>, ownerFactionId: string): number {
  return result.casualties.filter((casualty) => casualty.ownerFactionId === ownerFactionId)
    .reduce((total, casualty) => total + casualty.losses, 0);
}

function quantityByUnit(stacks: readonly UnitStack[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const stack of stacks) { const sourceUnitId = stack.sourceUnitId ?? stack.unitId; totals[sourceUnitId] = (totals[sourceUnitId] ?? 0) + stack.quantity; }
  return totals;
}

/**
 * Executes one arriving march through the canonical Combat V2 resolver and
 * transactional settlement. The legacy march record remains the travel shell;
 * casualties, loot, loyalty, walls, buildings and ownership are projected back
 * into the serializable GameState in one pure transition.
 */
export function resolveMarchCombatV2(
  state: GameState,
  marchId: string,
  targetTerritoryId: string,
  neutralGuardian?: { readonly quantity: number },
): RuntimeCombatOutcome {
  const march = state.marches.find((item) => item.id === marchId);
  if (!march) throw new Error(`Unknown arriving march: ${marchId}`);
  const target = state.territories.find((item) => item.id === targetTerritoryId);
  if (!target) throw new Error(`Unknown combat target: ${targetTerritoryId}`);
  if (target.kind === "ruin" && target.ownerFactionId === null && !neutralGuardian) {
    throw new Error("An unclaimed ancient ruin requires its canonical guardian profile.");
  }

  if (target.ownerFactionId === march.factionId) throw new Error("A march cannot attack its own settlement.");
  const attackerFaction = state.factions.find((item) => item.id === march.factionId);
  if (!attackerFaction) throw new Error(`Unknown attacking faction: ${march.factionId}`);
  const origin = originTerritoryFor(state, march);
  const lootReturnSettlement = lootReturnSettlementFor(state, march, origin);
  const commandType: CombatCommandType = march.combatOrder ?? "assault";

  let world = createCombatWorldFromGameState(state);
  const canonicalUnitFor = (sourceUnitId: string) => {
    if (COMBAT_UNIT_IDS.includes(sourceUnitId as typeof COMBAT_UNIT_IDS[number]) && sourceUnitId !== "imperial_guard") {
      return sourceUnitId as typeof COMBAT_UNIT_IDS[number];
    }
    return getSpecialUnitCombatProfile(sourceUnitId);
  };
  const unsupportedUnits = Object.entries(march.units).filter(([unitId, quantity]) =>
    (quantity ?? 0) > 0 && canonicalUnitFor(unitId) === null);
  if (unsupportedUnits.length > 0) {
    throw new Error(`March contains units not supported by Combat V2: ${unsupportedUnits.map(([unit]) => unit).sort().join(", ")}.`);
  }
  const unitStacks = { ...world.unitStacks };
  const attackerStackIds: string[] = [];
  for (const [sourceUnitId, quantity] of Object.entries(march.units)) {
    if (!Number.isSafeInteger(quantity) || (quantity ?? 0) < 0) {
      throw new RangeError(`Invalid arriving ${sourceUnitId} quantity.`);
    }
    if ((quantity ?? 0) === 0) continue;
    const unitId = canonicalUnitFor(sourceUnitId);
    if (!unitId) throw new Error(`Unsupported arriving unit: ${sourceUnitId}.`);
    const stackId = `march:${march.id}:${sourceUnitId}`;
    if (unitStacks[stackId]) throw new Error(`Combat stack already exists: ${stackId}`);
    const stack: UnitStack = {
      stackId,
      ownerFactionId: march.factionId,
      unitId,
      sourceUnitId,
      ...(getSpecialUnitCombatStats(sourceUnitId) ? { combatStats: getSpecialUnitCombatStats(sourceUnitId)! } : {}),
      quantity: quantity ?? 0,
      sourceTerritoryId: origin.id,
      currentLocation: { ...target.position },
      state: "marching",
    };
    unitStacks[stackId] = stack;
    attackerStackIds.push(stackId);
  }
  if (attackerStackIds.length === 0) throw new Error("Arriving march contains no canonical combat units.");
  const defenderFactionId = target.ownerFactionId;
  if (neutralGuardian) {
    if (target.kind !== "ruin" || defenderFactionId !== null) throw new Error("Guardian defenders may only be injected into an unclaimed ancient ruin.");
    if (!Number.isSafeInteger(neutralGuardian.quantity) || neutralGuardian.quantity <= 0) throw new RangeError("Ancient guardian quantity must be a positive integer.");
    const guardianUnitId = "imperial_guard" as const;
    const neutralId = `neutral:${target.id}`;
    const guardianStackId = `garrison:${target.id}:${guardianUnitId}`;
    const local = world.territories[target.id];
    // A failed previous assault leaves surviving guardians in the ruin. Reuse
    // that canonical stack instead of injecting a duplicate on every arrival.
    if (!unitStacks[guardianStackId]) {
      unitStacks[guardianStackId] = {
        stackId: guardianStackId, ownerFactionId: neutralId, unitId: guardianUnitId,
        quantity: neutralGuardian.quantity, sourceTerritoryId: target.id,
        currentLocation: { ...target.position }, state: "garrison",
      };
    }
    world = {
      ...world,
      factions: { ...world.factions, [neutralId]: {
        factionId: neutralId,
        resourcesQ: Object.fromEntries(RESOURCES.map((resource) => [resource, 0n])) as Record<ResourceType, bigint>,
        reservedResourcesQ: Object.fromEntries(RESOURCES.map((resource) => [resource, 0n])) as Record<ResourceType, bigint>,
      } },
      territories: { ...world.territories, [target.id]: {
        ...local,
        localGarrison: local.localGarrison.some((stack) => stack.stackId === guardianStackId)
          ? local.localGarrison
          : [...local.localGarrison, unitStacks[guardianStackId]],
      } },
      unitStacks,
    };
  } else {
    world = { ...world, unitStacks };
  }

  world = lockCombatTerritory(world, target.id, march.id).state;
  world = reserveCombatStacks(world, march.id, attackerStackIds);
  const defendingAccount = defenderFactionId === null ? undefined : world.factions[defenderFactionId];
  const lootableResourcesQ = Object.fromEntries(RESOURCES.map((resource) => {
    if (!defendingAccount || commandType !== "raid") return [resource, 0n];
    const factionAvailable = defendingAccount.resourcesQ[resource] - defendingAccount.reservedResourcesQ[resource];
    const targetAvailable = target.economyState
      ? decimalToQ(String(target.economyState.resources[resource]))
      : factionAvailable;
    const originCapacity = lootReturnSettlement?.economyState
      ? decimalToQ(String(Math.max(0, lootReturnSettlement.economyState.storageCapacity[resource]
        - lootReturnSettlement.economyState.resources[resource]
        - getReservedTransportStorage(state, lootReturnSettlement.id, resource))))
      : 0n;
    return [resource, [factionAvailable, targetAvailable, originCapacity].reduce((minimum, amount) =>
      amount < minimum ? amount : minimum, factionAvailable)];
  })) as Record<ResourceType, bigint>;
  const snapshotBody: Omit<CombatInputSnapshot, "snapshotHash"> = {
    battleId: march.id,
    worldGenerationVersion: state.worldGenerationVersion ?? "legacy-v1",
    command: {
      commandId: march.id,
      ownerFactionId: march.factionId,
      commandType,
      targetTerritoryId: target.id,
      originTerritoryId: origin.id,
      arrivalGameSecondQ: decimalToQ(String(state.elapsedSeconds)),
      participantCommandIds: [],
    },
    attackerStacks: attackerStackIds.map((id) => world.unitStacks[id]),
    territory: world.territories[target.id],
    fieldSupportStacks: [],
    lootableResourcesQ,
    rulesetVersion: COMBAT_RULESET_VERSION,
    balanceParameterVersion: BALANCE_PARAMETER_VERSION,
  };
  const input: CombatInputSnapshot = {
    ...snapshotBody,
    snapshotHash: hashCombatInputSnapshot(snapshotBody),
  };
  const result = resolveCombat(input);
  const applied = applyCombatResult(world, input, result);
  if (applied.idempotent) throw new Error("Unexpected duplicate combat settlement for a newly arriving march.");

  const resolvedTarget = applied.state.territories[target.id];
  const captured = resolvedTarget.ownerFactionId === march.factionId
    && target.ownerFactionId !== march.factionId;
  // Conquest replaces the defeated garrison; attacker survivors are stationed below.
  const defenderGarrison = captured ? {} : quantityByUnit(resolvedTarget.localGarrison);
  const persistedGarrison: Record<string, number> = {
    spearman: defenderGarrison.spearman ?? 0,
    archer: defenderGarrison.archer ?? 0,
    cavalry: defenderGarrison.cavalry ?? 0,
    ram: defenderGarrison.ram ?? 0,
    catapult: defenderGarrison.catapult ?? 0,
    ...Object.fromEntries(Object.entries(defenderGarrison).filter(([unit]) =>
      !["spearman", "archer", "cavalry", "ram", "catapult", "imperial_guard"].includes(unit))),
  };
  // The generic guardian profile is a neutral ruin defender only. Do not persist
  // an imperial_guard: 0 key on villages or captured settlements.
  if (target.kind === "ruin" && target.ownerFactionId === null
    && result.winnerFactionId !== march.factionId && (defenderGarrison.imperial_guard ?? 0) > 0) {
    persistedGarrison.imperial_guard = defenderGarrison.imperial_guard;
  }
  const nextCombatState = {
    loyalty: resolvedTarget.loyalty,
    loyaltyRecoveryProgressSeconds: Number(qToDecimal(resolvedTarget.loyaltyRecoveryProgressSecondsQ)),
    localGarrison: persistedGarrison,
    localBuildings: { ...resolvedTarget.localBuildings },
    wallLevel: resolvedTarget.wallLevel,
    captureProtection: { ...resolvedTarget.captureProtection },
    occupation: resolvedTarget.occupation === null ? null : {
      occupyingFactionId: resolvedTarget.occupation.occupyingFactionId,
      sinceGameSecond: Number(qToDecimal(resolvedTarget.occupation.sinceGameSecondQ)),
    },
    combatTerrain: resolvedTarget.combatTerrainId,
  };
  const survivorUnits: Partial<Record<UnitType | string, number>> = {};
  for (const stackId of attackerStackIds) {
    const stack = applied.state.unitStacks[stackId];
    const quantity = stack.quantity ?? 0;
    if (quantity > 0) { const sourceUnitId = stack.sourceUnitId ?? stack.unitId; survivorUnits[sourceUnitId] = (survivorUnits[sourceUnitId] ?? 0) + quantity; }
  }
  if (captured) {
    for (const [unitId, quantity] of Object.entries(survivorUnits)) {
      nextCombatState.localGarrison[unitId] = (nextCombatState.localGarrison[unitId] ?? 0) + (quantity ?? 0);
    }
  }
  const replayRecord = createCombatReplayRecord(input, result, { saveSchemaVersion: GAME_STATE_SCHEMA_VERSION });
  const serializedReplay = serializeCombatReplayRecord(replayRecord);
  const aiAssessments = state.factions.filter((faction) => faction.aiControlled).flatMap((faction) => {
    try {
      const outcome = toCombatAIOutcome(input, result, faction.id);
      return [{
        battleId: outcome.battleId,
        factionId: outcome.factionId,
        targetTerritoryId: input.command.targetTerritoryId,
        commandType: input.command.commandType,
        resolvedAtSeconds: state.elapsedSeconds,
        won: outcome.won,
        isAttackerSide: outcome.isAttackerSide,
        ownLosses: outcome.ownLosses,
        friendlyLosses: outcome.friendlyLosses,
        opposingLosses: outcome.opposingLosses,
        captureEligible: outcome.captureEligible,
        resultCode: outcome.resultCode,
        snapshotHash: outcome.snapshotHash,
        canonicalOutputHash: outcome.canonicalOutputHash,
      }];
    } catch {
      return [];
    }
  });
  const lootAmounts = Object.fromEntries(RESOURCES.map((resource) =>
    [resource, Number(qToDecimal(result.lootQ[resource]))])) as ResourceAmounts;
  const territoriesAfterLoot = state.territories.map((territory) => {
    if (lootReturnSettlement && territory.id === lootReturnSettlement.id) {
      const resources = { ...territory.economyState.resources };
      for (const resource of RESOURCES) resources[resource] += lootAmounts[resource];
      return { ...territory, economyState: { ...territory.economyState, resources } };
    }
    if (territory.id === target.id) {
      const economyState = {
        ...territory.economyState,
        resources: Object.fromEntries(RESOURCES.map((resource) => [
          resource, Math.max(0, territory.economyState.resources[resource] - lootAmounts[resource]),
        ])) as ResourceAmounts,
      };
      return {
        ...territory,
        economyState,
        combatState: nextCombatState,
      };
    }
    return territory;
  });
  let nextState: GameState = {
    ...state,
    combatReplays: [...(state.combatReplays ?? []), serializedReplay],
    aiCombatAssessments: [...(state.aiCombatAssessments ?? []), ...aiAssessments].slice(-500),
    territories: territoriesAfterLoot,
    marches: (captured || Object.keys(survivorUnits).length === 0) ? state.marches.filter((item) => item.id !== march.id) : state.marches.map((item) => item.id === march.id ? {
      ...item,
      units: survivorUnits,
    } : item),
  };
  if (resolvedTarget.ownerFactionId !== target.ownerFactionId) {
    nextState = setTerritoryOwner(nextState, target.id, resolvedTarget.ownerFactionId);
  }
  const attackerLosses = stackLosses(result, march.factionId);
  const defenderLosses = defenderFactionId === null
    ? result.casualties.filter((casualty) => casualty.ownerFactionId.startsWith("neutral:"))
      .reduce((total, casualty) => total + casualty.losses, 0)
    : stackLosses(result, defenderFactionId);
  return {
    state: nextState,
    winner: result.winnerFactionId === march.factionId ? "attacker" : "defender",
    captured: resolvedTarget.ownerFactionId === march.factionId && target.ownerFactionId !== march.factionId,
    attackerLosses,
    defenderLosses,
    attackerFactionId: march.factionId,
    defenderFactionId,
    input,
    result,
  };
}
