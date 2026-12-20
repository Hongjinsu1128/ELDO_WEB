using System;

namespace Eldoria.WorldPrototype
{
    /// <summary>
    /// Serializable campaign force data and deterministic casualty application.
    /// Kept independent of Unity so recruitment and combat rules can share it.
    /// </summary>
    [Serializable]
    public sealed class PrototypeForce
    {
        public int spearman, archer, cavalry, ram, catapult;

        public int Total
        {
            get
            {
                long total = (long)Math.Max(0, spearman) + Math.Max(0, archer) +
                    (long)Math.Max(0, cavalry) + Math.Max(0, ram) + Math.Max(0, catapult);
                return total > int.MaxValue ? int.MaxValue : (int)total;
            }
        }

        public void ApplyLoss(float ratio)
        {
            if (float.IsNaN(ratio) || float.IsInfinity(ratio)) ratio = 0f;
            if (ratio < 0f) ratio = 0f;
            if (ratio > 1f) ratio = 1f;

            spearman = ApplyLossToUnit(spearman, ratio);
            archer = ApplyLossToUnit(archer, ratio);
            cavalry = ApplyLossToUnit(cavalry, ratio);
            ram = ApplyLossToUnit(ram, ratio);
            catapult = ApplyLossToUnit(catapult, ratio);
        }

        private static int ApplyLossToUnit(int count, float ratio)
        {
            double survivors = count * (1d - ratio);
            if (double.IsNaN(survivors) || survivors <= 0d) return 0;
            if (survivors >= int.MaxValue) return int.MaxValue;
            return Math.Max(0, (int)Math.Round(survivors, MidpointRounding.ToEven));
        }
    }
}
