import type { ImperialLegacyDefinition } from "./types";
import { establishVassalage, requestJointAttack, setVassalTributePolicy, type AIFactionEvent } from "./aiFactions";
import type { BattleResolvedEvent, Command, CommandReport, CommandResult, GameState, GameStore } from "./api";
import { performCoronation, performGrandLordPromotion } from "./kingdom";
import { dispatchMarchToTerritory } from "./march";
import { enqueueBuilding, enqueueUnitTraining } from "./queues";
import { exchangeMarketResources } from "./economy";
import { dispatchResourceTransport } from "./resourceTransport";
import { tickSimulation } from "./simulation";
import { isGameState } from "./storage";
import { isGameSpeed, MAX_ADVANCE_GAME_SECONDS, planSimulationSteps } from "./timeStep";
import { generateWorld } from "./worldGen";
import { isPlayerDefeated } from "./victory";

export function isValidGameState(value: unknown): value is GameState {
  return isGameState(value);
}

function freezeSnapshot(state: GameState): GameState {
  return Object.freeze(state);
}

function reduce(
  state: GameState,
  command: Command,
  imperialLegacies: readonly ImperialLegacyDefinition[],
): { state: GameState; report?: CommandReport } | { error: CommandResult & { ok: false } } {
  try {
    switch (command.type) {
      case "AdvanceTick": {
        const speed = command.speed ?? 1;
        if (!Number.isFinite(command.dtSeconds) || command.dtSeconds <= 0) {
          return { error: { ok: false, reason: "invalid_command", detail: "dtSeconds must be a positive finite number." } };
        }
        if (!isGameSpeed(speed)) {
          return { error: { ok: false, reason: "invalid_command", detail: "speed must be 1, 5, or 20." } };
        }
        const gameSeconds = command.dtSeconds * speed;
        if (gameSeconds > MAX_ADVANCE_GAME_SECONDS) {
          return { error: { ok: false, reason: "invalid_command", detail: `One AdvanceTick may not exceed ${MAX_ADVANCE_GAME_SECONDS} game seconds.` } };
        }
        let next = state;
        const events: BattleResolvedEvent[] = [];
        const vassalEvents: AIFactionEvent[] = [];
        for (const stepSeconds of planSimulationSteps(gameSeconds)) {
          const tick = tickSimulation(next, { dtSeconds: stepSeconds, speed: 1, imperialLegacies });
          next = tick.state;
          vassalEvents.push(...tick.aiEvents);
          if (next.victory || isPlayerDefeated(next)) break;
          for (const battle of tick.resolvedBattles) {
            events.push({
              type: "battle_resolved",
              marchId: battle.marchId,
              territoryId: battle.territoryId,
              attackerFactionId: battle.attackerFactionId,
              defenderFactionId: battle.defenderFactionId,
              winner: battle.winner,
              captured: battle.captured,
              attackerLosses: battle.attackerLosses,
              defenderLosses: battle.defenderLosses,
            });
          }
        }
        return { state: next, ...(events.length > 0 || vassalEvents.length > 0
          ? { report: { events, ...(vassalEvents.length > 0 ? { vassalEvents } : {}) } } : {}) };
      }
      case "Coronate":
        return { state: performCoronation(state, command.factionId) };
      case "PromoteToGrandLord":
        return { state: performGrandLordPromotion(state, command.factionId) };
      case "EstablishVassalage":
        return { state: establishVassalage(state, command.overlordFactionId, command.vassalFactionId) };
      case "RequestJointAttack":
        return { state: requestJointAttack(state, command.overlordFactionId, command.targetTerritoryId) };
      case "SetVassalTributePolicy":
        return { state: setVassalTributePolicy(state, command.overlordFactionId, command.vassalFactionId, command.policy) };
      case "ExchangeMarketResources":
        return { state: exchangeMarketResources(state, command.factionId, command.resource, command.lots, command.settlementId) };
      case "DispatchResourceTransport":
        return { state: dispatchResourceTransport(state, command.factionId, command.originSettlementId,
          command.destinationSettlementId, command.cargo, command.transportId) };
      case "EnqueueBuilding":
        return { state: enqueueBuilding(state, command.factionId, command.buildingType, command.queueId, command.settlementId) };
      case "EnqueueUnitTraining":
        return { state: enqueueUnitTraining(state, command.factionId, command.unitType, command.quantity, command.queueId, command.settlementId) };
      case "DispatchMarch": {
        return {
          state: dispatchMarchToTerritory(state, {
            id: command.marchId,
            factionId: command.factionId,
            targetTerritoryId: command.targetTerritoryId,
            originTerritoryId: command.originTerritoryId,
            combatOrder: command.combatOrder,
            units: command.units,
          }),
        };
      }
      default:
        return { error: { ok: false, reason: "invalid_command" } };
    }
  } catch (error) {
    return { error: { ok: false, reason: "rejected", detail: error instanceof Error ? error.message : String(error) } };
  }
}

export function createGameStore(initialState: GameState): GameStore {
  if (!isValidGameState(initialState)) throw new TypeError("Invalid initial GameState");
  // A recorded campaign victory is terminal: preserve the result and prevent further simulation or commands.
  const imperialLegacies = generateWorld(initialState.worldSeed).ruins.map((ruin) => ruin.imperialLegacy);
  let snapshot = freezeSnapshot(initialState);
  let notifying = false;
  const listeners = new Set<() => void>();
  const getSnapshot = (): GameState => snapshot;
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    let subscribed = true;
    return () => {
      if (!subscribed) return;
      subscribed = false;
      listeners.delete(listener);
    };
  };
  const dispatch = (command: Command): CommandResult => {
    if (notifying) throw new Error("dispatch cannot be called from a store listener");
    if (snapshot.victory) {
      return { ok: false, reason: "invalid_command", detail: "The campaign has ended in victory; start a new campaign to continue playing." };
    }
    if (isPlayerDefeated(snapshot)) {
      return { ok: false, reason: "invalid_command", detail: "The player faction has been eliminated; start a new campaign to continue playing." };
    }
    const outcome = reduce(snapshot, command, imperialLegacies);
    if ("error" in outcome) return outcome.error;
    if (!isValidGameState(outcome.state)) {
      return { ok: false, reason: "invalid_state", detail: "Rule result failed GameState validation." };
    }
    if (outcome.state === snapshot) {
      return { ok: true, ...("report" in outcome && outcome.report ? { report: outcome.report } : {}) };
    }
    snapshot = freezeSnapshot(outcome.state);
    notifying = true;
    let firstError: unknown;
    try {
      for (const listener of [...listeners]) {
        try { listener(); } catch (error) { firstError ??= error; }
      }
    } finally {
      notifying = false;
    }
    if (firstError !== undefined) throw firstError;
    return { ok: true, ...("report" in outcome && outcome.report ? { report: outcome.report } : {}) };
  };
  return Object.freeze({ getSnapshot, subscribe, dispatch });
}
