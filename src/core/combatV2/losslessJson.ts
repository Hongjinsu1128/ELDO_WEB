export interface LosslessJsonNumber {
  readonly __losslessJsonNumber: true;
  readonly raw: string;
}

export type LosslessJsonValue =
  | null
  | boolean
  | string
  | LosslessJsonNumber
  | LosslessJsonValue[]
  | { readonly [key: string]: LosslessJsonValue };

export interface DecimalRational {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

const MAX_DECIMAL_DIGITS = 1_000;
const MAX_DECIMAL_EXPONENT = 1_000;

function numberToken(raw: string): LosslessJsonNumber {
  return Object.freeze({ __losslessJsonNumber: true as const, raw });
}

function isDigit(character: string | undefined): boolean {
  return character !== undefined && character >= "0" && character <= "9";
}

/** Parse JSON without converting numeric tokens through IEEE-754 Number. */
export function parseLosslessJson(source: string): LosslessJsonValue {
  let index = 0;
  const fail = (message: string): never => {
    throw new SyntaxError(`Invalid JSON at offset ${index}: ${message}`);
  };
  const skipWhitespace = (): void => {
    while (source[index] === " " || source[index] === "\n" || source[index] === "\r" || source[index] === "\t") index += 1;
  };
  const parseString = (): string => {
    if (source[index] !== '"') fail("Expected string.");
    const start = index++;
    while (index < source.length) {
      const character = source[index];
      if (character === '"') {
        index += 1;
        try {
          return JSON.parse(source.slice(start, index)) as string;
        } catch {
          fail("Invalid string escape.");
        }
      }
      if (character === "\\") {
        index += 2;
      } else {
        if (character.charCodeAt(0) < 0x20) fail("Unescaped control character.");
        index += 1;
      }
    }
    return fail("Unterminated string.");
  };
  const parseNumber = (): LosslessJsonNumber => {
    const start = index;
    if (source[index] === "-") index += 1;
    if (source[index] === "0") {
      index += 1;
      if (isDigit(source[index])) fail("Leading zero in number.");
    } else {
      if (!isDigit(source[index]) || source[index] === "0") fail("Invalid integer part.");
      while (isDigit(source[index])) index += 1;
    }
    if (source[index] === ".") {
      index += 1;
      if (!isDigit(source[index])) fail("Fraction requires at least one digit.");
      while (isDigit(source[index])) index += 1;
    }
    if (source[index] === "e" || source[index] === "E") {
      index += 1;
      if (source[index] === "+" || source[index] === "-") index += 1;
      if (!isDigit(source[index])) fail("Exponent requires at least one digit.");
      while (isDigit(source[index])) index += 1;
    }
    const raw = source.slice(start, index);
    if (raw.length > MAX_DECIMAL_DIGITS + 16) fail("Numeric token exceeds the supported length.");
    return numberToken(raw);
  };
  const parseArray = (): LosslessJsonValue[] => {
    index += 1;
    skipWhitespace();
    const values: LosslessJsonValue[] = [];
    if (source[index] === "]") {
      index += 1;
      return values;
    }
    while (true) {
      values.push(parseValue());
      skipWhitespace();
      if (source[index] === "]") {
        index += 1;
        return values;
      }
      if (source[index] !== ",") fail("Expected ',' or ']'.");
      index += 1;
      skipWhitespace();
    }
  };
  const parseObject = (): { readonly [key: string]: LosslessJsonValue } => {
    index += 1;
    skipWhitespace();
    const values: Record<string, LosslessJsonValue> = Object.create(null) as Record<string, LosslessJsonValue>;
    if (source[index] === "}") {
      index += 1;
      return values;
    }
    while (true) {
      if (source[index] !== '"') fail("Object keys must be strings.");
      const key = parseString();
      if (Object.prototype.hasOwnProperty.call(values, key)) fail(`Duplicate object key: ${key}`);
      skipWhitespace();
      if (source[index] !== ":") fail("Expected ':' after object key.");
      index += 1;
      skipWhitespace();
      values[key] = parseValue();
      skipWhitespace();
      if (source[index] === "}") {
        index += 1;
        return values;
      }
      if (source[index] !== ",") fail("Expected ',' or '}'.");
      index += 1;
      skipWhitespace();
    }
  };
  const parseValue = (): LosslessJsonValue => {
    skipWhitespace();
    const character = source[index];
    if (character === '"') return parseString();
    if (character === "{") return parseObject();
    if (character === "[") return parseArray();
    if (character === "-" || isDigit(character)) return parseNumber();
    if (source.startsWith("true", index)) { index += 4; return true; }
    if (source.startsWith("false", index)) { index += 5; return false; }
    if (source.startsWith("null", index)) { index += 4; return null; }
    return fail("Unexpected token.");
  };

  const result = parseValue();
  skipWhitespace();
  if (index !== source.length) fail("Trailing characters.");
  return result;
}

export function isLosslessJsonNumber(value: unknown): value is LosslessJsonNumber {
  return typeof value === "object" && value !== null
    && (value as { __losslessJsonNumber?: unknown }).__losslessJsonNumber === true
    && typeof (value as { raw?: unknown }).raw === "string";
}

/** Convert a raw JSON decimal/exponent token into an exact base-10 rational. */
export function decimalTokenToRational(token: LosslessJsonNumber | string): DecimalRational {
  const raw = typeof token === "string" ? token : token.raw;
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) throw new TypeError(`Invalid decimal token: ${raw}`);
  const fraction = match[3] ?? "";
  const exponent = Number(match[4] ?? "0");
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > MAX_DECIMAL_EXPONENT
    || fraction.length + match[2].length > MAX_DECIMAL_DIGITS) {
    throw new RangeError("Decimal precision/exponent exceeds the lossless migration limit.");
  }
  let numerator = BigInt(match[2] + fraction);
  let denominator = 10n ** BigInt(fraction.length);
  if (exponent > 0) numerator *= 10n ** BigInt(exponent);
  if (exponent < 0) denominator *= 10n ** BigInt(-exponent);
  if (match[1] === "-") numerator = -numerator;
  return { numerator, denominator };
}

