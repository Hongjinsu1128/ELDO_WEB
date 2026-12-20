using UnityEngine;

namespace Eldoria
{
    /// <summary>
    /// Single editable source of truth for campaign economy and pacing.
    /// Create or edit the Resources asset; campaign systems read Current.
    /// </summary>
    [CreateAssetMenu(fileName = "PrototypeCampaignBalance", menuName = "Eldoria/Campaign Balance Settings")]
    public sealed class PrototypeCampaignBalanceSettings : ScriptableObject
    {
        private static PrototypeCampaignBalanceSettings current;
        public static PrototypeCampaignBalanceSettings Current
        {
            get
            {
                if (current == null)
                {
                    current = Resources.Load<PrototypeCampaignBalanceSettings>("PrototypeCampaignBalance");
                    if (current == null) current = CreateDefaults();
                }
                return current;
            }
            set { current = value != null ? value : CreateDefaults(); }
        }

        [Header("Frontier expansion")]
        public int frontierClaimWood = 10, frontierClaimFood = 5, frontierClaimGold = 5;

        [Header("AI recovery")]
        [Min(0)] public int postWarRecoveryWindow = 24;

        [Header("Vassal rank and diplomacy")]
        public int kingSettlementsRequired = 8, kingRegionsRequired = 2, kingPrestigeRequired = 1200;
        public int kingFamilyHeirloomsRequired = 5, kingImperialHeirloomsRequired = 2;
        public int grandLordSettlementsRequired = 3, grandLordPrestigeRequired = 300, grandLordFamilyHeirloomsRequired = 2;
        public int kingMaxVassals = 8, grandLordMaxVassals = 3;
        public float vassalPowerScorePerRatio = 25f, vassalPowerScoreCap = 75f;
        public float vassalWarPressureCap = 50f;
        public int kingVassalAcceptanceRankBonus = 45, grandLordVassalAcceptanceRankBonus = 15;
        public int vassalAdjacentBonus = 15, vassalSharedEnemyBonus = 15;
        public int vassalExistingOverlordHigherPrestigePenalty = 20, vassalExistingOverlordPenalty = 40;
        public int vassalAcceptanceThreshold = 100;
        public int vassalRebellionDiscontent = 90, vassalDisloyalDiscontent = 70, vassalRestlessDiscontent = 40;
        public int generousTributePercent = 10, standardTributePercent = 20, harshTributePercent = 35;
        public int generousDiscontentDelta = -2, standardDiscontentDelta = 0, harshDiscontentDelta = 3;
        public int weakOverlordPowerRatioPercentThreshold = 150, weakOverlordDiscontentIncrease = 4;
        public float generousStrikeDispatchRate = 0.40f, standardStrikeDispatchRate = 0.25f, harshStrikeDispatchRate = 0.10f;
        public float restlessStrikeRefusalChance = 0.30f, disloyalIndependenceCheckChance = 0.15f;
        public int loyalTributeMultiplierPercent = 100, restlessTributeMultiplierPercent = 75;

        [Header("Combat unit power")]
        public float combatSpearmanAttack = 35f, combatArcherAttack = 60f, combatCavalryAttack = 95f;
        public float combatRamAttack = 30f, combatCatapultAttack = 55f;
        public float combatSpearmanDefense = 58f, combatArcherDefense = 28f;
        public float combatCavalryDefense = 33f, combatRamDefense = 20f, combatCatapultDefense = 10f;
        public float combatRamAttackMultiplier = 0.60f;

        [Header("Combat terrain and matchup")]
        public float combatPlainsCavalryAttackMultiplier = 1.12f, combatHighlandCavalryAttackMultiplier = 0.88f;
        public float combatForestArcherAttackMultiplier = 1.10f;
        public float combatHighlandDefenseMultiplier = 1.12f, combatSnowDefenseMultiplier = 1.10f;
        public float combatGarrisonArcherDefenseMultiplier = 1.15f;
        public float combatCavalryShareDefault = 0.33f, combatInfantryShareDefault = 0.34f;
        public float combatSpearmanVsCavalryMultiplier = 1.35f;
        public float combatArcherVsInfantryMultiplier = 1.30f, combatArcherVsOtherMultiplier = 1.25f;
        public float combatCavalryVsOtherMultiplierA = 1.35f, combatCavalryVsOtherMultiplierB = 1.50f;
        public float combatCatapultVsInfantryMultiplier = 1.20f;

