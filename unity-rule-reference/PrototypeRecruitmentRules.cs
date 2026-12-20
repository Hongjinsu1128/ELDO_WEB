using System;
using Eldoria.WorldPrototype;

namespace Eldoria
{
    public static class PrototypeRecruitmentRules
    {
        public static bool TryGetTerms(string unitType, out PrototypeResourceBundle cost, out int amount)
        {
            cost = new PrototypeResourceBundle();
            amount = 0;
            PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
            switch ((unitType ?? string.Empty).Trim().ToLowerInvariant())
            {
                case "spearmen":
                    cost.wood=NonNegative(balance.spearmenWood); cost.iron=NonNegative(balance.spearmenIron);
                    cost.food=NonNegative(balance.spearmenFood); cost.gold=NonNegative(balance.spearmenGold);
                    amount=Positive(balance.spearmenAmount); return true;
                case "archers":
                    cost.wood=NonNegative(balance.archersWood); cost.iron=NonNegative(balance.archersIron);
                    cost.food=NonNegative(balance.archersFood); cost.gold=NonNegative(balance.archersGold);
                    amount=Positive(balance.archersAmount); return true;
                case "cavalry":
                    cost.wood=NonNegative(balance.cavalryWood); cost.iron=NonNegative(balance.cavalryIron);
                    cost.food=NonNegative(balance.cavalryFood); cost.gold=NonNegative(balance.cavalryGold);
                    amount=Positive(balance.cavalryAmount); return true;
                case "ram":
                    cost.wood=NonNegative(balance.ramWood); cost.iron=NonNegative(balance.ramIron);
                    cost.food=NonNegative(balance.ramFood); cost.gold=NonNegative(balance.ramGold);
                    amount=Positive(balance.ramAmount); return true;
                case "catapult":
                    cost.wood=NonNegative(balance.catapultWood); cost.iron=NonNegative(balance.catapultIron);
                    cost.food=NonNegative(balance.catapultFood); cost.gold=NonNegative(balance.catapultGold);
                    amount=Positive(balance.catapultAmount); return true;
                default: cost=null; return false;
            }
        }

        public static int GetRequiredBuilding(string unitType)
        {
            switch ((unitType ?? string.Empty).Trim().ToLowerInvariant())
            {
                case "spearmen":
                case "archers": return PrototypeCampaignFacilityRules.Barracks; // Barracks
                case "cavalry": return PrototypeCampaignFacilityRules.CavalryStable; // Cavalry stable
                case "ram":
                case "catapult": return PrototypeCampaignFacilityRules.Workshop; // Workshop
                default: return -1;
            }
        }

        public static string GetRequiredBuildingName(string unitType)
        {
            switch (GetRequiredBuilding(unitType))
            {
                case PrototypeCampaignFacilityRules.Barracks: return "병영";
                case PrototypeCampaignFacilityRules.CavalryStable: return "기병대";
                case PrototypeCampaignFacilityRules.Workshop: return "공방";
                default: return "모집 건물";
            }
        }

        public static int GetRecruitmentAmount(string unitType)
        {
            PrototypeResourceBundle ignoredCost;
            int amount;
            return TryGetTerms(unitType, out ignoredCost, out amount) ? amount : 0;
        }

        public static string GetCostSummary(string unitType)
        {
            PrototypeResourceBundle cost;
            int amount;
            if (!TryGetTerms(unitType, out cost, out amount)) return "Unknown unit";
            string name;
            switch ((unitType ?? string.Empty).Trim().ToLowerInvariant())
            {
                case "spearmen": name="Spearmen"; break;
                case "archers": name="Archers"; break;
                case "cavalry": name="Cavalry"; break;
                case "ram": name="Ram"; break;
                default: name="Catapult"; break;
            }
            return amount + " " + name + "  •  W" + cost.wood + " I" + cost.iron +
                " F" + cost.food + " G" + cost.gold;
        }

        public static bool TryRecruit(PrototypeResourceBundle treasury, PrototypeForce force,
            string unitType, out string reason)
        {
            return TryRecruit(treasury, force, unitType, 1, out reason);
        }

        public static bool TryRecruit(PrototypeResourceBundle treasury, PrototypeForce force,
            string unitType, int recruitmentCount, out string reason)
        {
            reason = string.Empty;
            if (treasury == null || force == null)
            {
                reason = "Recruitment data is unavailable.";
                return false;
            }
            if (recruitmentCount < 1 || recruitmentCount > 999)
            {
                reason = "모집 수량은 1~999 사이로 입력하세요.";
                return false;
            }

            PrototypeResourceBundle unitCost;
            int unitAmount;
            if (!TryGetTerms(unitType, out unitCost, out unitAmount))
            {
                reason = "Unknown unit type.";
                return false;
            }

            // Balance costs are authored per configured recruitment packet
            // (for example, a packet may contain five spearmen). The player enters
            // the exact troop count, so charge a proportional, rounded-up share.
            long wood = DivideRoundUp((long)unitCost.wood * recruitmentCount, unitAmount);
            long iron = DivideRoundUp((long)unitCost.iron * recruitmentCount, unitAmount);
            long food = DivideRoundUp((long)unitCost.food * recruitmentCount, unitAmount);
            long gold = DivideRoundUp((long)unitCost.gold * recruitmentCount, unitAmount);
            long totalAmount = recruitmentCount;
            if (wood > int.MaxValue || iron > int.MaxValue || food > int.MaxValue ||
                gold > int.MaxValue || totalAmount > int.MaxValue)
            {
                reason = "모집 수량이 너무 많습니다.";
                return false;
            }
            if (treasury.wood < wood || treasury.iron < iron ||
                treasury.food < food || treasury.gold < gold)
            {
                reason = "Insufficient resources for " + unitType + " x" + recruitmentCount + ".";
                return false;
            }

            treasury.wood -= (int)wood;
            treasury.iron -= (int)iron;
            treasury.food -= (int)food;
            treasury.gold -= (int)gold;
            int amount = (int)totalAmount;
            switch ((unitType ?? string.Empty).Trim().ToLowerInvariant())
            {
                case "spearmen": force.spearman += amount; break;
                case "archers": force.archer += amount; break;
                case "cavalry": force.cavalry += amount; break;
                case "ram": force.ram += amount; break;
                case "catapult": force.catapult += amount; break;
            }
            reason = "Recruited " + amount + " " + unitType + ".";
            return true;
        }

        private static long DivideRoundUp(long value, int divisor)
        {
            return divisor <= 0 ? 0 : (value + divisor - 1L) / divisor;
        }

        private static int NonNegative(int value) { return Math.Max(0, value); }
        private static int Positive(int value) { return Math.Max(1, value); }
    }
}
