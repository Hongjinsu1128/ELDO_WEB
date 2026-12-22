import type { Command } from "./api";
import type { GameState } from "./storage";
import { isGameState } from "./storage";
import { dispatchMarchToTerritory } from "./march";
import { enqueueBuilding, enqueueUnitTraining } from "./queues";
import { dispatchResourceTransport } from "./resourceTransport";

/** Commands whose validation and state transitions must be identical for players and AI. */
export type FactionCommand = Extract<Command,
  | { readonly type: "DispatchResourceTransport" }
  | { readonly type: "EnqueueBuilding" }
  | { readonly type: "EnqueueUnitTraining" }
  | { readonly type: "DispatchMarch" }
>;

export type FactionCommandExecution =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly detail: string };

/**
 * The single validated execution boundary for player and AI settlement/military
 * commands. Callers may choose orders, but cannot bypass rule validation or
 * canonical GameState validation when applying them.
 */
export function executeFactionCommand(
  state: GameState,
  command: FactionCommand,
): FactionCommandExecution {
  try {
    let next: GameState = state;
    switch (command.type) {
      case "DispatchResourceTransport":
        next = dispatchResourceTransport(state, command.factionId,
          command.originSettlementId, command.destinationSettlementId,
          command.cargo, command.transportId);
        break;
      case "EnqueueBuilding":
        next = enqueueBuilding(state, command.factionId, command.buildingType,
          command.queueId, command.settlementId);
        break;
      case "EnqueueUnitTraining":
        next = enqueueUnitTraining(state, command.factionId, command.unitType,
          command.quantity, command.queueId, command.settlementId);
        break;
      case "DispatchMarch":
        next = dispatchMarchToTerritory(state, {
          id: command.marchId,
          factionId: command.factionId,
          targetTerritoryId: command.targetTerritoryId,
          originTerritoryId: command.originTerritoryId,
          combatOrder: command.combatOrder,
          units: command.units,
        });
        break;
    }
    if (!isGameState(next)) {
      return { ok: false, detail: "Rule result failed GameState validation." };
    }
    return { ok: true, state: next };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}