        [Header("Combat loss and siege")]
        public float combatRaidLossCap = 0.65f, combatRaidBaseLoss = 0.25f;
        public float combatRaidMinimumPowerRatio = 0.40f, combatRaidMaximumPowerRatio = 2.20f;
        public float combatSkirmishMinimumLossCap = 0.40f, combatSkirmishMaximumLossCap = 0.50f;
        public float combatSkirmishDefaultLossCap = 0.45f, combatSkirmishMaximumPowerRatio = 2.50f;
        public float combatSkirmishMinimumPowerRatio = 0.40f;
        public float combatAssaultMaximumLoss = 0.95f, combatAssaultBaseLoss = 0.45f;
        public float combatWallDefensePerLevel = 0.04f;
        public float combatWallDamageDivisor = 4f, combatBuildingDamageDivisor = 5f;
        public float combatSkirmishMinimumLoyaltyDamage = 3f, combatSkirmishLoyaltyBaseDamage = 10f;
        public float combatSkirmishBuildingLoyaltyMultiplier = 4f;
        public int combatAssaultLoyaltyBaseDamage = 20, combatAssaultSurvivorLoyaltyMultiplier = 15;
        public int combatBuildingLoyaltyMultiplier = 5;
        public int combatLossRoundingScale = 1000;

        [Header("AI military and recovery")]
        public int aiStartingSpearmenBase = 6, aiStartingSpearmenVariation = 4, aiStartingSpearmenStep = 2;
        public int aiStartingArchersBase = 4, aiStartingArchersVariation = 3, aiStartingArchersStep = 2;
        public int aiWartimeMilitaryBase = 24, aiWartimeMilitaryPerSettlement = 12;
        public int aiWartimeMilitaryMinimum = 36, aiWartimeMilitaryMaximum = 120;
        public int aiWarFoodReserve = 100;
        public float aiArcherSupportRatio = 0.60f, aiDoctrineArcherRatio = 0.85f;
        public float aiDoctrineCavalrySpearmanDivisor = 3f, aiCavalrySupportSpearmanDivisor = 5f;
        public int aiDoctrineMinimumCavalry = 3, aiSupportMinimumCavalry = 2;
        public int aiDoctrineMinimumSpearmen = 16, aiDoctrineSpearmenPerSettlement = 12;
        public int aiMinimumSiegeEngine = 1, aiRamSettlementsDivisor = 3, aiCatapultSettlementsDivisor = 5;
        public int aiMinimumFoodProductionReserve = 2;

        [Header("AI war declaration and target scoring")]
        public int aiWarMinimumMilitaryStrength = 24;
        public int aiWarFoodReserveBase = 80, aiWarFoodReservePerSettlement = 18;
        public int aiWarFoodReserveMinimum = 100, aiWarFoodReserveMaximum = 520;
        public float aiWarDeclarationRatioAggressive = 1.28f, aiWarDeclarationRatioCautious = 1.58f;
        public float aiWarBorderTileScore = 3.5f, aiWarCapitalTargetValue = 16f;
        public float aiWarSettlementTierValue = 2.8f, aiWarPopulationValuePerThousand = 0.8f;
        public float aiWarProsperityValue = 1.2f, aiWarDevelopmentLevelValue = 0.7f;
        public float aiWarSettlementPresenceValue = 1.2f, aiWarTargetSupplyDivisor = 35f;
        public float aiWarTargetSupplyScoreCap = 8f, aiWarPowerRatioScore = 24f;
        public float aiWarPowerScoreMinimum = -20f, aiWarPowerScoreMaximum = 28f;
        public float aiWarPositiveRelationPenalty = 0.42f, aiWarNegativeRelationBonus = 0.18f;
        public int aiWarBorderExpansionSoftLimit = 8;
        public float aiWarBorderExpansionPenalty = 0.65f, aiWarPlayerTargetPenalty = 2.5f;

