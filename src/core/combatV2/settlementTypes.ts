import type { ResourceType } from "../types";
import type { CombatInputSnapshot, CombatResult, TerritoryCombatState, UnitStack, UnitStackState } from "./types";

export interface CombatFactionAccount {
  readonly factionId: string;
  readonly resourcesQ: Readonly<Record<ResourceType, bigint>>;
  readonly reservedResourcesQ: Readonly<Record<ResourceType, bigint>>;
}

export interface CombatStackReservation {
  readonly commandId: string;
  readonly previousState: UnitStackState;
  readonly previousCommandId: string | null;
}

export interface AppliedCombatRecord {
  readonly battleId: string;
  readonly snapshotHash: string;
  readonly canonicalOutputHash: string;
  readonly result: CombatResult;
}

export interface CombatChronicleEvent {
  readonly eventId: string;
  readonly eventType: "combat_resolved";
  readonly battleId: string;
  readonly commandId: string;
  readonly commandType: CombatInputSnapshot["command"]["commandType"];
  readonly territoryId: string;
  readonly resultCode: CombatResult["resultCode"];
  readonly winnerFactionId: string | null;
  readonly casualties: CombatResult["casualties"];
  readonly rulesetVersion: CombatResult["rulesetVersion"];
  readonly balanceParameterVersion: CombatResult["balanceParameterVersion"];
  readonly worldGenerationVersion: CombatInputSnapshot["worldGenerationVersion"];
  readonly snapshotHash: CombatResult["snapshotHash"];
  readonly canonicalOutputHash: CombatResult["canonicalOutputHash"];
  readonly gameSecondQ: bigint;
}

export interface CombatWorldState {
  readonly revision: number;
  readonly factions: Readonly<Record<string, CombatFactionAccount>>;
  readonly territories: Readonly<Record<string, TerritoryCombatState>>;
  readonly unitStacks: Readonly<Record<string, UnitStack>>;
  readonly reservations: Readonly<Record<string, CombatStackReservation>>;
  readonly territoryLocks: Readonly<Record<string, string>>;
  readonly appliedBattles: Readonly<Record<string, AppliedCombatRecord>>;
  readonly chronicle: readonly CombatChronicleEvent[];
}

export interface CombatApplyOutcome {
  readonly state: CombatWorldState;
  readonly idempotent: boolean;
}

export interface CombatLockOutcome {
  readonly state: CombatWorldState;
  readonly alreadyLocked: boolean;
}
