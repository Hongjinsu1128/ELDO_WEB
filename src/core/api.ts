/**
 * Public store/persistence contract for UI and runtime consumers.
 * Rule modules remain pure TypeScript; this layer exposes typed commands.
 */
import type { GameSpeed, MarketResource } from "./economy";
import type { BuildingType, UnitType } from "./types";
import type { GameState, VictoryState } from "./storage";
import type { ResourceAmounts } from "./types";
import type { AIFactionEvent } from "./aiFactions";

export type { GameState, VictoryState };

export type Command =
  | { readonly type: "AdvanceTurn" }
  | { readonly type: "AdvanceTick"; readonly dtSeconds: number; readonly speed?: GameSpeed }
  | { readonly type: "Coronate"; readonly factionId: string }
  | { readonly type: "PromoteToGrandLord"; readonly factionId: string }
  | { readonly type: "EstablishVassalage"; readonly overlordFactionId: string; readonly vassalFactionId: string }
  | { readonly type: "RequestJointAttack"; readonly overlordFactionId: string; readonly targetTerritoryId: string }
  | { readonly type: "SetVassalTributePolicy"; readonly overlordFactionId: string; readonly vassalFactionId: string; readonly policy: "generous" | "standard" | "harsh" }
  | { readonly type: "ExchangeMarketResources"; readonly factionId: string; readonly resource: MarketResource; readonly lots: number; readonly settlementId?: string }
  | { readonly type: "DispatchResourceTransport"; readonly factionId: string; readonly originSettlementId: string; readonly destinationSettlementId: string; readonly cargo: Partial<ResourceAmounts>; readonly transportId: string }
  | { readonly type: "EnqueueBuilding"; readonly factionId: string; readonly buildingType: BuildingType; readonly queueId: string; readonly settlementId?: string }
  | { readonly type: "EnqueueUnitTraining"; readonly factionId: string; readonly unitType: UnitType | string; readonly quantity: number; readonly queueId: string; readonly settlementId?: string }
  | { readonly type: "DispatchMarch"; readonly factionId: string; readonly targetTerritoryId: string; readonly units: Partial<Record<UnitType | string, number>>; readonly marchId: string; readonly originTerritoryId?: string; readonly combatOrder?: "raid" | "skirmish" | "assault" };

export interface BattleResolvedEvent {
  readonly type: "battle_resolved";
  readonly marchId: string;
  readonly territoryId: string;
  readonly attackerFactionId: string;
  readonly defenderFactionId: string | null;
  readonly winner: "attacker" | "defender";
  readonly captured: boolean;
  readonly attackerLosses: number;
  readonly defenderLosses: number;
}

export interface CommandReport {
  readonly events: readonly BattleResolvedEvent[];
  readonly transportEvents?: readonly import("./resourceTransport").ResourceTransportEvent[];
  readonly queueCompletions?: readonly import("./queues").QueueCompletion[];
  readonly vassalEvents?: readonly AIFactionEvent[];
}

export type CommandResult =
  | { readonly ok: true; readonly report?: CommandReport }
  | {
    readonly ok: false;
    readonly reason: "invalid_command" | "invalid_state" | "rejected";
    readonly detail?: string;
  };

export interface GameStore {
  getSnapshot(): GameState;
  subscribe(listener: () => void): () => void;
  dispatch(command: Command): CommandResult;
}

export type StorageReadResult =
  | { readonly kind: "found"; readonly data: string }
  | { readonly kind: "empty" }
  | { readonly kind: "unavailable" };

export type StorageWriteResult =
  | { readonly kind: "ok" }
  | { readonly kind: "failed"; readonly reason: "quota" | "unavailable" | "unknown" };

export interface SaveAdapter {
  read(): Promise<StorageReadResult>;
  write(data: string): Promise<StorageWriteResult>;
  clear(): Promise<StorageWriteResult>;
}

export type LoadResult =
  | { readonly kind: "loaded"; readonly state: GameState; readonly migratedFrom?: number }
  | { readonly kind: "not_found" }
  | { readonly kind: "corrupt"; readonly stage: "parse" | "validate" | "migrate" }
  | { readonly kind: "unsupported_version"; readonly found: number; readonly supportedMax: number }
  | { readonly kind: "storage_unavailable" };

export type SaveResult =
  | { readonly kind: "saved" }
  | { readonly kind: "failed"; readonly reason: "serialize" | "quota" | "storage_unavailable" | "unknown" };