        [Header("Settlement growth and prosperity")]
        public int settlementGrowthTierMultiplier = 2, settlementGrowthNeighborSupportMultiplier = 3;
        public int settlementGrowthPlainsBonus = 3, settlementGrowthForestBonus = 2, settlementGrowthHighlandBonus = 1;
        public int settlementGrowthMinimum = 1, settlementLowProsperityThreshold = 25;
        public int settlementLowProsperityGrowthDivisor = 2;
        public int settlementProsperitySupportThreshold = 2, settlementProsperitySupportDelta = 1;
        public int settlementProsperityNoSupportDelta = -1, settlementProsperityMaximum = 100;
        public int settlementDevelopmentBase = 1, settlementDevelopmentProsperityDivisor = 35;
        public int settlementDevelopmentMinimum = 1, settlementDevelopmentMaximum = 5;
        public int capitalMinimumPopulation = 15000, capitalMinimumProsperity = 60, capitalMinimumDevelopment = 3;
        public int tierTwoStartingPopulation = 2800, hamletStartingPopulation = 420;
        public int capitalStartingSpearmen = 5, capitalStartingArchers = 0, ordinaryTileStartingSpearmen = 0;
        public int capitalMinimumWallLevel = 2, capitalMinimumBuildingLevel = 2;
        public int startingSettlementPopulation = 420, startingSettlementProsperity = 50;
        public int startingSettlementTier = 1, startingSettlementDevelopment = 1;
        public int settlementStartingSpearmen = 6, settlementStartingArchers = 3;
        public int generatedCapitalProsperity = 72, generatedCapitalDevelopment = 4;
        public int generatedTownTier = 2, generatedTownPopulation = 2800;
        public int generatedTownDevelopment = 2, generatedTownSpearmen = 6, generatedTownArchers = 3;
        public int generatedTownProsperity = 58;
        public int generatedTownWallLevel = 1, generatedTownBuildingLevel = 1;
        public int generatedOuterSettlementSpearmen = 2, generatedOuterSettlementArchers = 1;
        public int neutralSettlementTier = 1, neutralSettlementPopulation = 420;
        public int neutralSettlementProsperity = 50, neutralSettlementDevelopment = 1;
        public int neutralVillageProsperity = 46;
        public int hamletToTownPopulation = 900, townToCityPopulation = 4500;
        public int capitalToMetropolisPopulation = 18000;
        public int successorCapitalMinimumProsperity = 72, successorCapitalMinimumDevelopment = 4;
        public int successorCapitalMinimumSpearmen = 12, successorCapitalMinimumArchers = 6;
        public int newSettlementMinimumSpearmen = 6, newSettlementMinimumArchers = 3;
        public int newSettlementMinimumWallLevel = 1, newSettlementMinimumBuildingLevel = 1;
        public int settlementSiteMaturityTierWeight = 8, settlementSiteMaturityDevelopmentWeight = 25;
        public int settlementSitePopulationDivisor = 100, settlementSitePopulationCap = 150;
        public int settlementSiteQueueOrderPenalty = 15, settlementSiteQueuedLevelPenalty = 12;

