import { HOUSE_LEGACY_DEFINITIONS, UNIT_DEFINITIONS } from "./constants";
import type { ImperialRelicEffectType, ResourceAmounts, ResourceType, UnitType } from "./types";
import type { FactionGameState, GameState } from "./storage";

export type UnitCounts = Partial<Record<UnitType | string, number>>;

export interface UnitCombatStats {
  attack: number;
  defense: number;
  /** Plunder capacity per surviving unit. */
  carryCapacity: number;
}

/**
 * Provisional balance table: the setting book defines the matchup structure
 * but not numerical combat stats. Keep every value centralized here.
 */
export const UNIT_COMBAT_STATS: Readonly<Record<UnitType, UnitCombatStats>> = {
  spearman: { attack: 8, defense: 20, carryCapacity: 20 },
  archer: { attack: 18, defense: 8, carryCapacity: 15 },
  cavalry: { attack: 30, defense: 15, carryCapacity: 40 },
  ram: { attack: 25, defense: 3, carryCapacity: 0 },
  catapult: { attack: 30, defense: 2, carryCapacity: 0 },
};

/** Provisional stats shared by every house special unit until per-house units are specified. */
export const HOUSE_SPECIAL_UNIT_COMBAT_STATS: Readonly<UnitCombatStats> = {
  attack: 24,
  defense: 18,
  carryCapacity: 25,
};

/** Provisional stats shared by every imperial guard unit until they are specified. */
export const IMPERIAL_GUARD_COMBAT_STATS: Readonly<UnitCombatStats> = {
  attack: 45,
  defense: 35,
  carryCapacity: 30,
};

/** Bonus applied when a unit counters every enemy unit (scaled by the countered share). */
export const COUNTER_ATTACK_BONUS = 0.5;
/** Attack/defense bonus per house elite level above the first inheritance. */
export const HOUSE_ELITE_BONUS_PER_LEVEL = 0.1;
/** Defense bonus per wall level before siege neutralization. */
export const WALL_DEFENSE_BONUS_PER_LEVEL = 0.05;
/** Share of the wall bonus neutralized by each siege engine. */
export const SIEGE_WALL_REDUCTION_PER_ENGINE = 0.05;
/** Winner loss rate is (loserPoints / winnerPoints) ^ exponent; the loser is wiped out. */
export const BATTLE_LOSS_EXPONENT = 1.5;

const RESOURCE_KEYS: readonly ResourceType[] = ["wood", "stone", "iron", "food", "gold"];
const WALLED_TERRITORY_KINDS = ["capital", "city"] as const;

export interface BattleSideReport {
  factionId: string | null;
  initialUnits: Record<string, number>;
  losses: Record<string, number>;
  survivors: Record<string, number>;
  /** Attack points for the attacker, defense points (wall included) for the defender. */
  points: number;
}

export interface BattleReport {
  winner: "attacker" | "defender";
  attacker: BattleSideReport;
  defender: BattleSideReport;
  /** Wall defense bonus actually applied after siege neutralization. */
  wallBonus: number;
  /** Maximum loot the surviving attackers could carry (zero when the attacker loses). */
  plunderCapacity: number;
  plunder: ResourceAmounts;
}

export interface BattleInput {
  attacker: { faction: FactionGameState; units: UnitCounts };
  defender: {
    /** Null for neutral defenders such as neutral villages or ancient ruin guardians. */
    faction: FactionGameState | null;
    units: UnitCounts;
    wallLevel?: number;
    /** Lootable resources; defaults to the defending faction's stockpile (none when neutral). */
    lootable?: Partial<ResourceAmounts>;
  };
}

export interface ResolveMarchBattleOptions {
  marchId: string;
  /** Overrides the owner of the territory at the march destination. Null means neutral. */
  defenderFactionId?: string | null;
  /** Required for neutral defenders; defaults to the defending faction's whole garrison. */
  defenderUnits?: UnitCounts;
  /** Overrides the wall level derived from the defender's buildings. */
  wallLevel?: number;
  lootable?: Partial<ResourceAmounts>;
}

export interface MarchBattleResult {
  state: GameState;
  report: BattleReport;
}

