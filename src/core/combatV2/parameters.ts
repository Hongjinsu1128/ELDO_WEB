import type { CombatParameterManifest, CombatUnitId, CombatTerrain } from "./types";
import { decimalToQ } from "./fixedPoint";
import { BALANCE_PARAMETER_VERSION } from "./versions";
import type { UnitType } from "../types";
import { BASE_UNIT_ARCHETYPES } from "../balance/unitArchetypes";

function baseUnitCombatStats(unitId: UnitType) {
  const stats = BASE_UNIT_ARCHETYPES[unitId].stats;
  return {
    atk: String(stats.attack), defInf: String(stats.infantryDefense),
    defCav: String(stats.cavalryDefense), spd: String(stats.speed),
    carry: String(stats.carry), food: String(stats.foodUpkeep),
  };
}

export const COMBAT_PARAMETER_MANIFEST: CombatParameterManifest = {
  version: BALANCE_PARAMETER_VERSION,
  qScale: 1_000_000,
  units: {
    spearman: baseUnitCombatStats("spearman"),
    archer: baseUnitCombatStats("archer"),
    cavalry: baseUnitCombatStats("cavalry"),
    ram: baseUnitCombatStats("ram"),
    catapult: baseUnitCombatStats("catapult"),
    // Provisional dedicated ancient-guardian profile; all tuning remains centralized here.
    imperial_guard: { atk: "80", defInf: "90", defCav: "90", spd: "4", carry: "0", food: "3" },
  },
  counters: {
    spearman: { spearman: "1", archer: "1", cavalry: "1.35", ram: "1", catapult: "1", imperial_guard: "1" },
    archer: { spearman: "1.30", archer: "1", cavalry: "1", ram: "1.25", catapult: "1", imperial_guard: "1" },
    cavalry: { spearman: "1", archer: "1.35", cavalry: "1", ram: "1.50", catapult: "1.50", imperial_guard: "1" },
    ram: { spearman: "0.60", archer: "0.60", cavalry: "0.60", ram: "0.60", catapult: "0.60", imperial_guard: "0.60" },
    catapult: { spearman: "1.20", archer: "1", cavalry: "1", ram: "1", catapult: "1", imperial_guard: "1" },
    imperial_guard: { spearman: "1.10", archer: "1.10", cavalry: "1.10", ram: "1.10", catapult: "1.10", imperial_guard: "1" },
  },
  values: {
    raidBaseLoss: "0.25", raidLossCap: "0.65", raidRatioFloor: "0.40", raidAdvantageCap: "2.20",
    skirmishCap: "0.45", assaultLossCap: "0.95", assaultLossExponentP: "3", assaultLossExponentQ: "2",
    wallDefensePerLevel: "0.04", garrisonArcherDefense: "1.15",
    assaultLoyaltyBase: "20", assaultLoyaltySurvivorBonus: "15", buildingLoyaltyDamage: "5",
    loyaltyRecoveryAmount: "1", loyaltyRecoveryIntervalHours: "24",
    territoryBuildingLevelCap: "20", reinforceHoldHours: "24",
    ramWallDivisor: "4", catapultBuildingDivisor: "5", raidLootCarryMultiplier: "1.00",
    plainsCavalryAttack: "1.12", highlandCavalryAttack: "0.88", highlandDefense: "1.12",
    forestArcherAttack: "1.10", forestSiegeSpeed: "0.88", snowDefense: "1.10", snowMovement: "0.90",
  },
  terrain: {
    plains: { cavalryAttack: "1.12", defense: "1", archerAttack: "1", siegeSpeed: "1", marchSpeed: "1" },
    highland: { cavalryAttack: "0.88", defense: "1.12", archerAttack: "1", siegeSpeed: "1", marchSpeed: "1" },
    forest: { cavalryAttack: "1", defense: "1", archerAttack: "1.10", siegeSpeed: "0.88", marchSpeed: "1" },
    snow: { cavalryAttack: "1", defense: "1.10", archerAttack: "1", siegeSpeed: "1", marchSpeed: "0.90" },
  },
} as const;

export const COMBAT_UNIT_IDS: readonly CombatUnitId[] = ["spearman", "archer", "cavalry", "ram", "catapult", "imperial_guard"];
export const COMBAT_TERRAIN_IDS: readonly CombatTerrain[] = ["plains", "highland", "forest", "snow"];

