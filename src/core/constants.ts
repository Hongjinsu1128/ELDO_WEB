import { FAMILY_SPECIAL_UNITS } from "./balance/familyUnits.js";
import { BASE_UNIT_ARCHETYPES } from "./balance/unitArchetypes.js";
import type {
  BuildingDefinition,
  BuildingType,
  HouseLegacyDefinition,
  HouseLegacyId,
  ResourceDefinition,
  ResourceType,
  UnitDefinition,
  UnitType,
} from "./types";

export const RESOURCE_DEFINITIONS: Record<ResourceType, ResourceDefinition> = {
  wood: { id: "wood", name: "목재", description: "건물 건설 및 일부 병종·공성 병기 제작" },
  stone: { id: "stone", name: "석재", description: "방어 시설과 거점 요새화" },
  iron: { id: "iron", name: "철광", description: "중장비 병력과 고급 병기 제작" },
  food: { id: "food", name: "식량", description: "인구 성장 및 병력 유지비" },
  gold: { id: "gold", name: "금화", description: "교역, 특수 병종, 황실 의식 및 통치 비용" },
};

export const BUILDING_DEFINITIONS: Record<BuildingType, BuildingDefinition> = {
  lumber_mill: { id: "lumber_mill", name: "벌목장", category: "resource", produces: "wood" },
  quarry: { id: "quarry", name: "채석장", category: "resource", produces: "stone" },
  iron_mine: { id: "iron_mine", name: "철광산", category: "resource", produces: "iron" },
  farm: { id: "farm", name: "농장", category: "resource", produces: "food" },
  trading_post: { id: "trading_post", name: "교역소", category: "resource", produces: "gold" },
  warehouse: { id: "warehouse", name: "창고", category: "resource" },
  granary: { id: "granary", name: "곡물 저장고", category: "resource" },
  barracks: { id: "barracks", name: "병영", category: "military" },
  stable: { id: "stable", name: "마구간", category: "military" },
  siege_workshop: { id: "siege_workshop", name: "공성공방", category: "military" },
  wall: { id: "wall", name: "성벽", category: "defense" },
  legacy_hall: { id: "legacy_hall", name: "유산 전당", category: "legacy" },
};

const UNIT_DISPLAY_NAMES: Readonly<Record<UnitType, string>> = {
  spearman: "창병", archer: "궁수", cavalry: "기병", ram: "공성추", catapult: "투석기",
};
export const UNIT_DEFINITIONS: Record<UnitType, UnitDefinition> = Object.fromEntries(
  Object.entries(BASE_UNIT_ARCHETYPES).map(([unitId, unit]) => [unitId, {
    id: unit.id, name: UNIT_DISPLAY_NAMES[unit.id], role: unit.role,
    counters: [...unit.counters], movementSpeed: unit.stats.speed,
  }]),
) as Record<UnitType, UnitDefinition>;

/**
 * The setting establishes 18 houses but does not yet name them or assign each
 * house to a climate zone. Stable IDs are provided without inventing lore.
 */
const HOUSE_LEGACY_IDS = Array.from(
  { length: 18 },
  (_, index) => `house_${String(index + 1).padStart(2, "0")}` as HouseLegacyId,
);

export const HOUSE_LEGACY_DEFINITIONS: HouseLegacyDefinition[] = HOUSE_LEGACY_IDS.map(
  (id, index) => ({
    id,
    name: FAMILY_SPECIAL_UNITS[index]?.familyName ?? `미정 가문 ${String(index + 1).padStart(2, "0")}`,
    climateZone: ["north", "south", "west", "east"].includes(FAMILY_SPECIAL_UNITS[index]?.region ?? "")
      ? FAMILY_SPECIAL_UNITS[index].region as import("./types").ClimateZone : null,
    specialUnitId: `house_special_${String(index + 1).padStart(2, "0")}`,
  }),
);

export const HOUSE_LEGACY_COUNT = 18;
export const RESOURCE_TYPE_LIST = Object.keys(RESOURCE_DEFINITIONS) as ResourceType[];
export const BUILDING_TYPE_LIST = Object.keys(BUILDING_DEFINITIONS) as BuildingType[];
export const UNIT_TYPE_LIST = Object.keys(UNIT_DEFINITIONS) as UnitType[];
