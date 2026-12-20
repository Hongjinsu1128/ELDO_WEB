using System;

namespace Eldoria
{
    public enum PrototypeRulerRank { Lord, GrandLord, King }
    public enum PrototypeTributePolicy { Generous, Standard, Harsh }
    public enum PrototypeVassalState { Loyal, Restless, Disloyal, Rebellion }

    [Serializable]
    public class PrototypeRulerProfile
    {
        public int settlements;
        public int regionsControlled;
        public int prestige;
        public int familyHeirlooms;
        public int imperialHeirlooms;
    }

    [Serializable]
    public class PrototypeVassalRecord
    {
        public string vassalId;
        public PrototypeTributePolicy policy = PrototypeTributePolicy.Standard;
        public int discontent;
        public float powerRatio = 1f;
        public bool hasExistingOverlord;
        public bool overlordPrestigeHigher;
        public bool isAdjacent;
        public bool sharesEnemy;
        public float warPressure;
    }

    public struct PrototypeVassalTickResult
    {
        public int nextDiscontent;
        public PrototypeVassalState state;
        public PrototypeResourceBundle tribute;
        public float strikeRefusalChance;
        public float independenceCheckChance;
        public bool rebelsNow;
    }

    /// <summary>
    /// Direct C# port of the vassal rules in docs/eldoria_core_spec_v1.md.
    /// Random checks and campaign persistence intentionally remain caller-owned.
    /// </summary>
    public static class PrototypeVassalRules
    {
        private static PrototypeCampaignBalanceSettings Balance => PrototypeCampaignBalanceSettings.Current;
        public static int KingSettlementsRequired => Math.Max(0, Balance.kingSettlementsRequired);
        public static int KingRegionsRequired => Math.Max(0, Balance.kingRegionsRequired);
        public static int KingPrestigeRequired => Math.Max(0, Balance.kingPrestigeRequired);
        public static int KingFamilyHeirloomsRequired => Math.Max(0, Balance.kingFamilyHeirloomsRequired);
        public static int KingImperialHeirloomsRequired => Math.Max(0, Balance.kingImperialHeirloomsRequired);

        public static PrototypeRulerRank GetRulerRank(PrototypeRulerProfile p)
        {
            if (p == null) return PrototypeRulerRank.Lord;
            if (p.settlements >= KingSettlementsRequired &&
                p.regionsControlled >= KingRegionsRequired &&
                p.prestige >= KingPrestigeRequired &&
                p.familyHeirlooms >= KingFamilyHeirloomsRequired &&
                p.imperialHeirlooms >= KingImperialHeirloomsRequired)
                return PrototypeRulerRank.King;
            if (p.settlements >= Math.Max(0, Balance.grandLordSettlementsRequired) &&
                p.prestige >= Math.Max(0, Balance.grandLordPrestigeRequired) &&
                p.familyHeirlooms >= Math.Max(0, Balance.grandLordFamilyHeirloomsRequired))
                return PrototypeRulerRank.GrandLord;
            return PrototypeRulerRank.Lord;
        }

        public static int GetMaxVassals(PrototypeRulerRank rank)
        {
            switch (rank)
            {
                case PrototypeRulerRank.King: return Math.Max(0, Balance.kingMaxVassals);
                case PrototypeRulerRank.GrandLord: return Math.Max(0, Balance.grandLordMaxVassals);
                default: return 0;
            }
        }

        public static int CalculateAcceptanceScore(PrototypeRulerRank rank, PrototypeVassalRecord v)
        {
            if (v == null) return 0;
            float power = Math.Min(Math.Max(0f, Balance.vassalPowerScoreCap), Math.Max(0f, v.powerRatio * Balance.vassalPowerScorePerRatio));
            int rankBonus = rank == PrototypeRulerRank.King ? Balance.kingVassalAcceptanceRankBonus :
                rank == PrototypeRulerRank.GrandLord ? Balance.grandLordVassalAcceptanceRankBonus : 0;
            float war = Math.Min(Math.Max(0f, Balance.vassalWarPressureCap), Math.Max(0f, v.warPressure));
            int geo = (v.isAdjacent ? Balance.vassalAdjacentBonus : 0) + (v.sharesEnemy ? Balance.vassalSharedEnemyBonus : 0);
            int overlordPenalty = v.hasExistingOverlord
                ? (v.overlordPrestigeHigher ? -Balance.vassalExistingOverlordHigherPrestigePenalty : -Balance.vassalExistingOverlordPenalty) : 0;
            return (int)Math.Round(power + rankBonus + war + geo + overlordPenalty, MidpointRounding.ToEven);
        }

