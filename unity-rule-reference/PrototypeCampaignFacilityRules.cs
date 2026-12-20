// READ-ONLY SOURCE EXCERPT
// Origin: Hongjinsu1128/first
// Ref: feat/fantasy-manhwa-3d-foundation @ 6b95fad94fc5eb89e5d5a9f69858342ec232f6ec
// Path: unity/Assets/Scripts/PrototypeCampaignCommand.cs
// Lines: 43-128 (source excerpt; not a standalone compilation unit)
// Do not import or compile this file into the web runtime.

using Eldoria.WorldPrototype;

namespace Eldoria
{
    public static class PrototypeCampaignFacilityRules
    {
        public const int Farm = 0;
        public const int Lumberyard = 1;
        public const int Quarry = 2;
        public const int Mine = 3;
        public const int Market = 4;
        public const int Pasture = 5;
        public const int Barracks = 6;
        public const int CavalryStable = 7;
        public const int Workshop = 8;
        public const int Smithy = 9;
        public const int LordCastle = 10;

        public static bool RequiresLocalLordCastle(int facilityType, int targetLevel)
        {
            return facilityType >= Barracks && facilityType <= Smithy && targetLevel > 1;
        }

        public static int GetRequiredLocalLordCastleLevel(int facilityType, int targetLevel)
        {
            return RequiresLocalLordCastle(facilityType, targetLevel)
                ? targetLevel - 1 : 0;
        }

        public static int ConstructionWorkHours => System.Math.Max(1, PrototypeCampaignBalanceSettings.Current.constructionWorkHours);

        public static int GetConstructionWorkHours(int targetLevel)
        {
            PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
            switch (targetLevel)
            {
                case 1: return System.Math.Max(1, balance.constructionWorkHours);
                case 2: return System.Math.Max(1, balance.constructionLevel2WorkHours);
                case 3: return System.Math.Max(1, balance.constructionLevel3WorkHours);
                case 4: return System.Math.Max(1, balance.constructionLevel4WorkHours);
                case 5: return System.Math.Max(1, balance.constructionLevel5WorkHours);
                default: return System.Math.Max(1, balance.constructionLevel5WorkHours);
            }
        }

        public static bool TryGetTerms(int facilityType, out PrototypeResourceBundle cost,
            out int workHours)
        {
            cost = new PrototypeResourceBundle();
            workHours = ConstructionWorkHours;
            PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
            switch (facilityType)
            {
                case 0: cost.wood=NonNegative(balance.farmWood); cost.gold=NonNegative(balance.farmGold); return true;
                case 1: cost.wood=NonNegative(balance.lumberyardWood); cost.gold=NonNegative(balance.lumberyardGold); return true;
                case 2: cost.wood=NonNegative(balance.quarryWood); cost.gold=NonNegative(balance.quarryGold); return true;
                case 3: cost.wood=NonNegative(balance.mineWood); cost.stone=NonNegative(balance.mineStone); cost.gold=NonNegative(balance.mineGold); return true;
                case 4: cost.wood=NonNegative(balance.marketWood); cost.stone=NonNegative(balance.marketStone); cost.gold=NonNegative(balance.marketGold); return true;
                case 5: cost.wood=NonNegative(balance.pastureWood); cost.stone=NonNegative(balance.pastureStone); cost.gold=NonNegative(balance.pastureGold); return true;
                case 6: cost.wood=NonNegative(balance.barracksWood); cost.stone=NonNegative(balance.barracksStone); cost.gold=NonNegative(balance.barracksGold); return true;
                case 7: cost.wood=NonNegative(balance.cavalryStableWood); cost.stone=NonNegative(balance.cavalryStableStone); cost.gold=NonNegative(balance.cavalryStableGold); return true;
                case 8: cost.wood=NonNegative(balance.workshopWood); cost.stone=NonNegative(balance.workshopStone); cost.iron=NonNegative(balance.workshopIron); cost.gold=NonNegative(balance.workshopGold); return true;
                case 9: cost.wood=NonNegative(balance.smithyWood); cost.stone=NonNegative(balance.smithyStone); cost.iron=NonNegative(balance.smithyIron); cost.gold=NonNegative(balance.smithyGold); return true;
                case 10: cost.wood=NonNegative(balance.lordCastleWood); cost.stone=NonNegative(balance.lordCastleStone); cost.iron=NonNegative(balance.lordCastleIron); cost.gold=NonNegative(balance.lordCastleGold); return true;
                default: cost=null; workHours=0; return false;
            }
        }

        public static bool TryGetDefenseUpgradeTerms(bool upgradeWalls, int currentLevel,
            out PrototypeResourceBundle cost)
        {
            cost = null;
            if (currentLevel < 0 || currentLevel >= 10) return false;
            PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
            int level = currentLevel;
            cost = new PrototypeResourceBundle {
                wood=NonNegative((upgradeWalls ? balance.wallWoodBase : balance.defenseWoodBase) +
                    (upgradeWalls ? balance.wallWoodPerLevel : balance.defenseWoodPerLevel) * level),
                stone=NonNegative((upgradeWalls ? balance.wallStoneBase : balance.defenseStoneBase) +
                    (upgradeWalls ? balance.wallStonePerLevel : balance.defenseStonePerLevel) * level),
                iron=NonNegative((upgradeWalls ? balance.wallIronBase : balance.defenseIronBase) +
                    (upgradeWalls ? balance.wallIronPerLevel : balance.defenseIronPerLevel) * level),
                gold=NonNegative(balance.fortificationGoldBase + balance.fortificationGoldPerLevel * level)
            };
            return true;
        }

        private static int NonNegative(int value) { return System.Math.Max(0, value); }
    }
}