interface ResolvedUnit {
  stats: UnitCombatStats;
  /** Elite bonus as a fraction, applied to both attack and defense. */
  eliteBonus: number;
  counters: readonly string[];
}

function emptyResources(): ResourceAmounts {
  return { wood: 0, stone: 0, iron: 0, food: 0, gold: 0 };
}

function normalizeUnits(units: UnitCounts, label: string): Record<string, number> {
  const normalized: Record<string, number> = {};
  for (const [unitType, count] of Object.entries(units)) {
    if (count === undefined || count === 0) continue;
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error(`Invalid ${label} quantity for ${unitType}.`);
    }
    normalized[unitType] = count;
  }
  return normalized;
}

function totalUnits(units: Record<string, number>): number {
  return Object.values(units).reduce((sum, count) => sum + count, 0);
}

function relicBonus(faction: FactionGameState | null, type: ImperialRelicEffectType): number {
  if (!faction) return 0;
  return faction.relicEffects.reduce((sum, effect) =>
    effect.type === type && Number.isFinite(effect.value) ? sum + Math.max(0, effect.value) : sum, 0);
}

function resolveUnit(unitType: string, faction: FactionGameState | null): ResolvedUnit {
  const baseStats = UNIT_COMBAT_STATS[unitType as UnitType];
  if (baseStats) {
    return { stats: baseStats, eliteBonus: 0, counters: UNIT_DEFINITIONS[unitType as UnitType].counters ?? [] };
  }
  const house = HOUSE_LEGACY_DEFINITIONS.find((legacy) => legacy.specialUnitId === unitType);
  if (house) {
    const level = faction?.legacyProgress.houseLegacyLevels[house.id] ?? 0;
    return {
      stats: HOUSE_SPECIAL_UNIT_COMBAT_STATS,
      eliteBonus: Math.max(0, level - 1) * HOUSE_ELITE_BONUS_PER_LEVEL,
      counters: [],
    };
  }
  if (/^imperial_guard_\d+$/.test(unitType)) {
    return { stats: IMPERIAL_GUARD_COMBAT_STATS, eliteBonus: 0, counters: [] };
  }
  throw new Error(`Unknown combat unit: ${unitType}.`);
}

/** Counter bonus scaled by the share of enemy units this unit type counters. */
function matchupMultiplier(counters: readonly string[], enemy: Record<string, number>): number {
  const enemyTotal = totalUnits(enemy);
  if (enemyTotal === 0 || counters.length === 0) return 1;
  const countered = counters.reduce((sum, unitType) => sum + (enemy[unitType] ?? 0), 0);
  return 1 + COUNTER_ATTACK_BONUS * (countered / enemyTotal);
}

function sidePoints(
  units: Record<string, number>,
  enemy: Record<string, number>,
  faction: FactionGameState | null,
  stat: "attack" | "defense",
): number {
  const relicMultiplier = 1 + relicBonus(faction, stat === "attack" ? "unit_attack" : "unit_defense");
  let points = 0;
  for (const [unitType, count] of Object.entries(units)) {
    const unit = resolveUnit(unitType, faction);
    points += count * unit.stats[stat] * matchupMultiplier(unit.counters, enemy)
      * (1 + unit.eliteBonus) * relicMultiplier;
  }
  return points;
}

function effectiveWallBonus(
  wallLevel: number,
  attackerUnits: Record<string, number>,
  attackerFaction: FactionGameState,
): number {
  if (!Number.isSafeInteger(wallLevel) || wallLevel < 0) {
    throw new Error("Wall level must be a non-negative integer.");
  }
  const siegeReduction = Math.min(
    1,
    (attackerUnits.ram ?? 0) * SIEGE_WALL_REDUCTION_PER_ENGINE
      * (1 + relicBonus(attackerFaction, "siege_damage")),
  );
  return wallLevel * WALL_DEFENSE_BONUS_PER_LEVEL * (1 - siegeReduction);
}

function applyLossRate(units: Record<string, number>, rate: number): Record<string, number> {
  const losses: Record<string, number> = {};
  for (const [unitType, count] of Object.entries(units)) {
    const lost = Math.min(count, Math.round(count * rate));
    if (lost > 0) losses[unitType] = lost;
  }
  return losses;
}

