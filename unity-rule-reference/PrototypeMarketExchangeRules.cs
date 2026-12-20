using System;

namespace Eldoria
{
    /// <summary>Shared deterministic exchange rules. Markets unlock trade; they do not produce gold.</summary>
    public static class PrototypeMarketExchangeRules
    {
        public static bool TryExchange(PrototypeResourceBundle treasury, int marketLevel,
            string resourceType, int lots, out int received, out string reason)
        {
            received = 0;
            reason = string.Empty;
            if (treasury == null || marketLevel < 1 || lots < 1)
            {
                reason = "완공된 시장과 올바른 거래 수량이 필요합니다.";
                return false;
            }
            PrototypeCampaignBalanceSettings balance = PrototypeCampaignBalanceSettings.Current;
            long goldCost = (long)Math.Max(1, balance.marketGoldPerLot) * lots;
            if (goldCost > int.MaxValue || treasury.gold < goldCost)
            {
                reason = "금화가 부족합니다.";
                return false;
            }
            if (lots > (long)Math.Max(1, balance.marketLotsPerLevel) * marketLevel)
            {
                reason = "요청한 거래량이 시장의 주문 한도를 초과합니다.";
                return false;
            }
            string resource = (resourceType ?? string.Empty).Trim().ToLowerInvariant();
            int perLot;
            int current;
            switch (resource)
            {
                case "wood": perLot = Math.Max(0, balance.marketWoodPerLot); current = treasury.wood; break;
                case "stone": perLot = Math.Max(0, balance.marketStonePerLot); current = treasury.stone; break;
                case "iron": perLot = Math.Max(0, balance.marketIronPerLot); current = treasury.iron; break;
                case "food": perLot = Math.Max(0, balance.marketFoodPerLot); current = treasury.food; break;
                default: reason = "교환할 수 없는 자원입니다."; return false;
            }
            long output = (long)perLot * lots;
            if (output <= 0 || output > int.MaxValue || output > int.MaxValue - (long)Math.Max(0, current))
            {
                reason = "거래 수량 또는 교환 후 보유량이 올바르지 않습니다.";
                return false;
            }
            // Validate every condition before mutating the treasury.
            treasury.gold -= (int)goldCost;
            switch (resource)
            {
                case "wood": treasury.wood += (int)output; break;
                case "stone": treasury.stone += (int)output; break;
                case "iron": treasury.iron += (int)output; break;
                case "food": treasury.food += (int)output; break;
            }
            received = (int)output;
            reason = "교환이 완료되었습니다.";
            return true;
        }
    }
}