/** Exact round-half-even of a rational multiplied by Q. */
export function roundHalfEvenQ(
  rational: DecimalRational,
  qScale = 1_000_000n,
): { valueQ: bigint; residualNumerator: bigint; residualDenominator: bigint } {
  if (rational.denominator <= 0n || qScale <= 0n) throw new RangeError("Invalid rational or Q scale.");
  const scaledNumerator = rational.numerator * qScale;
  const quotient = scaledNumerator / rational.denominator;
  const remainder = scaledNumerator % rational.denominator;
  const absoluteRemainder = remainder < 0n ? -remainder : remainder;
  const doubled = absoluteRemainder * 2n;
  const denominator = rational.denominator;
  let rounded = quotient;
  if (doubled > denominator || (doubled === denominator && quotient % 2n !== 0n)) {
    rounded += scaledNumerator < 0n ? -1n : 1n;
  }
  return {
    valueQ: rounded,
    residualNumerator: scaledNumerator - rounded * denominator,
    residualDenominator: denominator,
  };
}

export function nonNegativeDecimalTokenToQ(
  token: LosslessJsonNumber,
  qScale = 1_000_000n,
): { valueQ: bigint; residualNumerator: bigint; residualDenominator: bigint } {
  const rational = decimalTokenToRational(token);
  if (rational.numerator < 0n) throw new RangeError("Negative resource/time values are not migratable.");
  return roundHalfEvenQ(rational, qScale);
}

export function decimalTokenToSafeInteger(token: LosslessJsonNumber, label: string): number {
  const rational = decimalTokenToRational(token);
  if (rational.numerator < 0n || rational.numerator % rational.denominator !== 0n) {
    throw new RangeError(`${label} must be a non-negative integer.`);
  }
  const value = rational.numerator / rational.denominator;
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${label} exceeds Number.MAX_SAFE_INTEGER.`);
  return Number(value);
}
