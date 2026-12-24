/** Core domain types for ELDORIA. Keep this module free of UI/runtime dependencies. */

export const RESOURCE_TYPES = ["wood", "stone", "iron", "food", "gold"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export type ResourceAmounts = Record<ResourceType, number>;

export const CLIMATE_ZONES = ["north", "south", "west", "east"] as const;
export type ClimateZone = (typeof CLIMATE_ZONES)[number];

export type BuildingType =
  | "lumber_mill"
  | "quarry"
  | "iron_mine"
  | "farm"
  | "trading_post"
  | "warehouse"
  | "granary"
  | "barracks"
  | "stable"
  | "siege_workshop"
  | "wall"
  | "legacy_hall";

export type UnitType = "spearman" | "archer" | "cavalry" | "ram" | "catapult";

export interface ResourceDefinition {
  id: ResourceType;
  name: string;
  description: string;
}

export interface BuildingDefinition {
  id: BuildingType;
  name: string;
  category: "resource" | "military" | "defense" | "legacy";
  produces?: ResourceType;
}

export interface UnitDefinition {
  id: UnitType;
  name: string;
  role: "infantry" | "ranged" | "cavalry" | "siege";
  counters?: UnitType[];
  movementSpeed?: number;
}

export type HouseLegacyId = `house_${string}`;

export interface HouseLegacyDefinition {
  id: HouseLegacyId;
  /** Canonical display name is pending setting-book house names. */
  name: string;
  climateZone: ClimateZone | null;
  specialUnitId: string;
}

export type ImperialRelicEffectType =
  | "resource_production"
  | "unit_attack"
  | "unit_defense"
  | "march_speed"
  | "plunder_capacity"
  | "food_upkeep_reduction"
  | "gold_upkeep_reduction"
  | "siege_damage"
  | "legacy_unit_capacity";

export interface ImperialRelicEffect {
  type: ImperialRelicEffectType;
  /** Absolute or percentage value as defined by the effect's balancing convention. */
  value: number;
}

export interface ImperialLegacyDefinition {
  id: string;
  name: string;
  regionId: string;
  specialUnitId: string;
  relic: {
    id: string;
    name: string;
    effects: ImperialRelicEffect[];
  };
}

export interface LegacyProgress {
  /** House legacy mastery/elite level, keyed by house legacy ID. */
  houseLegacyLevels: Partial<Record<HouseLegacyId, number>>;
  /** Captured imperial legacy IDs. */
  imperialLegacyIds: string[];
}

export interface FactionResources extends ResourceAmounts {}

/** Serializable tile-level control state. Terrain and climate are regenerated from worldSeed. */
export interface WorldTileState {
  x: number;
  y: number;
  climateZone: ClimateZone;
  terrain: "snowfield" | "tundra" | "coast" | "jungle" | "forest" | "highland" | "desert" | "volcanic" | "grassland" | "mountain" | "snow_mountain" | "desert_mountain" | "ocean" | "shallow_water" | "rocky_shore" | "river" | "wasteland";
  /** null means no faction currently controls this tile. */
  ownerFactionId: string | null;
}