function subtractUnits(
  units: Record<string, number>,
  losses: Record<string, number>,
): Record<string, number> {
  const survivors: Record<string, number> = {};
  for (const [unitType, count] of Object.entries(units)) {
    const remaining = count - (losses[unitType] ?? 0);
    if (remaining > 0) survivors[unitType] = remaining;
  }
  return survivors;
}

function computePlunder(
  survivors: Record<string, number>,
  faction: FactionGameState,
  lootable: Partial<ResourceAmounts>,
): { capacity: number; plunder: ResourceAmounts } {
  const capacityMultiplier = 1 + relicBonus(faction, "plunder_capacity");
  let capacity = 0;
  for (const [unitType, count] of Object.entries(survivors)) {
    capacity += count * resolveUnit(unitType, faction).stats.carryCapacity;
  }
  capacity *= capacityMultiplier;

  const plunder = emptyResources();
  const available = RESOURCE_KEYS.reduce((sum, key) => sum + Math.max(0, lootable[key] ?? 0), 0);
  if (available <= 0 || capacity <= 0) return { capacity, plunder };
  const ratio = Math.min(1, capacity / available);
  for (const key of RESOURCE_KEYS) {
    plunder[key] = Math.floor(Math.max(0, lootable[key] ?? 0) * ratio);
  }
  return { capacity, plunder };
}

/**
 * Resolves one battle without touching game state. The attacker wins only when
 * its attack points strictly exceed the defender's defense points; the loser
 * is wiped out and the winner loses (loserPoints / winnerPoints) ^ exponent.
 */
export function resolveBattle(input: BattleInput): BattleReport {
  const attackerUnits = normalizeUnits(input.attacker.units, "attacker");
  const defenderUnits = normalizeUnits(input.defender.units, "defender");
  if (totalUnits(attackerUnits) === 0) throw new Error("An attack must contain at least one unit.");

  const attackerFaction = input.attacker.faction;
  const defenderFaction = input.defender.faction;
  const wallBonus = effectiveWallBonus(input.defender.wallLevel ?? 0, attackerUnits, attackerFaction);

  const attackPoints = sidePoints(attackerUnits, defenderUnits, attackerFaction, "attack");
  const defensePoints = sidePoints(defenderUnits, attackerUnits, defenderFaction, "defense")
    * (1 + wallBonus);
  const attackerWins = attackPoints > defensePoints;

  let attackerLosses: Record<string, number>;
  let defenderLosses: Record<string, number>;
  if (attackerWins) {
    defenderLosses = { ...defenderUnits };
    attackerLosses = applyLossRate(attackerUnits, (defensePoints / attackPoints) ** BATTLE_LOSS_EXPONENT);
  } else {
    attackerLosses = { ...attackerUnits };
    defenderLosses = defensePoints === 0
      ? {}
      : applyLossRate(defenderUnits, (attackPoints / defensePoints) ** BATTLE_LOSS_EXPONENT);
  }

  const attackerSurvivors = subtractUnits(attackerUnits, attackerLosses);
  const defenderSurvivors = subtractUnits(defenderUnits, defenderLosses);
  const loot = attackerWins
    ? computePlunder(
      attackerSurvivors,
      attackerFaction,
      input.defender.lootable ?? defenderFaction?.resources ?? {},
    )
    : { capacity: 0, plunder: emptyResources() };

  return {
    winner: attackerWins ? "attacker" : "defender",
    attacker: {
      factionId: attackerFaction.id,
      initialUnits: attackerUnits,
      losses: attackerLosses,
      survivors: attackerSurvivors,
      points: attackPoints,
    },
    defender: {
      factionId: defenderFaction?.id ?? null,
      initialUnits: defenderUnits,
      losses: defenderLosses,
      survivors: defenderSurvivors,
      points: defensePoints,
    },
    wallBonus,
    plunderCapacity: loot.capacity,
    plunder: loot.plunder,
  };
}

/**
 * Applies a battle report: attacker survivors and plunder stay on the march
 * (a march with no survivors is removed), defender losses are removed from the
 * defending garrison and the plunder is deducted from the defender's stockpile.
 */
