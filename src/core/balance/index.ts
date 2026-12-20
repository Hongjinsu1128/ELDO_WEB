import type { BuildingType, UnitType } from "../types";

/** Versioned live-web balance snapshot. Values intentionally preserve the pre-refactor runtime. */
export const BALANCE_VERSION = "web-v1";

/** One building may be under construction at a time in each settlement. */
export const BUILDING_QUEUE_SLOTS_PER_SETTLEMENT = 1;

export const RESOURCE_PRODUCTION_PER_LEVEL: Readonly<Partial<Record<BuildingType, number>>> = {
  lumber_mill: 10, quarry: 8, iron_mine: 5, farm: 12, trading_post: 4,
};
export const UNIT_UPKEEP_PER_HOUR: Readonly<Record<UnitType, { food: number; gold: number }>> = {
  spearman: { food: 0.4, gold: 0.05 },
  archer: { food: 0.35, gold: 0.06 },
  heavy_cavalry: { food: 0.8, gold: 0.2 },
  siege_engine: { food: 0.6, gold: 0.15 },
};
export const SPECIAL_UNIT_UPKEEP_PER_HOUR = { food: 0.5, gold: 0.1 } as const;
export const BUILDING_QUEUE_RULES: Record<BuildingType, (targetLevel: number) => { cost: Partial<Record<"wood"|"stone"|"iron"|"food"|"gold", number>>; durationSeconds: number }> = {
  lumber_mill: (level) => ({ cost: { wood: 40 * level, stone: 10 * level }, durationSeconds: 60 * level }),
  quarry: (level) => ({ cost: { wood: 35 * level, stone: 15 * level }, durationSeconds: 60 * level }),
  iron_mine: (level) => ({ cost: { wood: 50 * level, stone: 20 * level }, durationSeconds: 90 * level }),
  farm: (level) => ({ cost: { wood: 30 * level, stone: 10 * level }, durationSeconds: 45 * level }),
  trading_post: (level) => ({ cost: { wood: 60 * level, stone: 25 * level }, durationSeconds: 90 * level }),
  barracks: (level) => ({ cost: { wood: 100 * level, stone: 60 * level }, durationSeconds: 120 * level }),
  stable: (level) => ({ cost: { wood: 120 * level, stone: 50 * level, gold: 20 * level }, durationSeconds: 150 * level }),
  siege_workshop: (level) => ({ cost: { wood: 140 * level, stone: 100 * level, iron: 30 * level }, durationSeconds: 180 * level }),
  wall: (level) => ({ cost: { stone: 80 * level, iron: 10 * level }, durationSeconds: 120 * level }),
  legacy_hall: (level) => ({ cost: { wood: 100 * level, stone: 100 * level, gold: 50 * level }, durationSeconds: 180 * level }),
};
export const UNIT_QUEUE_RULES: Record<UnitType, { cost: Partial<Record<"wood"|"stone"|"iron"|"food"|"gold", number>>; durationSeconds: number }> = {
  spearman: { cost: { wood: 10, iron: 2, food: 2 }, durationSeconds: 15 },
  archer: { cost: { wood: 12, iron: 1, food: 2 }, durationSeconds: 18 },
  heavy_cavalry: { cost: { wood: 15, iron: 20, food: 8, gold: 5 }, durationSeconds: 45 },
  siege_engine: { cost: { wood: 80, stone: 30, iron: 25, gold: 10 }, durationSeconds: 90 },
};
export const UNIT_MOVEMENT_SPEED: Readonly<Record<UnitType, number>> = {
  spearman: 4, archer: 4, heavy_cavalry: 6, siege_engine: 2,
};
export const PROVISIONAL_START_RESOURCES = {
  wood: 500, stone: 300, iron: 200, food: 300, gold: 100,
} as const;
