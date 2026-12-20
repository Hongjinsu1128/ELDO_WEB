import { COMBAT_Q_SCALE } from "./versions";

/** Parse a non-negative plain decimal string exactly and floor it to Q units. */
export function decimalToQ(value: string): bigint {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    throw new TypeError(`Invalid non-negative decimal: ${value}`);
  }
  const [whole, fraction = ""] = value.split(".");
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(whole) * denominator + BigInt(fraction || "0");
  return (numerator * COMBAT_Q_SCALE) / denominator;
}

export function assertQ(value: bigint, label = "Q value"): void {
  if (typeof value !== "bigint" || value < 0n) throw new RangeError(`${label} must be a non-negative bigint.`);
}

export function addQ(a: bigint, b: bigint): bigint {
  assertQ(a, "left operand"); assertQ(b, "right operand"); return a + b;
}

export function mulQ(a: bigint, b: bigint): bigint {
  assertQ(a, "left operand"); assertQ(b, "right operand");
  return (a * b) / COMBAT_Q_SCALE;
}

export function divQ(a: bigint, b: bigint): bigint {
  assertQ(a, "numerator"); assertQ(b, "denominator");
  if (b === 0n) throw new RangeError("Q division by zero.");
  return (a * COMBAT_Q_SCALE) / b;
}

/** Integer floor nth-root using monotone binary search; no floating-point operations. */
export function floorNthRoot(value: bigint, degree: number): bigint {
  if (value < 0n) throw new RangeError("Nth-root input must be non-negative.");
  if (!Number.isSafeInteger(degree) || degree < 1 || degree > 8) {
    throw new RangeError("Nth-root degree must be an integer from 1 through 8.");
  }
  if (value < 2n || degree === 1) return value;
  let low = 0n;
  let high = 1n;
  const powAtMost = (base: bigint): bigint => {
    let result = 1n;
    for (let i = 0; i < degree; i += 1) {
      result *= base;
      if (result > value) return value + 1n;
    }
    return result;
  };
  while (powAtMost(high) <= value) high *= 2n;
  while (low + 1n < high) {
    const mid = (low + high) >> 1n;
    if (powAtMost(mid) <= value) low = mid;
    else high = mid;
  }
  return low;
}

export function powIntegerQ(valueQ: bigint, exponent: number): bigint {
  assertQ(valueQ);
  if (!Number.isSafeInteger(exponent) || exponent < 1 || exponent > 8) {
    throw new RangeError("Integer exponent must be from 1 through 8.");
  }
  let result = COMBAT_Q_SCALE;
  for (let i = 0; i < exponent; i += 1) result = mulQ(result, valueQ);
  return result;
}

/** floor(Q * (valueQ / Q)^(p/q)), matching C1 §15.1 integer operation order. */
export function powRationalQ(valueQ: bigint, p: number, q: number): bigint {
  assertQ(valueQ);
  if (!Number.isSafeInteger(p) || !Number.isSafeInteger(q) || p < 1 || q < 1 || p > 8 || q > 8) {
    throw new RangeError("Rational exponent numerator and denominator must be 1 through 8.");
  }
  const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
  if (gcd(p, q) !== 1) throw new RangeError("Rational exponent must be in lowest terms.");
  const powered = powIntegerQ(valueQ, p);
  return floorNthRoot(powered * (COMBAT_Q_SCALE ** BigInt(q - 1)), q);
}

export function qToDecimal(valueQ: bigint, fractionDigits = 6): string {
  assertQ(valueQ);
  if (!Number.isSafeInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
    throw new RangeError("fractionDigits must be from 0 through 6.");
  }
  const whole = valueQ / COMBAT_Q_SCALE;
  if (fractionDigits === 0) return whole.toString();
  const remainder = valueQ % COMBAT_Q_SCALE;
  const fraction = (remainder * (10n ** BigInt(fractionDigits)) / COMBAT_Q_SCALE)
    .toString().padStart(fractionDigits, "0");
  return `${whole}.${fraction}`;
}
