import { RESOURCE_TYPES, type ResourceType, type UnitType } from "../types";
import type { GameState, MarchState, TerritoryState } from "../storage";
import { setTerritoryOwner } from "../tileTerritory";
import { COMBAT_UNIT_IDS } from "./parameters";
import { COMBAT_RULESET_VERSION, BALANCE_PARAMETER_VERSION } from "./versions";
import { decimalToQ, qToDecimal } from "./fixedPoint";
import { hashCombatInputSnapshot } from "./canonical";
import { resolveCombat } from "./resolver";
import { applyCombatResult, lockCombatTerritory, reserveCombatStacks } from "./settlement";
import { createCombatWorldFromGameState } from "./worldAdapter";
import { NEUTRAL_VILLAGE_GARRISON } from "../legacy";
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
  const origin = state.territories.find((territory) =>
    territory.position.x === march.origin.x && territory.position.y === march.origin.y
    && territory.ownerFactionId === march.factionId);
  if (!origin) throw new Error(`March ${march.id} no longer has an owned origin settlement.`);
  return origin;
}

function stackLosses(result: ReturnType<typeof resolveCombat>, ownerFactionId: string): number {
  return result.casualties.filter((casualty) => casualty.ownerFactionId === ownerFactionId)
    .reduce((total, casualty) => total + casualty.losses, 0);
}