        [Header("Diplomacy and treaties")]
        public int allianceDurationHours = 36, otherTreatyDurationHours = 24;
        public int treatyBaseAcceptanceScore = 20, treatyPrestigeDivisor = 20;
        public int treatyPrestigeBonusMinimum = -10, treatyPrestigeBonusMaximum = 10, treatySharedEnemyAcceptanceBonus = 20;
        public int nonAggressionAcceptanceThreshold = 30, tradePactAcceptanceThreshold = 45, allianceAcceptanceThreshold = 65;
        public int rejectedTreatyRelationPenalty = 3, formedTreatyRelationBonus = 10, brokenTreatyRelationPenalty = 30;
        public int expiredTreatyRelationPenalty = 5, sovereignRelationBonus = 5;
        public int wartimeRelationDriftInterval = 6, adjacentRelationDriftInterval = 6, distantRelationDriftInterval = 24;
        public int wartimeRelationDrift = -2, adjacentRelationDrift = 1, distantRelationDrift = -1;
        public int independenceRelationBonus = 10;
        public int whitePeaceRelationImpact = 8, costlyPeaceBaseImpact = 18, costlyPeacePerBattleImpact = 2, costlyPeaceMaximumImpact = 40;
        public int aiAllianceThresholdMartial = 36, aiAllianceThresholdNormal = 42;
        public int aiTradeThresholdMercantile = 20, aiTradeThresholdMartial = 32, aiTradeThresholdNormal = 25;
        public int aiNonAggressionThresholdMartial = 20, aiNonAggressionThresholdNormal = 15;
        public int tradeIncomePerPact = 2;

        [Header("Starting campaign resources")]
        public int startingWood = 100, startingStone = 80, startingIron = 50, startingFood = 1000, startingGold = 100;

        [Header("AI abstract production and economic reserves")]
        public int aiFoodBaseYieldPerLand = 8, aiFoodYieldPerFarm = 6;
        public int aiWoodBaseYieldPerLand = 1, aiWoodYieldPerLumberyard = 2;
        public int aiStoneBaseYieldPerLand = 1, aiStoneYieldPerQuarry = 1;
        public int aiIronBaseYieldPerLand = 1, aiIronYieldPerMine = 1;
        // Retained for old balance-asset compatibility; market and land no longer generate gold.
        public int aiGoldBaseYieldPerLand = 0, aiGoldYieldPerMarket = 0;
        public int aiFoodEconomicReserve = 220, aiWoodEconomicReserve = 150, aiStoneEconomicReserve = 120;
        public int aiIronEconomicReserve = 90, aiGoldEconomicReserve = 150;
        public int aiAgrarianFoodReserve = 260, aiMercantileGoldReserve = 190;
        public int aiIndustrialIronReserve = 120, aiMartialIronReserve = 100;
        public int aiDefenseWallWoodReserve = 80, aiDefenseWallStoneReserve = 70;
        public int aiDefenseWallIronReserve = 35, aiDefenseWallGoldReserve = 60;
        public int aiDefenseWorksWoodReserve = 90, aiDefenseWorksStoneReserve = 65;
        public int aiMaterialWoodReserve = 120, aiMaterialWoodRecoveryOutput = 3;
        public int aiMaterialStoneReserve = 90, aiMaterialStoneRecoveryOutput = 2;
        public int aiMaterialIronReserve = 60, aiMaterialIronRecoveryOutput = 2;
        // Legacy serialized reserve values; AI no longer treats gold as facility production.
        public int aiMaterialGoldReserve = 100, aiMaterialGoldRecoveryOutput = 2;
        public int aiFoodTreasuryReserve = 220;
        public int aiFoodEmergencyThreshold = 90;
        public int aiMilitaryTargetAgrarian = 84, aiMilitaryTargetIndustrial = 96, aiMilitaryTargetMartial = 108;
        public int aiExpansionTargetAgrarian = 2, aiExpansionTargetMercantile = 4, aiExpansionTargetOther = 3;
        public int aiVassalGenerousPolicyThreshold = 40, aiVassalStandardPolicyThreshold = 15;
        public float aiVassalWarPressure = 25f;
        public int aiSettlementFoundingPrestigeReward = 12, campaignMarketCompletionPrestigeReward = 20;
        public int aiDefenseInvestmentReserveWood = 150, aiDefenseInvestmentReserveStone = 120;
        public int aiDefenseInvestmentReserveIron = 90, aiDefenseInvestmentReserveGold = 150;
        public int aiLegacyFacilityLevelTarget = 2;
        public int aiInfantryStrengthWeight = 1, aiCavalryStrengthWeight = 2, aiRamStrengthWeight = 2, aiCatapultStrengthWeight = 3;
        public int aiInfantryFoodUpkeep = 1, aiCavalryFoodUpkeep = 2, aiRamFoodUpkeep = 2, aiCatapultFoodUpkeep = 3;
        public int aiExpansionCooldownBaseHours = 4, aiExpansionCooldownVariationHours = 4;
        public int aiProductionLandDivisor = 6;
        public float aiMaximumLootShare = 0.25f;