export function validateCombatParameterManifest(manifest: CombatParameterManifest): string[] {
  const errors: string[] = [];
  if (manifest.version !== BALANCE_PARAMETER_VERSION) errors.push("Unknown balance parameter version.");
  if (manifest.qScale !== 1_000_000) errors.push("Q scale must be exactly 1,000,000 for this ruleset.");
  for (const unit of COMBAT_UNIT_IDS) {
    const stats = manifest.units[unit];
    if (!stats) { errors.push(`Missing unit parameters: ${unit}`); continue; }
    for (const key of ["atk", "defInf", "defCav", "spd", "carry", "food"]) {
      if (!(key in stats)) errors.push(`Missing unit parameter: ${unit}.${key}`);
    }
    for (const [key, raw] of Object.entries(stats)) {
      try {
        const q = decimalToQ(raw);
        if ((key === "carry" || key === "food") ? q < 0n : q <= 0n) errors.push(`Invalid ${unit}.${key}`);
      } catch { errors.push(`Invalid decimal ${unit}.${key}`); }
    }
    const row = manifest.counters[unit];
    if (!row) { errors.push(`Missing counter row: ${unit}`); continue; }
    for (const target of COMBAT_UNIT_IDS) {
      try { if (decimalToQ(row[target]) <= 0n) errors.push(`Invalid counter ${unit}->${target}`); }
      catch { errors.push(`Missing/invalid counter ${unit}->${target}`); }
    }
  }
  for (const terrain of COMBAT_TERRAIN_IDS) {
    const row = manifest.terrain[terrain];
    if (!row) { errors.push(`Missing terrain row: ${terrain}`); continue; }
    for (const key of ["cavalryAttack", "defense", "archerAttack", "siegeSpeed", "marchSpeed"]) {
      if (!(key in row)) errors.push(`Missing terrain parameter: ${terrain}.${key}`);
    }
    for (const [key, raw] of Object.entries(row)) {
      try { if (decimalToQ(raw) <= 0n) errors.push(`Invalid terrain ${terrain}.${key}`); }
      catch { errors.push(`Invalid terrain decimal ${terrain}.${key}`); }
    }
  }
  const values = Object.fromEntries(Object.entries(manifest.values).map(([key, raw]) => {
    try { return [key, decimalToQ(raw)]; } catch { errors.push(`Invalid parameter decimal: ${key}`); return [key, -1n]; }
  }));
  const required = [
    "raidBaseLoss", "raidLossCap", "raidRatioFloor", "raidAdvantageCap", "skirmishCap",
    "assaultLossCap", "assaultLossExponentP", "assaultLossExponentQ", "wallDefensePerLevel",
    "garrisonArcherDefense", "assaultLoyaltyBase", "assaultLoyaltySurvivorBonus",
    "buildingLoyaltyDamage", "loyaltyRecoveryAmount", "loyaltyRecoveryIntervalHours",
    "territoryBuildingLevelCap", "reinforceHoldHours", "ramWallDivisor",
    "catapultBuildingDivisor", "raidLootCarryMultiplier", "plainsCavalryAttack",
    "highlandCavalryAttack", "highlandDefense", "forestArcherAttack",
    "forestSiegeSpeed", "snowDefense", "snowMovement",
  ];
  for (const key of required) if (!(key in values)) errors.push(`Missing parameter: ${key}`);
  for (const key of required) {
    if (values[key] < 0n) errors.push(`${key} must be non-negative.`);
  }
  if (values.raidBaseLoss <= 0n || values.raidBaseLoss > 1_000_000n) errors.push("raidBaseLoss must be in (0, 1].");
  if (values.raidLossCap <= 0n || values.raidLossCap > 1_000_000n) errors.push("raidLossCap must be in (0, 1].");
  if (values.raidBaseLoss > values.raidLossCap) errors.push("raidBaseLoss must not exceed raidLossCap.");
  if (values.raidRatioFloor <= 0n || values.raidAdvantageCap < 1_000_000n) errors.push("Invalid RAID ratio bounds.");
  if (values.skirmishCap < 400_000n || values.skirmishCap > 500_000n) errors.push("skirmishCap must be in [0.40, 0.50].");
  if (values.assaultLossCap <= 0n || values.assaultLossCap >= 1_000_000n) errors.push("assaultLossCap must be in (0, 1).");
  if (values.garrisonArcherDefense < 1_000_000n) errors.push("garrisonArcherDefense must be >= 1.");
  if (values.wallDefensePerLevel < 0n || values.raidLootCarryMultiplier < 0n) errors.push("Defense/loot multipliers must be non-negative.");
  for (const key of ["assaultLoyaltyBase", "assaultLoyaltySurvivorBonus", "buildingLoyaltyDamage",
    "loyaltyRecoveryAmount", "loyaltyRecoveryIntervalHours"]) {
    if (values[key] % 1_000_000n !== 0n) errors.push(`${key} must be an integer.`);
  }
  if (values.assaultLoyaltyBase > 100_000_000n) errors.push("assaultLoyaltyBase must not exceed 100.");
  if (values.loyaltyRecoveryAmount > 100_000_000n) errors.push("loyaltyRecoveryAmount must not exceed 100.");
  if (values.loyaltyRecoveryIntervalHours <= 0n) errors.push("loyaltyRecoveryIntervalHours must be positive.");
  for (const key of ["territoryBuildingLevelCap", "reinforceHoldHours", "ramWallDivisor", "catapultBuildingDivisor"]) {
    if (values[key] <= 0n || values[key] % 1_000_000n !== 0n) errors.push(`${key} must be a positive integer.`);
  }
  const p = Number(values.assaultLossExponentP / 1_000_000n);
  const q = Number(values.assaultLossExponentQ / 1_000_000n);
  const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
  if (!Number.isInteger(p) || !Number.isInteger(q) || p < 1 || q < 1 || p > 8 || q > 8 || gcd(p, q) !== 1) {
    errors.push("assaultLossExponent must be a reduced rational with p,q in [1,8].");
  }
  return errors;
}

