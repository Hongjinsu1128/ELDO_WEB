using System;

namespace Eldoria
{
    /// <summary>
    /// Unity-independent equivalents for the Mathf operations used by campaign rules.
    /// Integer rounding follows Unity-compatible midpoint-to-even behavior.
    /// </summary>
    public static class PrototypeMathf
    {
        public static int Max(params int[] values)
        {
            if (values == null || values.Length == 0) return int.MinValue;
            int result = values[0];
            for (int i = 1; i < values.Length; i++) if (values[i] > result) result = values[i];
            return result;
        }

        public static float Max(params float[] values)
        {
            if (values == null || values.Length == 0) return float.NaN;
            float result = values[0];
            for (int i = 1; i < values.Length; i++) result = Math.Max(result, values[i]);
            return result;
        }

        public static int Min(params int[] values)
        {
            if (values == null || values.Length == 0) return int.MaxValue;
            int result = values[0];
            for (int i = 1; i < values.Length; i++) if (values[i] < result) result = values[i];
            return result;
        }

        public static float Min(params float[] values)
        {
            if (values == null || values.Length == 0) return float.NaN;
            float result = values[0];
            for (int i = 1; i < values.Length; i++) result = Math.Min(result, values[i]);
            return result;
        }

        public static int Abs(int value) => value == int.MinValue ? int.MaxValue : Math.Abs(value);
        public static float Abs(float value) => Math.Abs(value);
        public static int Clamp(int value, int min, int max) => Math.Max(min, Math.Min(max, value));
        public static float Clamp(float value, float min, float max) => Math.Max(min, Math.Min(max, value));
        public static float Clamp01(float value) => Clamp(value, 0f, 1f);
        public static int FloorToInt(float value) => ToInt(Math.Floor(value));
        public static int CeilToInt(float value) => ToInt(Math.Ceiling(value));
        public static int RoundToInt(float value) =>
            ToInt(Math.Round(value, MidpointRounding.ToEven));

        private static int ToInt(double value)
        {
            if (double.IsNaN(value)) return 0;
            if (value >= int.MaxValue) return int.MaxValue;
            if (value <= int.MinValue) return int.MinValue;
            return (int)value;
        }
    }
}