        [Header("War exhaustion and political submission")]
        public int aiWarSubmissionScoreThreshold = 35, aiWarPeaceBorderTransferScoreThreshold = 20;
        public int aiWarProlongedPeaceDuration = 72;
        public int aiWarStalemateFewBattlesLimit = 48, aiWarStalemateMediumBattlesLimit = 40;
        public int aiWarStalemateManyBattlesLimit = 32;
        public int aiWarStalemateMediumBattleThreshold = 3, aiWarStalemateManyBattleThreshold = 6;
        public int aiWarPlayerRelationDeclarationThreshold = 35;
        public float aiWarAggressionDeclarationThreshold = 0.82f;
        public float aiWarAggressionBase = 0.35f, aiWarAggressionSpread = 0.65f;
        public int aiArmyRetreatMinimumPower = 40, aiArmyRetreatPowerRatioPercent = 38;
        public int aiArmySiegePreparedWallLevel = 4, aiArmySiegePreparedPowerRatioPercent = 125;
        public int aiArmyRetreatCooldownOutmatched = 3, aiArmyRetreatCooldownUnprepared = 4;
        public int aiDefeatedVassalHighWarScore = 75, aiDefeatedVassalMediumWarScore = 55;
        public int aiDefeatedVassalHighDiscontent = 10, aiDefeatedVassalMediumDiscontent = 18;
        public int aiDefeatedVassalLowDiscontent = 28;
        public int campaignSettlementCapturePrestigeReward = 12, campaignBattleVictoryWarScore = 10;
        public int aiTargetDistanceWeight = 20, aiTargetSettlementValue = 4;
        public int aiTargetTierWeight = 2, aiTargetCapitalValue = 12;
        public int aiRetreatWallProtectionWeight = 3, aiRetreatBuildingProtectionWeight = 2;
        public int aiRetreatTierProtectionWeight = 4, aiRetreatCapitalProtectionValue = 12;
        public int aiRetreatSettlementProtectionValue = 3, aiRetreatDistanceWeight = 4;
        public int aiPostBattleRecoveryBase = 2, aiPostBattleCasualtyRecoveryMultiplier = 4;
        public int aiPostBattleSiegeRecoveryHours = 1, aiPostBattleRecoveryMinimum = 2, aiPostBattleRecoveryMaximum = 7;
        public int aiSiegeRamWallDamage = 1, aiSiegeCatapultWallDamagePerUnit = 1;
        public int aiSiegeCatapultWallDamageCap = 2, aiSiegeWallDamageMaximum = 3;
        public int aiSiegeBuildingDamageBase = 1, aiSiegeBuildingDamageCatapultsPerLevel = 3;
        public int aiSiegeBuildingDamageMinimum = 1, aiSiegeBuildingDamageMaximum = 2;
        public int aiRealmTargetCapitalValue = 24, aiRealmTargetTierWeight = 4;
        public int aiRealmTargetProsperityDivisor = 10, aiRealmTargetProsperityCap = 10;
        public int aiRealmTargetDevelopmentWeight = 2, aiRealmTargetGarrisonWeight = 2;
        public int aiRealmTargetWallWeight = 7, aiRealmTargetBuildingWeight = 4;
        public int aiRealmTargetLoyaltyDivisor = 20, aiRealmTargetApproachWeight = 3;
        public int aiRealmTargetDistanceWeight = 12, aiRealmTargetSiegeWallLevel = 4;
        public int aiRealmTargetSiegePenalty = 18;
        public int aiPlayerBattleEngagementDistance = 2;
        public int aiCaptureWarScoreBase = 8, aiCaptureWarScoreTierWeight = 2;
        public int aiCaptureWarScoreCapitalBonus = 10, aiCaptureWarScoreSettlementBonus = 2;
        public int garrisonCapacityTier1Base = 12, garrisonCapacityTier2Base = 30;
        public int garrisonCapacityTier3Base = 60, garrisonCapacityTier4Base = 100;
        public int garrisonCapacityPopulationDivisor = 1500;
        public int garrisonCapacityPopulationBonusCap = 12, garrisonCapacityCapitalPopulationBonusCap = 20;
        public int garrisonCapacityProsperityDivisor = 25, garrisonCapacityProsperityBonusCap = 4;
        public int garrisonCapacityDevelopmentBonusPerLevel = 2, garrisonCapacityMilitaryWorksBonusCap = 10;
        public int garrisonCapacityTier1HardCap = 24, garrisonCapacityTier2HardCap = 48;
        public int garrisonCapacityTier3HardCap = 90, garrisonCapacityTier4HardCap = 140;
        public float garrisonArcherMilitaryStrengthWeight = 1.2f;
        public int fortificationWallRatingPerLevel = 3, fortificationBuildingRatingPerLevel = 4;
        public int aiFrontierFoodLowOutputThreshold = 8, aiFrontierFoodHighOutputThreshold = 16;
        public int aiFrontierWoodLowOutputThreshold = 6, aiFrontierWoodHighOutputThreshold = 12;
        public int aiFrontierStoneLowOutputThreshold = 4, aiFrontierStoneHighOutputThreshold = 8;
        public int aiFrontierIronLowOutputThreshold = 4, aiFrontierIronHighOutputThreshold = 8;
        public int aiFrontierGoldLowOutputThreshold = 4, aiFrontierGoldHighOutputThreshold = 8;
        public int aiFrontierLowOutputWeight = 4, aiFrontierMediumOutputWeight = 2, aiFrontierNormalOutputWeight = 1;
        public int aiFrontierFoodYieldLowland = 1, aiFrontierWoodYieldForest = 2;
        public int aiFrontierStoneYieldHighland = 2, aiFrontierStoneYieldSnow = 1;
        public int aiFrontierIronYieldHighland = 1, aiFrontierIronYieldSnow = 2;
        public int aiFrontierNeighborBonus = 10, aiFrontierSettlementBonus = 300;
        public int aiFrontierSettlementGoldWeight = 2, aiFrontierHeirloomBonus = 150;
        public int aiFoodProductionTarget = 12, aiWoodProductionTarget = 8;
        public int aiStoneProductionTarget = 5, aiIronProductionTarget = 5, aiGoldProductionTarget = 0;
        public int aiEconomicNeedProductionWeight = 4, aiEconomicNeedReserveDivisor = 10;
        public int aiFacilityFoodPriorityWeight = 2, aiFacilityWoodPriorityWeight = 2;
        public int aiFacilityStonePriorityWeight = 1, aiFacilityIronPriorityWeight = 1;
        public int aiFacilityGoldPriorityWeight = 0, aiFacilityPasturePriorityWeight = 1;
        public int garrisonSpearmenHourlyFoodUpkeep = 1, garrisonArchersHourlyFoodUpkeep = 1;
        public int facilityFarmHourlyYield = 2, facilityPastureHourlyYield = 1;
        public int facilityLumberyardHourlyYield = 2, facilityQuarryHourlyYield = 1;
        public int facilityMineHourlyYield = 1;
        // Retained as a serialized compatibility field; market production is exchange-only.
        public int facilityMarketHourlyYield = 0;
        [Header("Gold income and market exchange")]
        [Min(1)] public int goldIncomePopulationPerUnit = 1000;
        [Min(0)] public int goldIncomePerLordCastleLevel = 3;
        [Min(1)] public int marketGoldPerLot = 10;
        [Min(0)] public int marketWoodPerLot = 15, marketStonePerLot = 12;
        [Min(0)] public int marketIronPerLot = 8, marketFoodPerLot = 30;
        [Min(1)] public int marketLotsPerLevel = 5;
        public int aiGarrisonPlacementUnitPenalty = 4, aiGarrisonPlacementTierBonusWeight = 2;
        public int aiDefensePriorityHostileEdgeWeight = 100, aiDefensePriorityHostileFactionWeight = 24;
        public int aiDefensePriorityCapitalBase = 80, aiDefensePriorityCapitalGapWeight = 8;
        public int aiDefensePriorityChokeBonus = 120, aiDefensePrioritySettlementTierWeight = 4;
        // aiFacilitySiteSpecializationBonus is retained for old balance assets; terrain affinity is retired.
        public int aiFacilitySiteSpecializationBonus = 100, aiFacilitySiteTierWeight = 5;
        public int aiFacilitySiteProsperityWeight = 1, aiFacilitySiteLevelPenalty = 12;
        public int aiDefenseSiteTierWeight = 12, aiDefenseSiteProsperityDivisor = 5;
        public int aiDefenseSiteLevelPenalty = 18;
        public int aiFrontierClaimNeighborWeight = 100, aiFrontierClaimTerrainWeight = 10;
        public int aiFrontierClaimLowlandTerrainScore = 4, aiFrontierClaimForestTerrainScore = 2;
        public int aiFrontierClaimHighlandTerrainScore = 0, aiFrontierClaimSnowTerrainScore = -3;
        public int aiFrontierClaimSettlementBonus = 300, aiFrontierClaimHeirloomBonus = 150;
        public int aiSettlementSiteNeighborWeight = 100, aiSettlementSiteTerrainWeight = 10;
        public int aiSettlementSiteLowlandTerrainScore = 4, aiSettlementSiteForestTerrainScore = 3;
        public int aiSettlementSiteHighlandTerrainScore = 1, aiSettlementSiteSnowTerrainScore = -2;
        // Legacy terrain-specialization thresholds are retained only for serialized asset compatibility.
        public int aiSpecializationHighlandTerrainThreshold = 4, aiSpecializationForestTerrainThreshold = 3;
        public int aiSpecializationLowlandTerrainThreshold = 4, aiSpecializationSnowTerrainThreshold = 2;
        public int frontierClaimStartingSpearmen = 1, frontierClaimStartingArchers = 0;
        public int aiVassalDispatchMinimumMilitaryStrength = 18;
        public float aiVassalDispatchMaximumPolicyShare = 0.32f;
        public int aiVassalDispatchDisloyalThreshold = 70, aiVassalDispatchRestlessThreshold = 45;
        public int aiVassalDispatchLoyalThreshold = 20;
        public float aiVassalDispatchDisloyalFactor = 0.50f, aiVassalDispatchRestlessFactor = 0.75f;
        public float aiVassalDispatchLoyalFactor = 1f, aiVassalDispatchNeutralFactor = 0.90f;
        public int aiVassalDispatchReservePerSettlement = 8;
        public int aiVassalDispatchFoodReserveBase = 30, aiVassalDispatchFoodReservePerSettlement = 12;
        public int aiVassalDispatchFoodReserveMinimum = 30, aiVassalDispatchFoodReserveMaximum = 180;
        public int aiVassalDispatchTroopsPerFood = 8, aiVassalDispatchFoodCostDivisor = 8;
        public int aiVassalDispatchCasualtyDiscontentDivisor = 12;
        public int aiVassalDispatchCasualtyMinimumDiscontent = 1;
        public int aiTerrainForestMovementCost = 2, aiTerrainHighlandMovementCost = 4;
        public int aiTerrainSnowMovementCost = 5, aiTerrainDefaultMovementCost = 1;

