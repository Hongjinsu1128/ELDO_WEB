import type { GameState } from "./storage";

/**
 * World Chronicle (Phase 8.1): an append-only, serializable history of real
 * state transitions. Events are recorded at the rule function that performs the
 * transition; nothing is derived by diffing snapshots.
 */

export const CHRONICLE_CATEGORIES = ["military", "territorial", "political", "economic", "world"] as const;
export type ChronicleCategory = typeof CHRONICLE_CATEGORIES[number];

export type TributePolicyName = "generous" | "standard" | "harsh";

export interface ChronicleEventDataMap {
  /** primary = attacker, secondary = defender (absent for neutral defenders). */
  battle_resolved: {
    winner: "attacker" | "defender";
    captured: boolean;
    attackerLosses: number;
    defenderLosses: number;
  };
  /** primary = new owner, secondary = previous owner (absent when neutral). */
  territory_captured: { method: "conquest" | "neutral_claim" };
  coronation: Record<string, never>;
  grand_lord_promotion: Record<string, never>;
  /** primary = overlord, secondary = vassal. */
  vassalage_established: Record<string, never>;
  /** primary = overlord, secondary = vassal. */
  vassalage_ended: { reason: "independence" | "rebellion" };
  /** primary = overlord, secondary = vassal. */
  tribute_policy_changed: { from: TributePolicyName; to: TributePolicyName };
  /** primary = winner. */
  hegemony_victory: { controlledTerritoryCount: number; defeatedFactionIds: string[] };
}

export type ChronicleEventType = keyof ChronicleEventDataMap;

/** Category is derived from the type and therefore never stored. */
export const CHRONICLE_EVENT_CATEGORY: Record<ChronicleEventType, ChronicleCategory> = {
  battle_resolved: "military",
  territory_captured: "territorial",
  coronation: "political",
  grand_lord_promotion: "political",
  vassalage_established: "political",
  vassalage_ended: "political",
  tribute_policy_changed: "economic",
  hegemony_victory: "world",
};

export const CHRONICLE_EVENT_TYPES = Object.keys(CHRONICLE_EVENT_CATEGORY) as ChronicleEventType[];

interface ChronicleEventBase<T extends ChronicleEventType> {
  /** Deterministic, collision-safe: `chr_` + zero-padded seq. */
  id: string;
  /** 1-based position in the append-only log; strictly index + 1. */
  seq: number;
  type: T;
  /** state.elapsedSeconds when the transition happened; non-decreasing along the log. */
  atSeconds: number;
  primaryFactionId: string;
  /** Name snapshot at record time (history must not follow later renames). */
  primaryFactionName: string;
  secondaryFactionId?: string;
  secondaryFactionName?: string;
  territoryId?: string;
  /** Immutable human-readable location label captured when the event is recorded. */
  territoryName?: string;
  data: ChronicleEventDataMap[T];
}

export type ChronicleEvent = { [T in ChronicleEventType]: ChronicleEventBase<T> }[ChronicleEventType];

export type ChronicleDraft = {
  [T in ChronicleEventType]: {
    type: T;
    primaryFactionId: string;
    secondaryFactionId?: string | null;
    territoryId?: string;
    territoryName?: string;
    data: ChronicleEventDataMap[T];
  }
}[ChronicleEventType];

/** Stable descriptive label until canonical settlement names exist in the game domain. */
export function territorySnapshotName(kind: "capital" | "city" | "village" | "ruin", position: { x: number; y: number }): string {
  const kindName = kind === "capital" ? "수도" : kind === "city" ? "도시" : kind === "village" ? "마을" : "유적";
  return `${kindName} (${position.x}, ${position.y})`;
}

export function chronicleEventId(seq: number): string {
  return `chr_${String(seq).padStart(6, "0")}`;
}

