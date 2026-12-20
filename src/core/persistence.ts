import type { GameState, LoadResult, SaveAdapter, SaveResult } from "./api";
import { GAME_STATE_SCHEMA_VERSION, isGameState, migrateGameState, serializeGameState } from "./storage";

/**
 * Loads through the injected port. The save envelope/format stays private to Core:
 * callers only see a discriminated LoadResult and never parse the stored string.
 */
export async function loadGame(adapter: SaveAdapter): Promise<LoadResult> {
  let read;
  try {
    read = await adapter.read();
  } catch {
    return { kind: "storage_unavailable" };
  }
  if (read.kind === "unavailable") return { kind: "storage_unavailable" };
  if (read.kind === "empty") return { kind: "not_found" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(read.data);
  } catch {
    return { kind: "corrupt", stage: "parse" };
  }
  if (typeof parsed !== "object" || parsed === null) return { kind: "corrupt", stage: "validate" };
  const envelope = parsed as Record<string, unknown>;
  if (envelope.format !== "eldoria-save") return { kind: "corrupt", stage: "validate" };

  const version = envelope.version;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    return { kind: "corrupt", stage: "validate" };
  }
  if (version > GAME_STATE_SCHEMA_VERSION) {
    return { kind: "unsupported_version", found: version, supportedMax: GAME_STATE_SCHEMA_VERSION };
  }
  try {
    const state = version < GAME_STATE_SCHEMA_VERSION
      ? migrateGameState(envelope.state, version)
      : envelope.state;
    if (!isGameState(state)) return { kind: "corrupt", stage: "validate" };
    return { kind: "loaded", state: Object.freeze(state as GameState), ...(version < GAME_STATE_SCHEMA_VERSION ? { migratedFrom: version } : {}) };
  } catch {
    return { kind: "corrupt", stage: "migrate" };
  }
}

export async function saveGame(adapter: SaveAdapter, state: GameState): Promise<SaveResult> {
  let data: string;
  try {
    data = serializeGameState(state);
  } catch {
    return { kind: "failed", reason: "serialize" };
  }

  let write;
  try {
    write = await adapter.write(data);
  } catch {
    return { kind: "failed", reason: "unknown" };
  }
  if (write.kind === "ok") return { kind: "saved" };
  if (write.reason === "quota") return { kind: "failed", reason: "quota" };
  if (write.reason === "unavailable") return { kind: "failed", reason: "storage_unavailable" };
  return { kind: "failed", reason: "unknown" };
}