        public static PrototypeVassalState GetVassalState(int discontent)
        {
            if (discontent >= Balance.vassalRebellionDiscontent) return PrototypeVassalState.Rebellion;
            if (discontent >= Balance.vassalDisloyalDiscontent) return PrototypeVassalState.Disloyal;
            if (discontent >= Balance.vassalRestlessDiscontent) return PrototypeVassalState.Restless;
            return PrototypeVassalState.Loyal;
        }

        public static PrototypeVassalTickResult TickHour(PrototypeVassalRecord v, PrototypeResourceBundle hourlyProduction)
        {
            if (v == null) throw new ArgumentNullException(nameof(v));
            if (hourlyProduction == null) hourlyProduction = new PrototypeResourceBundle();

            int policyRate;
            int discontentDelta;
            float dispatchRate;
            switch (v.policy)
            {
                case PrototypeTributePolicy.Generous:
                    policyRate = Balance.generousTributePercent; discontentDelta = Balance.generousDiscontentDelta; dispatchRate = Balance.generousStrikeDispatchRate; break;
                case PrototypeTributePolicy.Harsh:
                    policyRate = Balance.harshTributePercent; discontentDelta = Balance.harshDiscontentDelta; dispatchRate = Balance.harshStrikeDispatchRate; break;
                default:
                    policyRate = Balance.standardTributePercent; discontentDelta = Balance.standardDiscontentDelta; dispatchRate = Balance.standardStrikeDispatchRate; break;
            }

            int next = Math.Max(0, Math.Min(100, v.discontent + discontentDelta));
            if (v.powerRatio * 100f < Balance.weakOverlordPowerRatioPercentThreshold)
                next = Math.Min(100, next + Math.Max(0, Balance.weakOverlordDiscontentIncrease));
            PrototypeVassalState state = GetVassalState(next);
            int stateMultiplierPercent = state == PrototypeVassalState.Loyal ? Balance.loyalTributeMultiplierPercent :
                state == PrototypeVassalState.Restless ? Balance.restlessTributeMultiplierPercent : 0;

            // Tribute is a discrete resource transfer. Calculate it as an exact
            // integer ratio so binary floating-point representation can never
            // turn an exact 10% or 15% result into one unit less.
            var tribute = new PrototypeResourceBundle {
                wood = CalculateTribute(hourlyProduction.wood, policyRate, stateMultiplierPercent),
                stone = CalculateTribute(hourlyProduction.stone, policyRate, stateMultiplierPercent),
                iron = CalculateTribute(hourlyProduction.iron, policyRate, stateMultiplierPercent),
                food = CalculateTribute(hourlyProduction.food, policyRate, stateMultiplierPercent),
                gold = CalculateTribute(hourlyProduction.gold, policyRate, stateMultiplierPercent)
            };

            return new PrototypeVassalTickResult {
                nextDiscontent = next,
                state = state,
                tribute = tribute,
                strikeRefusalChance = state == PrototypeVassalState.Restless ? Balance.restlessStrikeRefusalChance : 0f,
                independenceCheckChance = state == PrototypeVassalState.Disloyal ? Balance.disloyalIndependenceCheckChance : 0f,
                rebelsNow = state == PrototypeVassalState.Rebellion
            };
        }

        private static int CalculateTribute(int hourlyProduction, int policyRatePercent,
            int stateMultiplierPercent)
        {
            long production = Math.Max(0, hourlyProduction);
            long numerator = production * policyRatePercent * stateMultiplierPercent;
            long amount = numerator / 10000L;
            return amount >= int.MaxValue ? int.MaxValue : (int)amount;
        }

        public static bool CanAcceptVassal(PrototypeRulerRank rank, int currentVassals,
            PrototypeVassalRecord candidate)
        {
            return candidate != null && currentVassals < GetMaxVassals(rank) &&
                CalculateAcceptanceScore(rank, candidate) >= Math.Max(0, Balance.vassalAcceptanceThreshold);
        }

        public static float GetStrikeDispatchRate(PrototypeTributePolicy policy)
        {
            switch (policy)
            {
                case PrototypeTributePolicy.Generous: return Balance.generousStrikeDispatchRate;
                case PrototypeTributePolicy.Harsh: return Balance.harshStrikeDispatchRate;
                default: return Balance.standardStrikeDispatchRate;
            }
        }
    }
}
