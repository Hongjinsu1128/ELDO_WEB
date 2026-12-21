import { RESOURCE_TYPES, type ResourceType } from "../types";
import { getSpecialUnitMatchupModifier, ignoresCavalryCounter } from "../specialUnits";
import { getFamilyRegionModifiers, getFamilySpecialUnit, getSpecialUnitCounterMultiplier } from "../balance/familyUnits";
import { canonicalJson, hashCombatInputSnapshot, sha256Hex } from "./canonical";
import { COMBAT_PARAMETER_MANIFEST, COMBAT_UNIT_IDS, validateCombatParameterManifest } from "./parameters";
import { decimalToQ, divQ, mulQ, powRationalQ } from "./fixedPoint";
import { BALANCE_PARAMETER_VERSION, COMBAT_RULESET_VERSION } from "./versions";
import type {
  CanonicalBuildingId, CombatCommandType, CombatInputSnapshot, CombatParameterManifest, CombatResult,
  CombatResultCode, CombatUnitId, StackCasualty, UnitStack,
} from "./types";

const Q = 1_000_000n;
const TRACE_VERSION = "combat-trace/1";
const UNIT_ORDER: readonly CombatUnitId[] = COMBAT_UNIT_IDS;

function compareUtf8(a: string, b: string): number {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.min(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

function minBigInt(a: bigint, b: bigint): bigint { return a < b ? a : b; }
function maxBigInt(a: bigint, b: bigint): bigint { return a > b ? a : b; }
function sum(values: Iterable<bigint>): bigint {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

function parameterQ(manifest: CombatParameterManifest, key: string): bigint {
  const raw = manifest.values[key];
  if (raw === undefined) throw new Error(`Missing combat parameter: ${key}`);
  return decimalToQ(raw);
}

function unitStatQ(manifest: CombatParameterManifest, unit: CombatUnitId, key: "atk" | "defInf" | "defCav" | "carry" | "food"): bigint {
  const raw = manifest.units[unit]?.[key];
  if (raw === undefined) throw new Error(`Missing combat unit stat: ${unit}.${key}`);
  return decimalToQ(raw);
}

function normalizeStacks(stacks: readonly UnitStack[], label: string): UnitStack[] {
  const result: UnitStack[] = [];
  for (const stack of stacks) {
    if (!stack.stackId.trim() || !stack.ownerFactionId.trim() || !stack.sourceTerritoryId.trim()) {
      throw new TypeError(`${label} stack identity fields must be non-empty.`);
    }
    if (!Number.isSafeInteger(stack.quantity) || stack.quantity < 0) {
      throw new RangeError(`Invalid quantity for stack ${stack.stackId}.`);
    }
    if (!Number.isSafeInteger(stack.currentLocation.x) || stack.currentLocation.x < 0
      || !Number.isSafeInteger(stack.currentLocation.y) || stack.currentLocation.y < 0) {
      throw new RangeError(`Invalid location for stack ${stack.stackId}.`);
    }
    if (!UNIT_ORDER.includes(stack.unitId)) throw new TypeError(`Unknown canonical combat unit: ${stack.unitId}`);
    if (stack.combatStats) {
      for (const key of ["atk", "defInf", "defCav", "spd", "carry", "food"] as const) {
        const value = decimalToQ(stack.combatStats[key]);
        if ((key === "carry" || key === "food") ? value < 0n : value <= 0n) throw new RangeError(`Invalid ${label} stat override: ${stack.stackId}.${key}`);
      }
    }
    if (stack.quantity > 0) result.push(stack);
  }
  return result;
}

function validateSnapshot(input: CombatInputSnapshot, manifest: CombatParameterManifest): {
  attacker: UnitStack[];
  localGarrison: UnitStack[];
  support: UnitStack[];
  defenders: UnitStack[];
} {
  if (input.rulesetVersion !== COMBAT_RULESET_VERSION) throw new Error("Unsupported combat ruleset version.");
  if (input.balanceParameterVersion !== BALANCE_PARAMETER_VERSION
    || input.balanceParameterVersion !== COMBAT_PARAMETER_MANIFEST.version) {
    throw new Error("Unsupported balance parameter version.");
  }
  if (!input.battleId || input.battleId !== input.command.commandId) {
    throw new Error("For this ruleset, battleId must equal the initiating commandId.");
  }
  const { snapshotHash, ...snapshotBody } = input;
  if (!/^[0-9a-f]{64}$/.test(snapshotHash) || hashCombatInputSnapshot(snapshotBody) !== snapshotHash) {
    throw new Error("Combat snapshot hash must be the canonical SHA-256 digest of the immutable input.");
  }
  const commandTypes: readonly CombatCommandType[] = ["raid", "skirmish", "assault", "reinforce", "vassal_strike"];
  if (!commandTypes.includes(input.command.commandType)) throw new Error("Unknown combat command type.");
  if (input.command.commandType === "reinforce") throw new Error("REINFORCE is a deployment order, not a combat resolution.");
  if (typeof input.command.arrivalGameSecondQ !== "bigint" || input.command.arrivalGameSecondQ < 0n) {
    throw new RangeError("Command arrival time must be a non-negative Q bigint.");
  }
  if (!Array.isArray(input.command.participantCommandIds)
    || input.command.participantCommandIds.some((id) => typeof id !== "string" || !id.trim())) {
    throw new Error("Participant command IDs must be non-empty strings.");
  }
  if (!input.command.commandId.trim() || !input.command.ownerFactionId.trim()
    || !input.command.targetTerritoryId.trim() || !input.command.originTerritoryId.trim()) {
    throw new TypeError("Combat command identity fields must be non-empty.");
  }
  if (input.command.targetTerritoryId !== input.territory.territoryId) {
    throw new Error("Combat command target does not match the territory snapshot.");
  }
  if (typeof input.territory.loyaltyRecoveryProgressSecondsQ !== "bigint"
    || input.territory.loyaltyRecoveryProgressSecondsQ < 0n) {
    throw new RangeError("Loyalty recovery progress must be a non-negative Q bigint.");
  }
  if (!input.territory.captureProtection || typeof input.territory.captureProtection.protected !== "boolean") {
    throw new Error("Territory capture protection must be explicit.");
  }
  if (input.territory.ownerFactionId === input.command.ownerFactionId) {
    throw new Error("A faction cannot issue a hostile combat order against its own territory.");
  }
  if (!Number.isSafeInteger(input.territory.loyalty) || input.territory.loyalty < 0 || input.territory.loyalty > 100) {
    throw new RangeError("Territory loyalty must be an integer from 0 through 100.");
  }
  if (!Number.isSafeInteger(input.territory.wallLevel) || input.territory.wallLevel < 0
    || input.territory.wallLevel > Number(parameterQ(manifest, "territoryBuildingLevelCap") / Q)) {
    throw new RangeError("Wall level is outside the configured territory level range.");
  }
  if (input.territory.captureProtection.protected
    && (!input.territory.captureProtection.reason?.trim() || !input.territory.captureProtection.source?.trim())) {
    throw new Error("Protected territory requires an explicit reason and source.");
  }
  if (!input.territory.captureProtection.protected
    && (input.territory.captureProtection.reason !== null || input.territory.captureProtection.source !== null)) {
    throw new Error("Unprotected territory must not carry a protection reason or source.");
  }
  const levelCap = Number(parameterQ(manifest, "territoryBuildingLevelCap") / Q);
  const validBuildings = ["barracks", "farm", "iron_mine", "legacy_hall", "lumber_mill", "quarry", "siege_workshop", "stable", "trading_post"];
  for (const [buildingId, level] of Object.entries(input.territory.localBuildings)) {
    if (!validBuildings.includes(buildingId) || !Number.isSafeInteger(level) || (level as number) < 0 || (level as number) > levelCap) {
      throw new RangeError(`Invalid territory-local building level: ${buildingId}`);
    }
  }
  for (const resource of RESOURCE_TYPES) {
    const amount = input.lootableResourcesQ[resource];
    if (typeof amount !== "bigint" || amount < 0n) throw new RangeError(`Invalid lootable resource balance: ${resource}`);
    if (input.territory.ownerFactionId === null && amount !== 0n) {
      throw new Error("Neutral territories cannot expose faction-level lootable resources.");
    }
  }
  if (!["plains", "highland", "forest", "snow"].includes(input.territory.combatTerrainId)) {
    throw new Error("Unknown combat terrain ID.");
  }
  if (!input.territory.visualTerrainId.trim()) throw new Error("Visual terrain ID must not be empty.");
  const attacker = normalizeStacks(input.attackerStacks, "Attacker");
  const localGarrison = normalizeStacks(input.territory.localGarrison, "Local garrison");
  const support = normalizeStacks(input.fieldSupportStacks, "Field support");
  if (attacker.some((stack) => stack.state !== "marching" && stack.state !== "reserved")) {
    throw new Error("Attacker stacks must be marching or reserved.");
  }
  if (localGarrison.some((stack) => stack.state !== "garrison" && stack.state !== "stationed")) {
    throw new Error("Local garrison stacks must be garrisoned or stationed.");
  }
  if (support.some((stack) => stack.state !== "marching" && stack.state !== "reserved")) {
    throw new Error("Field support stacks must be marching or reserved.");
  }
  if (attacker.length === 0) throw new Error("An attack must contain at least one unit.");
  const ids = new Set<string>();
  for (const stack of [...attacker, ...localGarrison, ...support]) {
    if (ids.has(stack.stackId)) throw new Error(`Duplicate unit stack in combat snapshot: ${stack.stackId}`);
    ids.add(stack.stackId);
  }
  const localGarrisonOwnerId = input.territory.ownerFactionId
    ?? `neutral:${input.territory.territoryId}`;
  if (localGarrison.some((stack) => stack.ownerFactionId !== localGarrisonOwnerId)) {
    throw new Error("Local garrison stack owner must match the territory owner or its canonical neutral defender account.");
  }
  const defenders = [...localGarrison, ...support];
  return { attacker, localGarrison, support, defenders };
}

function aggregate(stacks: readonly UnitStack[]): Record<CombatUnitId, bigint> {
  const result = Object.fromEntries(UNIT_ORDER.map((unit) => [unit, 0n])) as Record<CombatUnitId, bigint>;
  for (const stack of stacks) result[stack.unitId] += BigInt(stack.quantity);
  return result;
}

function calculateAttackPower(
  attackerStacks: readonly UnitStack[],
  attacker: Record<CombatUnitId, bigint>,
  defenders: Record<CombatUnitId, bigint>,
  terrain: CombatInputSnapshot["territory"]["combatTerrainId"],
  manifest: CombatParameterManifest,
): bigint {
  const defenderTotal = sum(UNIT_ORDER.map((unit) => defenders[unit]));
  const terrainRow = manifest.terrain[terrain];
  let attack = 0n;
  for (const unit of UNIT_ORDER) {
    if (attacker[unit] === 0n) continue;
    const terrainRaw = unit === "cavalry" ? terrainRow.cavalryAttack
      : unit === "archer" ? terrainRow.archerAttack : "1";
    const unitStacks = attackerStacks.filter((stack) => stack.unitId === unit);
    for (const stack of unitStacks) {
      let matchupWeightQ = Q;
      if (defenderTotal > 0n) {
        const sourceUnitId = stack.sourceUnitId ?? stack.unitId;
        const weighted = sum(UNIT_ORDER.map((target) => {
          const baseCounterQ = ignoresCavalryCounter(sourceUnitId) && target === "cavalry"
            ? Q
            : decimalToQ(manifest.counters[unit][target]);
          const houseMatchupQ = decimalToQ(getSpecialUnitMatchupModifier(sourceUnitId, target));
          const specialCounterQ = decimalToQ(String(getSpecialUnitCounterMultiplier(sourceUnitId, target)));
          return defenders[target] * mulQ(mulQ(baseCounterQ, houseMatchupQ), specialCounterQ);
        }));
        matchupWeightQ = weighted / defenderTotal;
      }
      const baseAttackQ = BigInt(stack.quantity)
        * (stack.combatStats ? decimalToQ(stack.combatStats.atk) : unitStatQ(manifest, unit, "atk"));
      const familyUnit = getFamilySpecialUnit(stack.sourceUnitId ?? stack.unitId);
      const regionalAttack = familyUnit
        ? getFamilyRegionModifiers(familyUnit.region, familyUnit.baseClass).attack ?? 1
        : 1;
      const specialAttack = familyUnit?.specialRule?.code === "S1"
        && familyUnit.specialRule.stat === "attack"
        && familyUnit.specialRule.terrain === terrain
        ? familyUnit.specialRule.multiplier
        : 1;
      const familyAttackQ = decimalToQ(String(regionalAttack * specialAttack));
      attack += mulQ(mulQ(mulQ(baseAttackQ, matchupWeightQ), decimalToQ(terrainRaw)), familyAttackQ);
    }
  }
  return attack;
}

function calculateDefensePower(
  attacker: Record<CombatUnitId, bigint>,
  localStacks: readonly UnitStack[],
  supportStacks: readonly UnitStack[],
  wallLevel: number,
  terrain: CombatInputSnapshot["territory"]["combatTerrainId"],
  manifest: CombatParameterManifest,
): bigint {
  const attackerTotal = sum(UNIT_ORDER.map((unit) => attacker[unit]));
  if (attackerTotal === 0n) throw new Error("Attacker composition cannot be empty.");
  const cavalryCount = attacker.cavalry;
  const infantryCount = attackerTotal - cavalryCount;
  const stackDefense = (stack: UnitStack): bigint => {
    const inf = stack.combatStats ? decimalToQ(stack.combatStats.defInf) : unitStatQ(manifest, stack.unitId, "defInf");
    const cav = stack.combatStats ? decimalToQ(stack.combatStats.defCav) : unitStatQ(manifest, stack.unitId, "defCav");
    const familyUnit = getFamilySpecialUnit(stack.sourceUnitId ?? stack.unitId);
    const regional = familyUnit
      ? getFamilyRegionModifiers(familyUnit.region, familyUnit.baseClass)
      : {};
    const specialDefense = familyUnit?.specialRule?.code === "S1"
      && familyUnit.specialRule.stat === "defense"
      && familyUnit.specialRule.terrain === terrain
      ? familyUnit.specialRule.multiplier
      : 1;
    const infantryMultiplier = (regional.infantryDefense ?? 1) * specialDefense;
    const cavalryMultiplier = (regional.cavalryDefense ?? 1) * specialDefense;
    const adjustedInf = mulQ(inf, decimalToQ(String(infantryMultiplier)));
    const adjustedCav = mulQ(cav, decimalToQ(String(cavalryMultiplier)));
    return BigInt(stack.quantity) * ((infantryCount * adjustedInf + cavalryCount * adjustedCav) / attackerTotal);
  };
  const localDefenseQ = sum(localStacks.map(stackDefense));
  const supportDefenseQ = sum(supportStacks.map(stackDefense));
  const localArcherDefenseQ = sum(localStacks.filter((stack) => stack.unitId === "archer").map(stackDefense));
  const archerBonusQ = mulQ(localArcherDefenseQ, parameterQ(manifest, "garrisonArcherDefense") - Q);
  const stonehelmRule = localStacks
    .map((stack) => getFamilySpecialUnit(stack.sourceUnitId ?? stack.unitId)?.specialRule)
    .find((rule) => rule?.code === "S9" && rule.kind === "wall_defense_per_level");
  const wallDefensePerLevelQ = stonehelmRule?.code === "S9" && stonehelmRule.kind === "wall_defense_per_level"
    ? decimalToQ(String(stonehelmRule.to))
    : parameterQ(manifest, "wallDefensePerLevel");
  const wallBonusQ = mulQ(localDefenseQ, BigInt(wallLevel) * wallDefensePerLevelQ);
  return mulQ(localDefenseQ + supportDefenseQ + archerBonusQ + wallBonusQ,
    decimalToQ(manifest.terrain[terrain].defense));
}

function compareCasualtyTie(a: UnitStack, b: UnitStack): number {
  return compareUtf8(a.ownerFactionId, b.ownerFactionId)
    || compareUtf8(a.unitId, b.unitId)
    || compareUtf8(a.sourceTerritoryId, b.sourceTerritoryId)
    || compareUtf8(a.commandId ?? "", b.commandId ?? "")
    || compareUtf8(a.stackId, b.stackId);
}

function allocateLosses(stacks: readonly UnitStack[], lossRateQ: bigint): StackCasualty[] {
  if (lossRateQ < 0n || lossRateQ > Q) throw new RangeError("Casualty rate must be within [0, Q].");
  const totalUnits = sum(stacks.map((stack) => BigInt(stack.quantity)));
  const totalLoss = (totalUnits * lossRateQ) / Q;
  const entries = stacks.map((stack) => {
    const numerator = BigInt(stack.quantity) * lossRateQ;
    return { stack, loss: numerator / Q, remainder: numerator % Q };
  });
  const floorLoss = sum(entries.map((entry) => entry.loss));
  let remaining = totalLoss - floorLoss;
  const priority = [...entries].sort((a, b) =>
    a.remainder === b.remainder ? compareCasualtyTie(a.stack, b.stack)
      : a.remainder > b.remainder ? -1 : 1);
  const extra = new Set<string>();
  for (const entry of priority) {
    if (remaining <= 0n) break;
    if (entry.loss < BigInt(entry.stack.quantity)) {
      extra.add(entry.stack.stackId);
      remaining -= 1n;
    }
  }
  return entries.map(({ stack, loss }) => {
    const allocated = loss + (extra.has(stack.stackId) ? 1n : 0n);
    const losses = Number(allocated);
    return {
      stackId: stack.stackId,
      ownerFactionId: stack.ownerFactionId,
      unitId: stack.unitId,
      initial: stack.quantity,
      losses,
      survivors: stack.quantity - losses,
    };
  }).sort((a, b) => {
    const left = stacks.find((stack) => stack.stackId === a.stackId)!;
    const right = stacks.find((stack) => stack.stackId === b.stackId)!;
    return compareCasualtyTie(left, right);
  });
}

function chooseBuilding(
  territory: CombatInputSnapshot["territory"],
  targetBuildingId?: CanonicalBuildingId,
): { id: CanonicalBuildingId | null; level: number } {
  const entries = Object.entries(territory.localBuildings)
    .filter((entry): entry is [CanonicalBuildingId, number] => entry[1] > 0)
    .sort((a, b) => b[1] - a[1] || compareUtf8(a[0], b[0]));
  if (targetBuildingId !== undefined) {
    const selected = territory.localBuildings[targetBuildingId];
    if (selected === undefined || selected <= 0) {
      throw new Error(`Explicit siege target is not a valid territory building: ${targetBuildingId}`);
    }
    return { id: targetBuildingId, level: selected };
  }
  return entries.length > 0 ? { id: entries[0][0], level: entries[0][1] } : { id: null, level: 0 };
}

function siegeDamage(
  survivingCount: number,
  effectivenessQ: bigint,
  targetLevel: number,
  divisorQ: bigint,
): number {
  if (targetLevel === 0 || survivingCount === 0 || effectivenessQ === 0n) return 0;
  const numerator = BigInt(survivingCount) * effectivenessQ;
  const denominator = BigInt(targetLevel) * divisorQ;
  const damage = numerator / denominator;
  return Number(minBigInt(BigInt(targetLevel), damage));
}

function allocateLoot(
  survivingAttackers: readonly StackCasualty[],
  attackerStacks: readonly UnitStack[],
  lootableResourcesQ: CombatInputSnapshot["lootableResourcesQ"],
  manifest: CombatParameterManifest,
): Record<ResourceType, bigint> {
  const lootQ = Object.fromEntries(RESOURCE_TYPES.map((resource) => [resource, 0n])) as Record<ResourceType, bigint>;
  const carryBase = sum(survivingAttackers.map((stack) => {
    const source = attackerStacks.find((candidate) => candidate.stackId === stack.stackId);
    const sourceUnitId = source?.sourceUnitId ?? source?.unitId ?? stack.unitId;
    const carryQ = source?.combatStats ? decimalToQ(source.combatStats.carry) : unitStatQ(manifest, stack.unitId, "carry");
    const familyRule = getFamilySpecialUnit(sourceUnitId)?.specialRule;
    const raidCarryMultiplier = familyRule?.code === "S4" && familyRule.kind === "raid_carry_multiplier"
      ? decimalToQ(String(familyRule.multiplier)) : Q;
    const effectiveCarryQ = mulQ(carryQ, raidCarryMultiplier);
    return (BigInt(stack.survivors) * effectiveCarryQ) / Q;
  }));
  const capacity = (carryBase * parameterQ(manifest, "raidLootCarryMultiplier")) / Q;
  const available = Object.fromEntries(RESOURCE_TYPES.map((resource) =>
    [resource, lootableResourcesQ[resource] / Q])) as Record<ResourceType, bigint>;
  const availableTotal = sum(RESOURCE_TYPES.map((resource) => available[resource]));
  const totalLoot = minBigInt(capacity, availableTotal);
  if (totalLoot === 0n || availableTotal === 0n) return lootQ;
  const allocations = RESOURCE_TYPES.map((resource) => {
    const numerator = totalLoot * available[resource];
    return { resource, amount: numerator / availableTotal, remainder: numerator % availableTotal };
  });
  let remaining = totalLoot - sum(allocations.map((entry) => entry.amount));
  allocations.sort((a, b) => a.remainder === b.remainder
    ? compareUtf8(a.resource, b.resource) : a.remainder > b.remainder ? -1 : 1);
  for (const entry of allocations) {
    if (remaining <= 0n) break;
    if (entry.amount < available[entry.resource]) { entry.amount += 1n; remaining -= 1n; }
  }
  for (const entry of allocations) lootQ[entry.resource] = entry.amount * Q;
  return lootQ;
}

/** Pure deterministic C1 resolver. It never mutates or persists the supplied snapshot. */
export function resolveCombat(
  input: CombatInputSnapshot,
  manifest: CombatParameterManifest = COMBAT_PARAMETER_MANIFEST,
): CombatResult {
  if (manifest.version !== input.balanceParameterVersion) throw new Error("Parameter manifest does not match the input version.");
  const parameterErrors = validateCombatParameterManifest(manifest);
  if (parameterErrors.length > 0) throw new Error(`Invalid combat parameter manifest: ${parameterErrors.join("; ")}`);
  const { attacker, localGarrison, support, defenders } = validateSnapshot(input, manifest);
  const attackerCounts = aggregate(attacker);
  const defenderCounts = aggregate(defenders);
  const attackPowerQ = calculateAttackPower(attacker, attackerCounts, defenderCounts,
    input.territory.combatTerrainId, manifest);
  const defensePowerQ = calculateDefensePower(attackerCounts, localGarrison, support,
    input.territory.wallLevel, input.territory.combatTerrainId, manifest);
  if (attackPowerQ <= 0n) throw new Error("Combat attack power must be positive.");

  const commandType = input.command.commandType;
  let resultCode: CombatResultCode;
  let winnerFactionId: string | null = null;
  let attackerLossRateQ = 0n;
  let defenderLossRateQ = 0n;
  let siegeEffectivenessQ = 0n;
  let powerRatioQ: bigint | null = null;

  if (defensePowerQ === 0n) {
    resultCode = commandType === "skirmish" ? "no_engagement" : "unopposed";
    winnerFactionId = commandType === "skirmish" ? null : input.command.ownerFactionId;
    if (commandType === "assault" || commandType === "vassal_strike") {
      defenderLossRateQ = Q;
      siegeEffectivenessQ = Q;
    }
  } else {
    powerRatioQ = divQ(attackPowerQ, defensePowerQ);
    const comparison = attackPowerQ > defensePowerQ ? 1 : attackPowerQ < defensePowerQ ? -1 : 0;
    if (commandType === "raid") {
      resultCode = comparison > 0 ? "attacker_win" : comparison < 0 ? "defender_win" : "equal_exchange";
      if (comparison > 0) winnerFactionId = input.command.ownerFactionId;
      else if (comparison < 0) winnerFactionId = input.territory.ownerFactionId;
      const base = parameterQ(manifest, "raidBaseLoss");
      const cap = parameterQ(manifest, "raidLossCap");
      const ratioFloor = parameterQ(manifest, "raidRatioFloor");
      const advantageCap = parameterQ(manifest, "raidAdvantageCap");
      attackerLossRateQ = minBigInt(cap, divQ(base, maxBigInt(ratioFloor, powerRatioQ)));
      defenderLossRateQ = minBigInt(cap, mulQ(base, minBigInt(advantageCap, powerRatioQ)));
    } else if (commandType === "skirmish") {
      resultCode = comparison > 0 ? "attacker_win" : comparison < 0 ? "defender_win" : "even_skirmish";
      if (comparison > 0) winnerFactionId = input.command.ownerFactionId;
      else if (comparison < 0) winnerFactionId = input.territory.ownerFactionId;
      const denominator = attackPowerQ + defensePowerQ;
      const cap = parameterQ(manifest, "skirmishCap");
      attackerLossRateQ = mulQ(cap, divQ(defensePowerQ, denominator));
      defenderLossRateQ = mulQ(cap, divQ(attackPowerQ, denominator));
      siegeEffectivenessQ = cap;
    } else {
      if (comparison === 0) {
        resultCode = "draw";
      } else if (comparison > 0) {
        resultCode = "attacker_win";
        winnerFactionId = input.command.ownerFactionId;
        defenderLossRateQ = Q;
        const ratio = divQ(defensePowerQ, attackPowerQ);
        attackerLossRateQ = minBigInt(parameterQ(manifest, "assaultLossCap"),
          powRationalQ(ratio, Number(parameterQ(manifest, "assaultLossExponentP") / Q),
            Number(parameterQ(manifest, "assaultLossExponentQ") / Q)));
        siegeEffectivenessQ = Q;
      } else {
        resultCode = "defender_win";
        winnerFactionId = input.territory.ownerFactionId;
        attackerLossRateQ = Q;
        const ratio = divQ(attackPowerQ, defensePowerQ);
        defenderLossRateQ = minBigInt(parameterQ(manifest, "assaultLossCap"),
          powRationalQ(ratio, Number(parameterQ(manifest, "assaultLossExponentP") / Q),
            Number(parameterQ(manifest, "assaultLossExponentQ") / Q)));
      }
    }
  }

  const rawAttackerCasualties = allocateLosses(attacker, attackerLossRateQ);
  const attackerCasualties = commandType === "raid"
    ? rawAttackerCasualties.map((casualty) => {
      const source = attacker.find((stack) => stack.stackId === casualty.stackId);
      const familyRule = getFamilySpecialUnit(source?.sourceUnitId ?? source?.unitId ?? casualty.unitId)?.specialRule;
      if (familyRule?.code !== "S3" || familyRule.kind !== "raid_loss_multiplier") return casualty;
      const reducedLosses = Number((BigInt(casualty.losses) * decimalToQ(String(familyRule.multiplier))) / Q);
      return { ...casualty, losses: reducedLosses, survivors: casualty.initial - reducedLosses };
    })
    : rawAttackerCasualties;
  const defenderCasualties = allocateLosses(defenders, defenderLossRateQ);
  const casualties = [...attackerCasualties, ...defenderCasualties];
  const survivingCatapult = attackerCasualties.filter((stack) => stack.unitId === "catapult")
    .reduce((total, stack) => total + stack.survivors, 0);
  const buildingTarget = chooseBuilding(input.territory, input.command.targetBuildingId);
  const specialRamStacks = attackerCasualties.filter((stack) => {
    if (stack.unitId !== "ram") return false;
    const source = attacker.find((candidate) => candidate.stackId === stack.stackId);
    const rule = getFamilySpecialUnit(source?.sourceUnitId ?? source?.unitId ?? stack.unitId)?.specialRule;
    return rule?.code === "S6" && rule.kind === "wall_damage_divisor";
  });
  const specialRamIds = new Set(specialRamStacks.map((stack) => stack.stackId));
  const ordinaryRamCount = attackerCasualties
    .filter((stack) => stack.unitId === "ram" && !specialRamIds.has(stack.stackId))
    .reduce((total, stack) => total + stack.survivors, 0);
  const standardWallDamage = siegeDamage(ordinaryRamCount, siegeEffectivenessQ, input.territory.wallLevel,
    parameterQ(manifest, "ramWallDivisor"));
  const specialWallDamage = specialRamStacks.reduce((total, stack) => {
    const source = attacker.find((candidate) => candidate.stackId === stack.stackId);
    const rule = getFamilySpecialUnit(source?.sourceUnitId ?? source?.unitId ?? stack.unitId)?.specialRule;
    if (rule?.code !== "S6" || rule.kind !== "wall_damage_divisor") return total;
    return total + siegeDamage(stack.survivors, siegeEffectivenessQ, input.territory.wallLevel, decimalToQ(String(rule.to)));
  }, 0);
  const wallDamage = Math.min(input.territory.wallLevel, standardWallDamage + specialWallDamage);
  const buildingDamage = siegeDamage(survivingCatapult, siegeEffectivenessQ, buildingTarget.level,
    parameterQ(manifest, "catapultBuildingDivisor"));

  let loyaltyDamage = 0;
  if ((commandType === "assault" || commandType === "vassal_strike")
    && (resultCode === "attacker_win" || resultCode === "unopposed")
    && defenderLossRateQ === Q) {
    const base = Number(parameterQ(manifest, "assaultLoyaltyBase") / Q);
    const survivorBonus = Number(((Q - attackerLossRateQ) * parameterQ(manifest, "assaultLoyaltySurvivorBonus")) / Q / Q);
    const buildingBonus = buildingDamage * Number(parameterQ(manifest, "buildingLoyaltyDamage") / Q);
    loyaltyDamage = base + survivorBonus + buildingBonus;
  }
  const loyaltyAfter = Math.max(0, input.territory.loyalty - loyaltyDamage);
  const captureEligible = commandType === "assault" && resultCode === "attacker_win"
    || commandType === "assault" && resultCode === "unopposed";
  const captureAllowed = captureEligible && loyaltyAfter === 0 && !input.territory.captureProtection.protected;
  const lootQ = commandType === "raid" && (resultCode === "attacker_win" || resultCode === "unopposed")
    ? allocateLoot(attackerCasualties, attacker, input.lootableResourcesQ, manifest)
    : Object.fromEntries(RESOURCE_TYPES.map((resource) => [resource, 0n])) as Record<ResourceType, bigint>;

  const participantCommandIds = [...new Set([input.command.commandId, ...input.command.participantCommandIds])]
    .sort(compareUtf8);
  const resultWithoutHash: Omit<CombatResult, "canonicalOutputHash"> = {
    battleId: input.battleId,
    initiatingCommandId: input.command.commandId,
    participantCommandIds,
    rulesetVersion: COMBAT_RULESET_VERSION,
    balanceParameterVersion: BALANCE_PARAMETER_VERSION,
    resultCode,
    winnerFactionId,
    attackPowerQ,
    defensePowerQ,
    powerRatioQ,
    casualties,
    wallDamage,
    selectedBuildingId: buildingTarget.id,
    buildingDamage,
    loyaltyBefore: input.territory.loyalty,
    loyaltyDamage,
    loyaltyAfter,
    captureEligible: captureAllowed,
    captureApplied: false,
    lootQ,
    snapshotHash: input.snapshotHash,
    calculationTraceVersion: TRACE_VERSION,
  };
  return { ...resultWithoutHash, canonicalOutputHash: sha256Hex(canonicalJson(resultWithoutHash)) };
}
