const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const;

function compareUtf8(a: string, b: string): number {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

function canonicalValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value.normalize("NFC"));
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("Canonical JSON numbers must be safe integers.");
    return value.toString();
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalValue(item)).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const normalized = Object.keys(record).map((key) => ({
      key: key.normalize("NFC"),
      value: record[key],
    }));
    const seen = new Set<string>();
    for (const entry of normalized) {
      if (seen.has(entry.key)) throw new TypeError("Canonical JSON keys collide after NFC normalization.");
      seen.add(entry.key);
    }
    normalized.sort((a, b) => compareUtf8(a.key, b.key));
    return `{${normalized.map((entry) =>
      `${JSON.stringify(entry.key)}:${canonicalValue(entry.value)}`).join(",")}}`;
  }
  throw new TypeError("Canonical JSON does not support undefined, functions, or symbols.");
}

/** C1 §25.5 canonical JSON: NFC strings, UTF-8 key order, BigInt decimal strings. */
export function canonicalJson(value: unknown): string {
  return canonicalValue(value);
}

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/** Synchronous SHA-256 implementation so the pure resolver has no platform crypto dependency. */
export function sha256Hex(value: string): string {
  const source = new TextEncoder().encode(value);
  const bitLength = BigInt(source.length) * 8n;
  const paddedLength = Math.ceil((source.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(source);
  padded[source.length] = 0x80;
  let remainingBits = bitLength;
  for (let i = 0; i < 8; i += 1) {
    padded[paddedLength - 1 - i] = Number(remainingBits & 0xffn);
    remainingBits >>= 8n;
  }

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      words[i] = ((padded[j] << 24) | (padded[j + 1] << 16) | (padded[j + 2] << 8) | padded[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const x = words[i - 15];
      const y = words[i - 2];
      const sigma0 = rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3);
      const sigma1 = rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10);
      words[i] = (words[i - 16] + sigma0 + words[i - 7] + sigma1) >>> 0;
    }
    let a = hash[0], b = hash[1], c = hash[2], d = hash[3];
    let e = hash[4], f = hash[5], g = hash[6], h = hash[7];
    for (let i = 0; i < 64; i += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + SHA256_K[i] + words[i]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0; hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0; hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0; hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0; hash[7] = (hash[7] + h) >>> 0;
  }
  return Array.from(hash, (word) => word.toString(16).padStart(8, "0")).join("");
}

export function hashCombatInputSnapshot(
  snapshot: Omit<import("./types").CombatInputSnapshot, "snapshotHash">,
): string {
  const compareStack = (a: import("./types").UnitStack, b: import("./types").UnitStack): number =>
    compareUtf8(a.ownerFactionId, b.ownerFactionId)
    || compareUtf8(a.sourceTerritoryId, b.sourceTerritoryId)
    || compareUtf8(a.unitId, b.unitId)
    || compareUtf8(a.stackId, b.stackId);
  const normalized = {
    ...snapshot,
    command: {
      ...snapshot.command,
      participantCommandIds: [...snapshot.command.participantCommandIds].sort(compareUtf8),
    },
    attackerStacks: [...snapshot.attackerStacks].sort(compareStack),
    territory: {
      ...snapshot.territory,
      localGarrison: [...snapshot.territory.localGarrison].sort(compareStack),
    },
    fieldSupportStacks: [...snapshot.fieldSupportStacks].sort(compareStack),
  };
  return sha256Hex(canonicalJson(normalized));
}
