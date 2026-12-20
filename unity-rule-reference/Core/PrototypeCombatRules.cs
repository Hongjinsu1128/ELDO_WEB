using System;
using Eldoria;

namespace Eldoria.WorldPrototype
{
    public struct PrototypeCombatResult
    {
        public string winner;
        public float attackerLoss, defenderLoss;
        public int wallReduction, buildingDamage, loyaltyDelta;
        public bool captured;
    }

    /// <summary>Pure campaign combat rules. Balance values remain specification-owned.</summary>
    public static class PrototypeCombatRules
    {
        public static PrototypeCombatResult Resolve(string command, PrototypeForce atk, PrototypeForce def,
            int wallLevel, int buildingLevel, int loyalty, string terrain = "plains",
            bool isDefenderGarrison = false, float skirmishCapRatio = -1f,
            int attackerSmithyLevel = 0, int defenderSmithyLevel = 0)
        {
            PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
            if (atk == null) atk = new PrototypeForce();
            if (def == null) def = new PrototypeForce();

            // Combat consumes immutable, non-negative snapshots. Invalid saved unit
            // counts cannot create negative power or mutate the caller's force data.
            int atkSpearman = SafeUnitCount(atk.spearman);
            int atkArcher = SafeUnitCount(atk.archer);
            int atkCavalry = SafeUnitCount(atk.cavalry);
            int atkRam = SafeUnitCount(atk.ram);
            int atkCatapult = SafeUnitCount(atk.catapult);
            int defSpearman = SafeUnitCount(def.spearman);
            int defArcher = SafeUnitCount(def.archer);
            int defCavalry = SafeUnitCount(def.cavalry);
            int defRam = SafeUnitCount(def.ram);
            int defCatapult = SafeUnitCount(def.catapult);

            float cavAtkMod = terrain == "plains" ? balance.combatPlainsCavalryAttackMultiplier : terrain == "highland" ? balance.combatHighlandCavalryAttackMultiplier : 1f;
            float archerAtkMod = terrain == "forest" ? balance.combatForestArcherAttackMultiplier : 1f;
            float terrainDefenseMod = terrain == "highland" ? balance.combatHighlandDefenseMultiplier : terrain == "snow" ? balance.combatSnowDefenseMultiplier : 1f;
            float total = (float)((long)defSpearman + defArcher + defCavalry + defRam + defCatapult);
            float cavShare = total > 0f ? defCavalry / total : balance.combatCavalryShareDefault;
            float infShare = total > 0f ? defSpearman / total : balance.combatInfantryShareDefault;
            float otherShare = PrototypeMathf.Max(0f, 1f - cavShare - infShare);
            float atkPower =
                atkSpearman * balance.combatSpearmanAttack * (cavShare * balance.combatSpearmanVsCavalryMultiplier + (1f - cavShare)) +
                atkArcher * balance.combatArcherAttack * archerAtkMod * (infShare * balance.combatArcherVsInfantryMultiplier + otherShare * balance.combatArcherVsOtherMultiplier + cavShare) +
                atkCavalry * balance.combatCavalryAttack * cavAtkMod * ((otherShare * balance.combatCavalryVsOtherMultiplierA) + (otherShare * balance.combatCavalryVsOtherMultiplierB) + cavShare + infShare) +
                atkRam * balance.combatRamAttack * balance.combatRamAttackMultiplier +
                atkCatapult * balance.combatCatapultAttack * (infShare * balance.combatCatapultVsInfantryMultiplier + (1f - infShare));
            float smithyBonus = PrototypeMathf.Max(0, balance.smithyCombatBonusPerLevel) / 100f;
            float smithyAttackMod = 1f + PrototypeMathf.Clamp(attackerSmithyLevel, 0, 5) * smithyBonus;
            atkPower *= smithyAttackMod;
            float archerDefenseMod = isDefenderGarrison ? balance.combatGarrisonArcherDefenseMultiplier : 1f;
            float smithyDefenseMod = 1f + PrototypeMathf.Clamp(defenderSmithyLevel, 0, 5) * smithyBonus;
            float defPower = (defSpearman * balance.combatSpearmanDefense + defArcher * balance.combatArcherDefense * archerDefenseMod +
                defCavalry * balance.combatCavalryDefense + defRam * balance.combatRamDefense + defCatapult * balance.combatCatapultDefense) *
                (1f + PrototypeMathf.Max(0, wallLevel) * balance.combatWallDefensePerLevel) *
                terrainDefenseMod * smithyDefenseMod;
            float ratio = atkPower / PrototypeMathf.Max(1f, defPower);
            float atkLoss = 0f, defLoss = 0f, siege = 0f;
            if (command == "raid")
            {
                atkLoss = RoundRatio(PrototypeMathf.Min(balance.combatRaidLossCap, balance.combatRaidBaseLoss / PrototypeMathf.Max(balance.combatRaidMinimumPowerRatio, ratio)));
                defLoss = RoundRatio(PrototypeMathf.Min(balance.combatRaidLossCap, balance.combatRaidBaseLoss * PrototypeMathf.Min(balance.combatRaidMaximumPowerRatio, ratio)));
            }
            else if (command == "skirmish")
            {
                float requestedCap = skirmishCapRatio > 0f ? skirmishCapRatio : balance.combatSkirmishDefaultLossCap;
                float cap = PrototypeMathf.Clamp(requestedCap, balance.combatSkirmishMinimumLossCap, balance.combatSkirmishMaximumLossCap);
                if (ratio >= 1f) { defLoss = cap; atkLoss = RoundRatio(cap / PrototypeMathf.Min(balance.combatSkirmishMaximumPowerRatio, ratio)); }
                else { atkLoss = cap; defLoss = RoundRatio(cap * PrototypeMathf.Max(balance.combatSkirmishMinimumPowerRatio, ratio)); }
                siege = cap;
            }
            else
            {
                if (ratio >= 1f) { defLoss = 1f; atkLoss = RoundRatio(PrototypeMathf.Min(balance.combatAssaultMaximumLoss, balance.combatAssaultBaseLoss / (float)Math.Sqrt(ratio))); siege = 1f; }
                else { atkLoss = 1f; defLoss = RoundRatio(PrototypeMathf.Min(balance.combatAssaultMaximumLoss, balance.combatAssaultBaseLoss * (float)Math.Sqrt(ratio))); }
            }
            int wallDamage = wallLevel > 0 && siege > 0f
                ? PrototypeMathf.FloorToInt(atkRam * siege / (wallLevel * balance.combatWallDamageDivisor)) : 0;
            int survivors = PrototypeMathf.FloorToInt(atkCatapult * (1f - atkLoss));
            int buildingDamage = buildingLevel > 0 && siege > 0f
                ? PrototypeMathf.FloorToInt(survivors * siege / (buildingLevel * balance.combatBuildingDamageDivisor)) : 0;
            int loyaltyDelta = 0;
            if (command == "skirmish" && defLoss > atkLoss)
                loyaltyDelta = -PrototypeMathf.Max(PrototypeMathf.RoundToInt(balance.combatSkirmishMinimumLoyaltyDamage), PrototypeMathf.FloorToInt(balance.combatSkirmishLoyaltyBaseDamage * siege + buildingDamage * balance.combatSkirmishBuildingLoyaltyMultiplier));
            else if ((command == "assault" || command == "vassal_strike") && defLoss >= 1f)
                loyaltyDelta = SaturatingInt(-((long)balance.combatAssaultLoyaltyBaseDamage +
                    PrototypeMathf.FloorToInt((1f - atkLoss) * balance.combatAssaultSurvivorLoyaltyMultiplier) +
                    (long)buildingDamage * balance.combatBuildingLoyaltyMultiplier));
            long nextLoyalty = (long)loyalty + loyaltyDelta;
            string winner = defLoss > atkLoss ? "attacker" :
                atkLoss > defLoss ? "defender" : "draw";
            return new PrototypeCombatResult
            {
                winner = winner,
                attackerLoss = atkLoss, defenderLoss = defLoss, wallReduction = wallDamage,
                buildingDamage = buildingDamage, loyaltyDelta = loyaltyDelta,
                captured = command == "assault" && winner == "attacker" &&
                    defLoss >= 1f && nextLoyalty <= 0
            };
        }

        private static int SafeUnitCount(int count)
        {
            return Math.Max(0, count);
        }

        private static int SaturatingInt(long value)
        {
            if (value > int.MaxValue) return int.MaxValue;
            if (value < int.MinValue) return int.MinValue;
            return (int)value;
        }

        private static float RoundRatio(float value)
        {
            return PrototypeMathf.RoundToInt(value * PrototypeCampaignBalanceSettings.Current.combatLossRoundingScale) /
                (float)PrototypeCampaignBalanceSettings.Current.combatLossRoundingScale;
        }
    }
}