        [Header("Realm influence and vassal stability")]
        public int politicalInfluencePerSettlement = 100, politicalInfluencePerRegion = 35;
        public int politicalInfluencePrestigeDivisor = 5, politicalInfluencePerVassal = 75;
        public int kingPoliticalInfluenceBonus = 500, grandLordPoliticalInfluenceBonus = 180;
        public int vassalGenerousPolicyDiscontentThreshold = 55, vassalStandardPolicyDiscontentThreshold = 20;
        public float vassalPeacefulReleasePowerRatioThreshold = 0.80f;
        public float vassalPeacefulReleaseInfluenceRatioThreshold = 1.15f;
        public int vassalPeacefulReleaseDiscontentThreshold = 85;

        [Header("Construction")]
        [Min(1)] [Tooltip("Campaign hours required for normal facility construction. At the default 60 real seconds per campaign hour, 1 = about 1 minute.")]
        public int constructionWorkHours = 1;
        [Min(1)] public int constructionLevel2WorkHours = 2;
        [Min(1)] public int constructionLevel3WorkHours = 5;
        [Min(1)] public int constructionLevel4WorkHours = 10;
        [Min(1)] public int constructionLevel5WorkHours = 20;

        [Header("Facility costs")]
        public int farmWood = 20, farmGold = 15;
        public int lumberyardWood = 30, lumberyardGold = 25;
        public int quarryWood = 25, quarryGold = 25;
        public int mineWood = 35, mineStone = 15, mineGold = 30;
        public int marketWood = 25, marketStone = 25, marketGold = 35;
        public int pastureWood = 30, pastureStone = 15, pastureGold = 25;