/** Pure: returns a new state with the drafts appended in order. Throws on unknown factions. */
export function appendChronicle(state: GameState, drafts: readonly ChronicleDraft[]): GameState {
  if (drafts.length === 0) return state;
  const log = state.chronicle;
  const next: ChronicleEvent[] = [...log];
  let lastAt = log.length > 0 ? log[log.length - 1].atSeconds : 0;
  for (const draft of drafts) {
    const primary = state.factions.find((item) => item.id === draft.primaryFactionId);
    if (!primary) throw new Error(`Chronicle references unknown faction: ${draft.primaryFactionId}.`);
    const secondary = draft.secondaryFactionId
      ? state.factions.find((item) => item.id === draft.secondaryFactionId)
      : undefined;
    if (draft.secondaryFactionId && !secondary) {
      throw new Error(`Chronicle references unknown faction: ${draft.secondaryFactionId}.`);
    }
    const seq = next.length + 1;
    lastAt = Math.max(lastAt, state.elapsedSeconds);
    const event = {
      id: chronicleEventId(seq),
      seq,
      type: draft.type,
      atSeconds: lastAt,
      primaryFactionId: primary.id,
      primaryFactionName: primary.name,
      ...(secondary ? { secondaryFactionId: secondary.id, secondaryFactionName: secondary.name } : {}),
      ...(draft.territoryId ? { territoryId: draft.territoryId } : {}),
      ...(draft.territoryName ? { territoryName: draft.territoryName } : {}),
      data: draft.data,
    } as ChronicleEvent;
    next.push(event);
  }
  return { ...state, chronicle: next };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const POLICIES = ["generous", "standard", "harsh"];

function isEventData(type: ChronicleEventType, data: unknown): boolean {
  if (!isRecord(data)) return false;
  switch (type) {
    case "battle_resolved":
      return (data.winner === "attacker" || data.winner === "defender")
        && typeof data.captured === "boolean"
        && isNonNegativeInt(data.attackerLosses) && isNonNegativeInt(data.defenderLosses);
    case "territory_captured":
      return data.method === "conquest" || data.method === "neutral_claim";
    case "vassalage_ended":
      return data.reason === "independence" || data.reason === "rebellion";
    case "tribute_policy_changed":
      return POLICIES.includes(String(data.from)) && POLICIES.includes(String(data.to));
    case "hegemony_victory":
      return isNonNegativeInt(data.controlledTerritoryCount)
        && Array.isArray(data.defeatedFactionIds) && data.defeatedFactionIds.every(isNonEmptyString);
    default:
      return Object.keys(data).length === 0;
  }
}

const NEEDS_SECONDARY: ChronicleEventType[] = ["vassalage_established", "vassalage_ended", "tribute_policy_changed"];

export function isChronicleEvent(value: unknown): value is ChronicleEvent {
  if (!isRecord(value)) return false;
  if (!isNonEmptyString(value.type) || !(CHRONICLE_EVENT_TYPES as string[]).includes(value.type)) return false;
  const type = value.type as ChronicleEventType;
  return isNonNegativeInt(value.seq) && value.seq >= 1
    && value.id === chronicleEventId(value.seq as number)
    && typeof value.atSeconds === "number" && Number.isFinite(value.atSeconds) && value.atSeconds >= 0
    && isNonEmptyString(value.primaryFactionId) && isNonEmptyString(value.primaryFactionName)
    && (value.secondaryFactionId === undefined) === (value.secondaryFactionName === undefined)
    && (value.secondaryFactionId === undefined
      || isNonEmptyString(value.secondaryFactionId) && isNonEmptyString(value.secondaryFactionName))
    && (!NEEDS_SECONDARY.includes(type) || value.secondaryFactionId !== undefined)
    && (value.territoryId === undefined || isNonEmptyString(value.territoryId))
    && (value.territoryName === undefined || isNonEmptyString(value.territoryName))
    && isEventData(type, value.data);
}

/** Whole-log validation: per-event shape, seq === index + 1, and non-decreasing timestamps. */
export function isChronicleList(value: unknown): value is ChronicleEvent[] {
  if (!Array.isArray(value)) return false;
  let lastAt = 0;
  for (let index = 0; index < value.length; index += 1) {
    const event = value[index];
    if (!isChronicleEvent(event) || event.seq !== index + 1 || event.atSeconds < lastAt) return false;
    lastAt = event.atSeconds;
  }
  return true;
}

// ---- Read-side helpers (pure, used by UI and tests) ----

export interface ChronicleQuery {
  categories?: readonly ChronicleCategory[];
  factionId?: string;
}

export function eventInvolvesFaction(event: ChronicleEvent, factionId: string): boolean {
  return event.primaryFactionId === factionId || event.secondaryFactionId === factionId;
}

/** Returns matching events in chronological (log) order. */
export function queryChronicle(log: readonly ChronicleEvent[], query: ChronicleQuery = {}): ChronicleEvent[] {
  const categories = query.categories && query.categories.length > 0 ? query.categories : null;
  return log.filter((event) =>
    (!categories || categories.includes(CHRONICLE_EVENT_CATEGORY[event.type]))
    && (!query.factionId || eventInvolvesFaction(event, query.factionId)));
}

/** One-line summary built only from the stored snapshot names and data. */
export function describeChronicleEvent(event: ChronicleEvent): string {
  const a = event.primaryFactionName;
  const b = event.secondaryFactionName ?? "중립 세력";
  const where = event.territoryName ? ` (${event.territoryName})` : event.territoryId ? ` (${event.territoryId})` : "";
  switch (event.type) {
    case "battle_resolved":
      return `${a}이(가) ${b}와(과) 교전${where} — ${event.data.winner === "attacker" ? `${a} 승리` : `${b} 승리`}`
        + ` (손실 ${event.data.attackerLosses}/${event.data.defenderLosses})`;
    case "territory_captured":
      return event.secondaryFactionName
        ? `${a}이(가) ${event.secondaryFactionName}의 영토${where}를 점령`
        : `${a}이(가) 중립 영토${where}를 확보`;
    case "coronation": return `${a}이(가) 대관식을 치르고 왕이 됨`;
    case "grand_lord_promotion": return `${a}이(가) 대영주로 승급`;
    case "vassalage_established": return `${b}이(가) ${a}의 봉신이 됨`;
    case "vassalage_ended":
      return event.data.reason === "rebellion"
        ? `${b}이(가) ${a}에게 반란을 일으킴`
        : `${b}이(가) ${a}로부터 독립`;
    case "tribute_policy_changed": return `${a}이(가) ${b}의 조공 정책을 ${event.data.from}→${event.data.to}로 변경`;
    case "hegemony_victory": return `${a}이(가) 대륙 패권을 확립 (영토 ${event.data.controlledTerritoryCount}곳)`;
  }
}

/** In-game clock label from elapsed seconds, e.g. "1일 02:03". */
export function formatChronicleTime(atSeconds: number): string {
  const total = Math.floor(atSeconds);
  const day = Math.floor(total / 86400) + 1;
  const hh = String(Math.floor((total % 86400) / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  return `${day}일 ${hh}:${mm}`;
}
