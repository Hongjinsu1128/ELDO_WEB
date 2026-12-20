using System;

namespace Eldoria
{
    /// <summary>
    /// Shared campaign resource values used by recruitment, production and tribute.
    /// This data type has no Unity dependency.
    /// </summary>
    [Serializable]
    public class PrototypeResourceBundle
    {
        public int wood, stone, iron, food, gold;

        public static PrototypeResourceBundle FromFloats(
            float wood, float stone, float iron, float food, float gold)
        {
            return new PrototypeResourceBundle {
                wood = ToNonNegativeInt(wood),
                stone = ToNonNegativeInt(stone),
                iron = ToNonNegativeInt(iron),
                food = ToNonNegativeInt(food),
                gold = ToNonNegativeInt(gold)
            };
        }

        public void Add(PrototypeResourceBundle other)
        {
            if (other == null) return;
            wood += other.wood;
            stone += other.stone;
            iron += other.iron;
            food += other.food;
            gold += other.gold;
        }

        private static int ToNonNegativeInt(float value)
        {
            if (float.IsNaN(value) || value <= 0f) return 0;
            if (float.IsPositiveInfinity(value) || value >= int.MaxValue) return int.MaxValue;
            return (int)Math.Floor(value);
        }
    }
}
