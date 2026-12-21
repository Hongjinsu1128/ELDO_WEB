// The only import path allowed for UI/Pixi/Runtime code. Rule modules stay internal.
export type {
  BattleResolvedEvent, Command, CommandReport, CommandResult, GameState, GameStore,
  VictoryState, LoadResult, SaveAdapter, SaveResult, StorageReadResult, StorageWriteResult,
} from "./api";
export type { FactionGameState, TerritoryState, VassalRelationState, ResourceTransportState } from "./storage";
export type { NewGameOptions } from "./newGame";
export type { BuildingType, UnitType, ResourceType, WorldTileState, ClimateZone } from "./types";

export { createGameStore, isValidGameState } from "./store";
export { exportGameState, importGameState } from "./storage";
export { createInitialState, PROVISIONAL_START_RESOURCES } from "./newGame";
export { loadGame, saveGame } from "./persistence";
export { checkHegemonyVictory } from "./victory";
export type { HegemonyVictoryEligibility } from "./victory";
export { BUILDING_DEFINITIONS, RESOURCE_DEFINITIONS, UNIT_DEFINITIONS } from "./constants";
export { calculateEconomyRates, calculateSettlementEconomyRates, RESOURCE_PRODUCTION_PER_LEVEL } from "./economy";
export { BUILDING_QUEUE_RULES, UNIT_QUEUE_RULES } from "./queues";
export {
  checkCoronationEligibility, CORONATION_RULES, countControlledRegions,
  checkGrandLordPromotionEligibility, performGrandLordPromotion, GRAND_LORD_PROMOTION_RULES,
} from "./kingdom";

export {
  AI_FACTION_RULES, RANK_GOVERNANCE_RULES, VASSAL_POLICY_RULES, calculateVassalAcceptanceScore, dispatchAILogistics, getVassalPolicy, getVassalState,
} from "./aiFactions";
export type { AIFactionEvent, TributePolicy, VassalState } from "./aiFactions";

export { setTerritoryOwner, getTileControlComponents } from "./tileTerritory";
export type { TileCoordinate } from "./tileTerritory";

export { findMarchPath } from "./pathfinding";
export type { TerrainMovementCosts } from "./pathfinding";

export {
  CHRONICLE_CATEGORIES, CHRONICLE_EVENT_CATEGORY, queryChronicle, describeChronicleEvent, formatChronicleTime,
} from "./chronicle";
export type { ChronicleCategory, ChronicleEvent, ChronicleEventType, ChronicleQuery } from "./chronicle";

export { projectSettlements, getSettlementProjection } from "./settlementModel";
export type { SettlementProjection } from "./settlementModel";

export { createCombatWorldFromGameState } from "./combatV2/worldAdapter";
export {
  deserializeCombatReplayRecord, verifyCombatReplayRecord, toCombatReportViewModel,
} from "./combatV2/consumers";
export type { CombatReplayRecord, CombatReportViewModel } from "./combatV2/consumers";

export { dispatchResourceTransport, tickResourceTransports, RESOURCE_TRANSPORT_RULES } from "./resourceTransport";

export { FAMILY_SPECIAL_UNITS, IMPERIAL_SPECIAL_UNITS, ALL_FAMILY_SPECIAL_UNITS, FAMILY_UNIT_BASE_STATS, validateFamilySpecialUnits, getFamilySpecialUnit, getFamilyRegionModifiers, getFamilyUnitModifierProduct } from "./balance/familyUnits";
export type { FamilyUnitBaseClass, FamilyRegion, FamilyUnitStats, FamilyUnitSpecialRule, FamilySpecialUnitDefinition } from "./balance/familyUnits";
export { AI_TEMPERAMENT_ENABLED, AI_TEMPERAMENT_RULES, getAiTemperament, getAiTemperaments, getAiTemperamentHooks, getTemperamentRoll } from "./aiTemperament";
export type { TemperamentValue, AiTemperament, AiTemperamentRegion, AiFactionSeed, AiTemperamentHooks } from "./aiTemperament";

export { FAMILY_SPECIAL_UNITS, IMPERIAL_SPECIAL_UNITS, ALL_FAMILY_SPECIAL_UNITS, FAMILY_UNIT_BASE_STATS, validateFamilySpecialUnits, getFamilySpecialUnit, getFamilyRegionModifiers, getFamilyUnitModifierProduct } from "./balance/familyUnits";
export type { FamilyUnitBaseClass, FamilyRegion, FamilyUnitStats, FamilyUnitSpecialRule, FamilySpecialUnitDefinition } from "./balance/familyUnits";
export { AI_TEMPERAMENT_ENABLED, AI_TEMPERAMENT_RULES, getAiTemperament, getAiTemperaments, getAiTemperamentHooks, getTemperamentRoll } from "./aiTemperament";
export type { TemperamentValue, AiTemperament, AiTemperamentRegion, AiFactionSeed, AiTemperamentHooks } from "./aiTemperament";