        [Header("Military and realm buildings")]
        public int barracksWood = 35, barracksStone = 15, barracksGold = 25;
        public int cavalryStableWood = 45, cavalryStableStone = 15, cavalryStableGold = 35;
        public int workshopWood = 50, workshopStone = 25, workshopIron = 10, workshopGold = 40;
        public int smithyWood = 35, smithyStone = 20, smithyIron = 20, smithyGold = 35;
        public int lordCastleWood = 80, lordCastleStone = 60, lordCastleIron = 20, lordCastleGold = 70;
        [Min(0)] public int smithyCombatBonusPerLevel = 5;
        [Min(0)] public int lordCastleConstructionSpeedPerLevel = 10;
        [Range(0, 90)] public int lordCastleConstructionSpeedMaximum = 40;

        [Header("Field army recruitment")]
        public int spearmenWood = 10, spearmenIron = 5, spearmenFood = 30, spearmenGold = 15, spearmenAmount = 5;
        public int archersWood = 15, archersIron = 3, archersFood = 30, archersGold = 15, archersAmount = 5;
        public int cavalryWood = 10, cavalryIron = 15, cavalryFood = 50, cavalryGold = 35, cavalryAmount = 2;
        public int ramWood = 30, ramIron = 10, ramFood = 30, ramGold = 25, ramAmount = 1;
        public int catapultWood = 40, catapultIron = 15, catapultFood = 40, catapultGold = 35, catapultAmount = 1;

        [Header("Settlement garrison recruitment")]
        public int garrisonSpearmenFood = 20, garrisonSpearmenIron = 6, garrisonSpearmenGold = 14, garrisonSpearmenAmount = 4;
        public int garrisonArchersFood = 24, garrisonArchersIron = 9, garrisonArchersGold = 18, garrisonArchersAmount = 3;

        [Header("Settlement projects")]
        public int settlementProjectWood = 30, settlementProjectStone = 15, settlementProjectGold = 20;

        [Header("Walls and defenses")]
        public int wallWoodBase = 18, wallWoodPerLevel = 12, wallStoneBase = 22, wallStonePerLevel = 14;
        public int wallIronBase = 2, wallIronPerLevel = 2;
        public int defenseWoodBase = 24, defenseWoodPerLevel = 15, defenseStoneBase = 14, defenseStonePerLevel = 10;
        public int defenseIronBase = 5, defenseIronPerLevel = 4;
        public int fortificationGoldBase = 12, fortificationGoldPerLevel = 10;

        public static PrototypeCampaignBalanceSettings CreateDefaults()
        {
            return CreateInstance<PrototypeCampaignBalanceSettings>();
        }
    }
}
