import { RESOURCE_TYPES } from "../types";
import { canonicalJson, sha256Hex } from "./canonical";
import { resolveCombat } from "./resolver";
import { createCombatChronicleEvent } from "./events";
import type { CombatInputSnapshot, CombatResult, UnitStack, UnitStackState } from "./types";
import type {
  AppliedCombatRecord, CombatApplyOutcome, CombatLockOutcome,
  CombatStackReservation, CombatWorldState,
} from "./settlementTypes";

function assertRevision(state: CombatWorldState): void {
  if (!Number.isSafeInteger(state.revision) || state.revision < 0) {
    throw new RangeError("Combat world revision must be a non-negative safe integer.");
  }
}

function cloneRecord<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  return { ...record };
}

function compareUtf8(a: string, b: string): number {
  const encoder = new TextEncoder();
  const left = encoder.encode(a), right = encoder.encode(b);
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

function compareStack(a: UnitStack, b: UnitStack): number {
  return compareUtf8(a.ownerFactionId, b.ownerFactionId)
    || compareUtf8(a.sourceTerritoryId, b.sourceTerritoryId)
    || compareUtf8(a.unitId, b.unitId)
    || compareUtf8(a.stackId, b.stackId);
}

function stackSnapshotMatches(current: UnitStack | undefined, snapshot: UnitStack): boolean {
  return current !== undefined
    && current.stackId === snapshot.stackId
    && current.ownerFactionId === snapshot.ownerFactionId
    && current.unitId === snapshot.unitId
    && current.quantity === snapshot.quantity
    && current.sourceTerritoryId === snapshot.sourceTerritoryId
    && current.currentLocation.x === snapshot.currentLocation.x
    && current.currentLocation.y === snapshot.currentLocation.y
    && current.state === snapshot.state
    && (current.commandId ?? null) === (snapshot.commandId ?? null);
}

function sameTerritorySnapshot(
  current: CombatInputSnapshot["territory"],
  snapshot: CombatInputSnapshot["territory"],
): boolean {
  return canonicalJson(current) === canonicalJson(snapshot);
}

function canonicalResultHash(result: CombatResult): string {
  const { canonicalOutputHash, ...withoutHash } = result;
  const actual = sha256Hex(canonicalJson(withoutHash));
  if (actual !== canonicalOutputHash) throw new Error("Combat result canonical output hash mismatch.");
  return actual;
}

function validateApplyEnvelope(input: CombatInputSnapshot, result: CombatResult): void {
  const participantIds = [
    ...input.attackerStacks.map((stack) => stack.stackId),
    ...input.territory.localGarrison.map((stack) => stack.stackId),
    ...input.fieldSupportStacks.map((stack) => stack.stackId),
  ];
  if (participantIds.some((id) => !id.trim()) || new Set(participantIds).size !== participantIds.length) {
    throw new Error("Combat input contains an empty or duplicate participant stack ID.");
  }
  if (result.battleId !== input.battleId || result.initiatingCommandId !== input.command.commandId) {
    throw new Error("Combat result identity does not match the input snapshot.");
  }
  if (result.snapshotHash !== input.snapshotHash || !/^[0-9a-f]{64}$/.test(result.snapshotHash)) {
    throw new Error("Combat result input snapshot hash mismatch.");
  }
  if (result.rulesetVersion !== input.rulesetVersion
    || result.balanceParameterVersion !== input.balanceParameterVersion) {
    throw new Error("Combat result version metadata does not match the input snapshot.");
  }
  if (result.captureApplied !== false) throw new Error("Pure combat result must not pre-apply capture.");
  canonicalResultHash(result);
  if (!Number.isSafeInteger(result.wallDamage) || result.wallDamage < 0
    || result.wallDamage > input.territory.wallLevel) throw new RangeError("Invalid wall damage.");
  if (!Number.isSafeInteger(result.buildingDamage) || result.buildingDamage < 0) {
    throw new RangeError("Invalid building damage.");
  }
  if (result.loyaltyBefore !== input.territory.loyalty
    || !Number.isSafeInteger(result.loyaltyDamage) || result.loyaltyDamage < 0
    || result.loyaltyAfter !== Math.max(0, result.loyaltyBefore - result.loyaltyDamage)
    || result.loyaltyAfter > 100) {
    throw new Error("Combat loyalty result is inconsistent with the input snapshot.");
  }
  const captureExpected = input.command.commandType === "assault"
    && (result.resultCode === "attacker_win" || result.resultCode === "unopposed")
    && result.loyaltyAfter === 0
    && !input.territory.captureProtection.protected;
  if (result.captureEligible !== captureExpected) throw new Error("Combat capture eligibility is inconsistent.");
  if (result.powerRatioQ === null && result.defensePowerQ !== 0n) {
    throw new Error("Power ratio may be null only for an unopposed target.");
  }
  if (result.powerRatioQ !== null && result.defensePowerQ === 0n) {
    throw new Error("Unopposed combat must not contain a power ratio.");
  }
  const siegeAllowed = input.command.commandType === "skirmish"
    || input.command.commandType === "assault"
    || input.command.commandType === "vassal_strike";
  if (!siegeAllowed && (result.wallDamage !== 0 || result.buildingDamage !== 0)) {
    throw new Error("This command type cannot apply siege damage.");
  }
  if (input.command.commandType !== "assault" && input.command.commandType !== "vassal_strike"
    && result.loyaltyDamage !== 0) throw new Error("This command type cannot apply loyalty damage.");
  for (const resource of RESOURCE_TYPES) {
    const amount = result.lootQ[resource];
    if (typeof amount !== "bigint" || amount < 0n || amount % 1_000_000n !== 0n) {
      throw new RangeError(`Invalid integer Q loot amount: ${resource}`);
    }
    if (amount > input.lootableResourcesQ[resource]) {
      throw new Error(`Combat loot exceeds the locked available amount: ${resource}`);
    }
    if (input.command.commandType !== "raid" && amount !== 0n) {
      throw new Error("Only RAID may apply faction resource loot.");
    }
  }
}

function validateCasualties(
  input: CombatInputSnapshot,
  result: CombatResult,
  state: CombatWorldState,
): Map<string, CombatResult["casualties"][number]> {
  const participants = [
    ...input.attackerStacks,
    ...input.territory.localGarrison,
    ...input.fieldSupportStacks,
  ];
  const participantIds = new Set(participants.map((stack) => stack.stackId));
  const casualtyMap = new Map(result.casualties.map((casualty) => [casualty.stackId, casualty]));
  if (casualtyMap.size !== result.casualties.length || casualtyMap.size !== participantIds.size) {
    throw new Error("Combat result must contain exactly one casualty row for every participant stack.");
  }
  for (const snapshot of participants) {
    const current = state.unitStacks[snapshot.stackId];
    if (!stackSnapshotMatches(current, snapshot)) {
      throw new Error(`Participant stack changed after battle lock: ${snapshot.stackId}`);
    }
    const casualty = casualtyMap.get(snapshot.stackId);
    if (!casualty || casualty.ownerFactionId !== snapshot.ownerFactionId
      || casualty.unitId !== snapshot.unitId || casualty.initial !== snapshot.quantity
      || casualty.losses < 0 || casualty.survivors < 0
      || casualty.losses + casualty.survivors !== casualty.initial) {
      throw new Error(`Invalid casualty row for stack ${snapshot.stackId}`);
    }
    if (!state.factions[snapshot.ownerFactionId]) {
      throw new Error(`Missing owning faction account: ${snapshot.ownerFactionId}`);
    }
  }
  return casualtyMap;
}

function validateReservations(input: CombatInputSnapshot, state: CombatWorldState): void {
  const permittedCommandIds = new Set([
    input.command.commandId,
    ...input.command.participantCommandIds,
  ]);
  for (const stack of [...input.attackerStacks, ...input.fieldSupportStacks]) {
    const reservation = state.reservations[stack.stackId];
    if (!reservation || !permittedCommandIds.has(reservation.commandId)
      || stack.state !== "reserved" || stack.commandId !== reservation.commandId) {
      throw new Error(`Participant stack is not reserved by this battle: ${stack.stackId}`);
    }
  }
}

function validateTerritoryAndResources(input: CombatInputSnapshot, state: CombatWorldState): void {
  const current = state.territories[input.territory.territoryId];
  if (!current || !sameTerritorySnapshot(current, input.territory)) {
    throw new Error("Territory state changed after battle snapshot lock.");
  }
  if (current.localGarrison.some((stack) => !stackSnapshotMatches(state.unitStacks[stack.stackId], stack))) {
    throw new Error("Territory garrison and canonical stack registry disagree.");
  }
  const ownerId = input.territory.ownerFactionId;
  if (ownerId === null) {
    if (RESOURCE_TYPES.some((resource) => input.lootableResourcesQ[resource] !== 0n)) {
      throw new Error("Neutral territory cannot provide faction-level loot.");
    }
    return;
  }
  const account = state.factions[ownerId];
  if (!account) throw new Error(`Missing territory owner account: ${ownerId}`);
  for (const resource of RESOURCE_TYPES) {
    const available = account.resourcesQ[resource] - account.reservedResourcesQ[resource];
    if (available < 0n || input.lootableResourcesQ[resource] < 0n
      || input.lootableResourcesQ[resource] > available) {
      throw new Error(`Lootable resource snapshot exceeds the locked available balance: ${resource}`);
    }
  }
}

export function reserveCombatStacks(
  state: CombatWorldState,
  commandId: string,
  stackIds: readonly string[],
): CombatWorldState {
  assertRevision(state);
  if (!commandId.trim() || stackIds.length === 0) throw new Error("Reservation requires a command and at least one stack.");
  if (new Set(stackIds).size !== stackIds.length) throw new Error("Duplicate stack IDs in reservation request.");
  const stacks = cloneRecord(state.unitStacks);
  const reservations = cloneRecord(state.reservations);
  const territories = cloneRecord(state.territories);
  let changed = false;
  for (const stackId of stackIds) {
    const stack = stacks[stackId];
    if (!stack) throw new Error(`Unknown stack in reservation request: ${stackId}`);
    const existing = reservations[stackId];
    if (existing) {
      if (existing.commandId === commandId && stack.state === "reserved" && stack.commandId === commandId) continue;
      throw new Error(`Stack already reserved: ${stackId}`);
    }
    if (stack.state !== "garrison" && stack.state !== "stationed" && stack.state !== "marching") {
      throw new Error(`Stack cannot be reserved from state ${stack.state}: ${stackId}`);
    }
    const reservation: CombatStackReservation = {
      commandId,
      previousState: stack.state,
      previousCommandId: stack.commandId ?? null,
    };
    if (stack.state === "garrison" || stack.state === "stationed") {
      const origin = territories[stack.sourceTerritoryId];
      if (!origin || !origin.localGarrison.some((unit) => unit.stackId === stackId)) {
        throw new Error(`Garrison stack is not present in its source territory: ${stackId}`);
      }
      territories[stack.sourceTerritoryId] = {
        ...origin,
        localGarrison: origin.localGarrison.filter((unit) => unit.stackId !== stackId),
      };
    }
    reservations[stackId] = reservation;
    stacks[stackId] = { ...stack, state: "reserved", commandId };
    changed = true;
  }
  return changed ? {
    ...state, revision: state.revision + 1, unitStacks: stacks, reservations, territories,
  } : state;
}

export function releaseCombatReservations(state: CombatWorldState, commandId: string): CombatWorldState {
  assertRevision(state);
  const stacks = cloneRecord(state.unitStacks);
  const reservations = cloneRecord(state.reservations);
  const territories = cloneRecord(state.territories);
  let changed = false;
  for (const [stackId, reservation] of Object.entries(reservations)) {
    if (reservation.commandId !== commandId) continue;
    const stack = stacks[stackId];
    if (!stack) throw new Error(`Reserved stack disappeared: ${stackId}`);
    const restored: UnitStack = { ...stack, state: reservation.previousState };
    if (reservation.previousCommandId === null) {
      const { commandId: _ignored, ...withoutCommand } = restored;
      stacks[stackId] = withoutCommand;
    } else {
      stacks[stackId] = { ...restored, commandId: reservation.previousCommandId };
    }
    if (reservation.previousState === "garrison" || reservation.previousState === "stationed") {
      const origin = territories[restored.sourceTerritoryId];
      if (!origin) throw new Error(`Missing source territory for released garrison stack: ${stackId}`);
      territories[restored.sourceTerritoryId] = {
        ...origin,
        localGarrison: [...origin.localGarrison, stacks[stackId]].sort(compareStack),
      };
    }
    delete reservations[stackId];
    changed = true;
  }
  return changed ? { ...state, revision: state.revision + 1, unitStacks: stacks, reservations, territories }
    : state;
}

export function lockCombatTerritory(
  state: CombatWorldState,
  territoryId: string,
  battleId: string,
): CombatLockOutcome {
  assertRevision(state);
  if (!state.territories[territoryId]) throw new Error(`Unknown territory lock target: ${territoryId}`);
  if (!battleId.trim()) throw new Error("Battle lock ID must not be empty.");
  const existing = state.territoryLocks[territoryId];
  if (existing !== undefined) {
    if (existing === battleId) return { state, alreadyLocked: true };
    throw new Error(`Territory already locked by battle ${existing}: ${territoryId}`);
  }
  return {
    state: {
      ...state,
      revision: state.revision + 1,
      territoryLocks: { ...state.territoryLocks, [territoryId]: battleId },
    },
    alreadyLocked: false,
  };
}

export function releaseCombatTerritoryLock(
  state: CombatWorldState,
  territoryId: string,
  battleId: string,
): CombatWorldState {
  assertRevision(state);
  const existing = state.territoryLocks[territoryId];
  if (existing === undefined) return state;
  if (existing !== battleId) throw new Error("Cannot release another battle's territory lock.");
  const locks = cloneRecord(state.territoryLocks);
  delete locks[territoryId];
  return { ...state, revision: state.revision + 1, territoryLocks: locks };
}

/** Pure copy-on-write settlement. Any failed precondition leaves the caller's state untouched. */
export function applyCombatResult(
  state: CombatWorldState,
  input: CombatInputSnapshot,
  result: CombatResult,
): CombatApplyOutcome {
  assertRevision(state);
  validateApplyEnvelope(input, result);
  const expectedResult = resolveCombat(input);
  if (expectedResult.canonicalOutputHash !== result.canonicalOutputHash) {
    throw new Error("Settlement rejected a result that does not match the canonical resolver output.");
  }
  const existing = state.appliedBattles[result.battleId];
  if (existing) {
    if (existing.snapshotHash === result.snapshotHash
      && existing.canonicalOutputHash === result.canonicalOutputHash) {
      return { state, idempotent: true };
    }
    throw new Error("Battle idempotency conflict: battleId was already applied with different input or result.");
  }
  if (state.territoryLocks[input.command.targetTerritoryId] !== input.battleId) {
    throw new Error("Battle must hold the territory lock before settlement.");
  }
  validateTerritoryAndResources(input, state);
  validateReservations(input, state);
  const casualtyMap = validateCasualties(input, result, state);
  const attackerIds = new Set(input.attackerStacks.map((stack) => stack.stackId));
  const supportIds = new Set(input.fieldSupportStacks.map((stack) => stack.stackId));

  const unitStacks = cloneRecord(state.unitStacks);
  for (const snapshot of [
    ...input.attackerStacks,
    ...input.territory.localGarrison,
    ...input.fieldSupportStacks,
  ]) {
    const casualty = casualtyMap.get(snapshot.stackId)!;
    let nextState: UnitStackState;
    if (casualty.survivors === 0) nextState = "disbanded";
    else if (attackerIds.has(snapshot.stackId)) {
      nextState = input.command.commandType === "assault" && result.captureEligible ? "occupying" : "returning";
    } else if (supportIds.has(snapshot.stackId)) nextState = "returning";
    else nextState = snapshot.state === "stationed" ? "stationed" : "garrison";
    unitStacks[snapshot.stackId] = {
      ...snapshot,
      quantity: casualty.survivors,
      state: nextState,
    };
  }

  const currentTerritory = state.territories[input.territory.territoryId];
  const localGarrison = currentTerritory.localGarrison
    .map((stack) => unitStacks[stack.stackId])
    .filter((stack) => stack.quantity > 0);
  if (result.captureEligible && localGarrison.length > 0) {
    throw new Error("Successful ASSAULT capture cannot leave surviving local defenders.");
  }
  const localBuildings = { ...currentTerritory.localBuildings };
  if (result.selectedBuildingId !== null && result.buildingDamage > 0) {
    const currentLevel = localBuildings[result.selectedBuildingId];
    if (currentLevel === undefined || result.buildingDamage > currentLevel) {
      throw new Error("Building damage exceeds the locked local building level.");
    }
    localBuildings[result.selectedBuildingId] = currentLevel - result.buildingDamage;
  } else if (result.buildingDamage > 0) {
    throw new Error("Building damage requires a selected local building.");
  }
  const territories = cloneRecord(state.territories);
  territories[currentTerritory.territoryId] = {
    ...currentTerritory,
    ownerFactionId: result.captureEligible ? input.command.ownerFactionId : currentTerritory.ownerFactionId,
    loyalty: result.loyaltyAfter,
    wallLevel: currentTerritory.wallLevel - result.wallDamage,
    localBuildings,
    localGarrison,
    occupation: result.captureEligible
      ? { occupyingFactionId: input.command.ownerFactionId, sinceGameSecondQ: input.command.arrivalGameSecondQ }
      : currentTerritory.occupation,
  };

  const factions = cloneRecord(state.factions);
  const targetOwnerId = input.territory.ownerFactionId;
  if (targetOwnerId !== null) {
    const account = factions[targetOwnerId];
    const resourcesQ = { ...account.resourcesQ };
    for (const resource of RESOURCE_TYPES) {
      const loot = result.lootQ[resource];
      if (loot > resourcesQ[resource]) throw new Error(`Loot exceeds faction resource balance: ${resource}`);
      resourcesQ[resource] -= loot;
    }
    factions[targetOwnerId] = { ...account, resourcesQ };
  }
  const attackerAccount = factions[input.command.ownerFactionId];
  if (!attackerAccount) throw new Error(`Missing attacking faction account: ${input.command.ownerFactionId}`);
  const attackerResourcesQ = { ...attackerAccount.resourcesQ };
  for (const resource of RESOURCE_TYPES) {
    attackerResourcesQ[resource] += result.lootQ[resource];
  }
  factions[input.command.ownerFactionId] = { ...attackerAccount, resourcesQ: attackerResourcesQ };

  const reservations = cloneRecord(state.reservations);
  for (const stack of [...input.attackerStacks, ...input.fieldSupportStacks]) {
    const reservation = reservations[stack.stackId];
    if (reservation) {
      const allowed = new Set([input.command.commandId, ...input.command.participantCommandIds]);
      if (!allowed.has(reservation.commandId)) throw new Error("Reservation owner is not a battle participant.");
      delete reservations[stack.stackId];
    }
  }
  const territoryLocks = cloneRecord(state.territoryLocks);
  delete territoryLocks[input.command.targetTerritoryId];

  const record: AppliedCombatRecord = {
    battleId: result.battleId,
    snapshotHash: result.snapshotHash,
    canonicalOutputHash: result.canonicalOutputHash,
    result,
  };
  const appliedBattles = { ...state.appliedBattles, [result.battleId]: record };
  const event = createCombatChronicleEvent(input, result);

  const nextState: CombatWorldState = {
    ...state,
    revision: state.revision + 1,
    factions,
    territories,
    unitStacks,
    reservations,
    territoryLocks,
    appliedBattles,
    chronicle: [...state.chronicle, event],
  };
  return { state: nextState, idempotent: false };
}