export function applyBattleReport(state: GameState, report: BattleReport, marchId: string): GameState {
  const march = state.marches.find((item) => item.id === marchId);
  if (!march) throw new Error(`Unknown march: ${marchId}.`);
  if (march.factionId !== report.attacker.factionId) {
    throw new Error("Battle report attacker does not match the march faction.");
  }
  const marchUnits = normalizeUnits(march.units, "march");
  for (const [unitType, count] of Object.entries(report.attacker.initialUnits)) {
    if ((marchUnits[unitType] ?? 0) < count) {
      throw new Error(`March ${marchId} does not contain the reported ${unitType} units.`);
    }
  }
  const nextMarchUnits = subtractUnits(marchUnits, report.attacker.losses);
  const nextCargo = { ...march.cargo };
  for (const key of RESOURCE_KEYS) {
    nextCargo[key] = (nextCargo[key] ?? 0) + report.plunder[key];
  }

  const marches = Object.keys(nextMarchUnits).length === 0
    ? state.marches.filter((item) => item.id !== marchId)
    : state.marches.map((item) => item.id === marchId
      ? { ...item, units: nextMarchUnits, cargo: nextCargo }
      : item);

  const defenderId = report.defender.factionId;
  if (defenderId === null) return { ...state, marches };
  const defender = state.factions.find((item) => item.id === defenderId);
  if (!defender) throw new Error(`Unknown faction: ${defenderId}.`);
  const units = { ...defender.units };
  for (const [unitType, lost] of Object.entries(report.defender.losses)) {
    const available = units[unitType] ?? 0;
    if (available < lost) throw new Error(`Defender garrison lacks ${unitType} units for the reported losses.`);
    units[unitType] = available - lost;
  }
  const resources = { ...defender.resources };
  for (const key of RESOURCE_KEYS) {
    if (resources[key] < report.plunder[key]) {
      throw new Error(`Defender lacks ${key} for the reported plunder.`);
    }
    resources[key] -= report.plunder[key];
  }
  return {
    ...state,
    marches,
    factions: state.factions.map((item) => item.id === defenderId ? { ...defender, units, resources } : item),
  };
}

/**
 * Resolves and applies the battle for a march that reached its destination.
 * Call it with the `destination_reached` event data after `tickMarches`; the
 * march must still exist, so a march that finished its return leg within the
 * same tick can no longer be fought for (see march.ts).
 */
export function resolveMarchBattle(
  state: GameState,
  options: ResolveMarchBattleOptions,
): MarchBattleResult {
  const march = state.marches.find((item) => item.id === options.marchId);
  if (!march) throw new Error(`Unknown march: ${options.marchId}.`);
  if (march.status !== "returning") {
    throw new Error("A march can only fight after it has reached its destination.");
  }
  const attacker = state.factions.find((item) => item.id === march.factionId);
  if (!attacker) throw new Error(`March references unknown faction: ${march.factionId}.`);

  const territory = state.territories.find((item) =>
    item.position.x === march.destination.x && item.position.y === march.destination.y);
  const defenderFactionId = options.defenderFactionId !== undefined
    ? options.defenderFactionId
    : territory?.ownerFactionId ?? null;
  if (defenderFactionId === attacker.id) throw new Error("A faction cannot attack its own territory.");
  const defender = defenderFactionId === null
    ? null
    : state.factions.find((item) => item.id === defenderFactionId);
  if (defender === undefined) throw new Error(`Unknown faction: ${defenderFactionId}.`);

  if (!defender && !options.defenderUnits) {
    throw new Error("Neutral defenders require explicit defender units.");
  }
  const defenderUnits = options.defenderUnits ?? defender?.units ?? {};
  const wallLevel = options.wallLevel
    ?? (defender && territory?.ownerFactionId === defender.id
      && (WALLED_TERRITORY_KINDS as readonly string[]).includes(territory.kind)
      ? defender.buildings?.wall ?? 0
      : 0);

  const report = resolveBattle({
    attacker: { faction: attacker, units: march.units },
    defender: { faction: defender, units: defenderUnits, wallLevel, lootable: options.lootable },
  });
  return { state: applyBattleReport(state, report, options.marchId), report };
}