function quantityByUnit(stacks: readonly UnitStack[]): Partial<Record<UnitType, number>> {
  const totals: Partial<Record<UnitType, number>> = {};
  for (const stack of stacks) totals[stack.unitId] = (totals[stack.unitId] ?? 0) + stack.quantity;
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
): RuntimeCombatOutcome {
  const march = state.marches.find((item) => item.id === marchId);
  if (!march) throw new Error(`Unknown arriving march: ${marchId}`);
  const target = state.territories.find((item) => item.id === targetTerritoryId);
  if (!target) throw new Error(`Unknown combat target: ${targetTerritoryId}`);
  if (target.kind === "ruin") throw new Error("Ancient ruin guardian conversion is not yet supported by the canonical five-unit Combat V2 roster.");
  if (target.ownerFactionId === march.factionId) throw new Error("A march cannot attack its own settlement.");
  const attackerFaction = state.factions.find((item) => item.id === march.factionId);
  if (!attackerFaction) throw new Error(`Unknown attacking faction: ${march.factionId}`);
  const origin = originTerritoryFor(state, march);
  const commandType: CombatCommandType = march.combatOrder ?? "assault";
  if (commandType === "reinforce" || commandType === "vassal_strike") {
    throw new Error("This march order is not supported by the player combat dispatcher.");
  }

  let world = createCombatWorldFromGameState(state);
  const unitStacks = { ...world.unitStacks };
  const attackerStackIds: string[] = [];
  for (const unitId of COMBAT_UNIT_IDS) {
    const quantity = march.units[unitId] ?? 0;
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new RangeError(`Invalid arriving ${unitId} quantity.`);
    }
    if (quantity === 0) continue;
    const stackId = `march:${march.id}:${unitId}`;
    if (unitStacks[stackId]) throw new Error(`Combat stack already exists: ${stackId}`);
    const stack: UnitStack = {
      stackId,
      ownerFactionId: march.factionId,
      unitId,
      quantity,
      sourceTerritoryId: origin.id,
      currentLocation: { ...target.position },
      state: "marching",
    };
    unitStacks[stackId] = stack;
    attackerStackIds.push(stackId);
  }
  if (attackerStackIds.length === 0) throw new Error("Arriving march contains no canonical combat units.");
  const defenderFactionId = target.ownerFactionId;
  if (defenderFactionId === null && target.kind === "village") {
    const neutralId = `neutral:${target.id}`;
    const neutralStacks: UnitStack[] = Object.entries(NEUTRAL_VILLAGE_GARRISON).map(([unitId, quantity]) => ({
      stackId: `garrison:${target.id}:${unitId}`,
      ownerFactionId: neutralId,
      unitId: unitId as UnitStack["unitId"],
      quantity,
      sourceTerritoryId: target.id,
      currentLocation: { ...target.position },
      state: "garrison",
    }));
    for (const stack of neutralStacks) unitStacks[stack.stackId] = stack;
    const factions = { ...world.factions, [neutralId]: {
      factionId: neutralId,
      resourcesQ: Object.fromEntries(RESOURCES.map((resource) => [resource, 0n])) as Record<ResourceType, bigint>,
      reservedResourcesQ: Object.fromEntries(RESOURCES.map((resource) => [resource, 0n])) as Record<ResourceType, bigint>,
    } };
    const previous = world.territories[target.id];
    world = {
      ...world,
      factions,
      unitStacks,
      territories: { ...world.territories, [target.id]: {
        ...previous,
        loyalty: 0,
        localGarrison: neutralStacks,
      } },
    };
  } else {
    world = { ...world, unitStacks };
  }

  world = lockCombatTerritory(world, target.id, march.id).state;
  world = reserveCombatStacks(world, march.id, attackerStackIds);
  const defendingAccount = defenderFactionId === null ? undefined : world.factions[defenderFactionId];
  const lootableResourcesQ = Object.fromEntries(RESOURCES.map((resource) => [
    resource,
    defendingAccount
      ? defendingAccount.resourcesQ[resource] - defendingAccount.reservedResourcesQ[resource]
      : 0n,
  ])) as Record<ResourceType, bigint>;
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
  const defenderGarrison = quantityByUnit(resolvedTarget.localGarrison);
  const nextCombatState = {
    loyalty: resolvedTarget.loyalty,
    loyaltyRecoveryProgressSeconds: Number(qToDecimal(resolvedTarget.loyaltyRecoveryProgressSecondsQ)),
    localGarrison: {
      spearman: defenderGarrison.spearman ?? 0,
      archer: defenderGarrison.archer ?? 0,
      cavalry: defenderGarrison.cavalry ?? 0,
      ram: defenderGarrison.ram ?? 0,
      catapult: defenderGarrison.catapult ?? 0,
    },
    localBuildings: { ...resolvedTarget.localBuildings },
    wallLevel: resolvedTarget.wallLevel,
    captureProtection: { ...resolvedTarget.captureProtection },
    occupation: resolvedTarget.occupation === null ? null : {
      occupyingFactionId: resolvedTarget.occupation.occupyingFactionId,
      sinceGameSecond: Number(qToDecimal(resolvedTarget.occupation.sinceGameSecondQ)),
    },
    combatTerrain: resolvedTarget.combatTerrainId,
  };
  const survivorUnits: Partial<Record<UnitType, number>> = {};
  for (const stackId of attackerStackIds) {
    const stack = applied.state.unitStacks[stackId];
    if (stack.quantity > 0) survivorUnits[stack.unitId] = (survivorUnits[stack.unitId] ?? 0) + stack.quantity;
  }
  const resourcesByFaction = new Map<string, GameState["factions"][number]["resources"]>();
  for (const faction of state.factions) {
    const account = applied.state.factions[faction.id];
    if (!account) continue;
    resourcesByFaction.set(faction.id, Object.fromEntries(RESOURCES.map((resource) =>
      [resource, Number(qToDecimal(account.resourcesQ[resource]))])) as GameState["factions"][number]["resources"]);
  }
  let nextState: GameState = {
    ...state,
    factions: state.factions.map((faction) => ({
      ...faction,
      resources: resourcesByFaction.get(faction.id) ?? faction.resources,
    })),
    territories: state.territories.map((territory) => territory.id === target.id ? {
      ...territory,
      combatState: nextCombatState,
    } : territory),
    marches: state.marches.map((item) => item.id === march.id ? {
      ...item,
      units: survivorUnits,
      cargo: Object.fromEntries(RESOURCES.map((resource) => [
        resource,
        (item.cargo?.[resource] ?? 0) + Number(qToDecimal(result.lootQ[resource])),
      ])),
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
