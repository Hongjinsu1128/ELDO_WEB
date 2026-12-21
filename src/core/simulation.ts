import type { ImperialLegacyDefinition } from "./types";
import { tickEconomy, type GameSpeed } from "./economy";
import { tickQueues } from "./queues";
import { tickResourceTransports } from "./resourceTransport";
import { tickMarches, type MarchArrivalEvent } from "./march";
import { ANCIENT_GUARDIAN_COUNT, claimTerritoryLegacy } from "./legacy";
import { resolveMarchCombatV2 } from "./combatV2/runtime";
import { tickAIFactions, type AIFactionEvent, type AITemperamentRuntimeOptions } from "./aiFactions";
import { recordHegemonyVictory } from "./victory";
import { awardCapturePrestige } from "./kingdom";
import type { GameState } from "./storage";
import { appendChronicle, territorySnapshotName } from "./chronicle";
export interface SimulationTickOptions {
  dtSeconds: number;
  speed?: GameSpeed;
  imperialLegacies?: readonly ImperialLegacyDefinition[];\n  /** Opt-in deterministic AI personality settings; omitted in normal play until D-T1(B). */\n  aiTemperament?: AITemperamentRuntimeOptions;
}

export interface SimulationTickResult {
  state: GameState;
  aiEvents: AIFactionEvent[];
  arrivals: MarchArrivalEvent[];
  resolvedBattles: Array<{
    marchId: string;
    territoryId: string;
    attackerFactionId: string;
    defenderFactionId: string | null;
    winner: "attacker" | "defender";
    captured: boolean;
    attackerLosses: number;
    defenderLosses: number;
  }>;
}

/**
 * Runs one deterministic game step in a single, documented order:
 * economy clock -> production queues -> march timers -> arrival combat/capture
 * -> AI decisions. New AI marches therefore begin moving on the next tick.
 */
export function tickSimulation(
  initialState: GameState,
  options: SimulationTickOptions,
): SimulationTickResult {
  const speed = options.speed ?? 1;
  if (!Number.isFinite(options.dtSeconds) || options.dtSeconds < 0) {
    throw new Error("Simulation delta must be a finite, non-negative number of seconds.");
  }

  const economy = tickEconomy(initialState, options.dtSeconds, speed);
  const gameSeconds = options.dtSeconds * speed;
  const transportState = tickResourceTransports(economy.state, gameSeconds);
  const queues = tickQueues(transportState, gameSeconds);
  const marches = tickMarches(queues.state, options.dtSeconds, speed);

  let state = marches.state;
  const resolvedBattles: SimulationTickResult["resolvedBattles"] = [];

  for (const arrival of marches.events) {
    if (arrival.kind !== "destination_reached") continue;
    const march = state.marches.find((item) => item.id === arrival.marchId);
    if (!march) continue;
    const territory = state.territories.find((item) =>
      item.position.x === arrival.position.x && item.position.y === arrival.position.y);
    if (!territory) continue;

    if (territory.ownerFactionId === null && territory.kind === "ruin") {
      const legacy = options.imperialLegacies?.find((item) => item.id === territory.imperialLegacyId);
      if (!legacy) continue;
      const combat = resolveMarchCombatV2(state, arrival.marchId, territory.id, {
        quantity: ANCIENT_GUARDIAN_COUNT,
      });
      const claimed = combat.winner === "attacker"
        ? claimTerritoryLegacy(combat.state, arrival.factionId, territory.id, options.imperialLegacies)
        : null;
      state = claimed ? awardCapturePrestige(claimed.state, arrival.factionId) : combat.state;
      const territoryName = territorySnapshotName(territory.kind, territory.position);
      state = appendChronicle(state, [
        {
          type: "battle_resolved", primaryFactionId: arrival.factionId, territoryId: territory.id, territoryName,
          data: { winner: combat.winner, captured: claimed !== null, attackerLosses: combat.attackerLosses, defenderLosses: combat.defenderLosses },
        },
        ...(claimed ? [{ type: "territory_captured" as const, primaryFactionId: arrival.factionId,
          territoryId: territory.id, territoryName, data: { method: "neutral_claim" as const } }] : []),
      ]);
      resolvedBattles.push({ marchId: arrival.marchId, territoryId: territory.id,
        attackerFactionId: arrival.factionId, defenderFactionId: null, winner: combat.winner,
        captured: claimed !== null, attackerLosses: combat.attackerLosses, defenderLosses: combat.defenderLosses });
      continue;
    }

    if ((territory.ownerFactionId === null && territory.kind === "village")
      || (territory.ownerFactionId !== null && territory.ownerFactionId !== arrival.factionId)) {
      const combat = resolveMarchCombatV2(state, arrival.marchId, territory.id);
      if (combat.captured && combat.defenderFactionId === null && territory.kind === "village") {
        const claimed = claimTerritoryLegacy(combat.state, arrival.factionId, territory.id, options.imperialLegacies);
        state = awardCapturePrestige(claimed.state, arrival.factionId);
      } else {
        state = combat.captured ? awardCapturePrestige(combat.state, arrival.factionId) : combat.state;
      }
      const territoryName = territorySnapshotName(territory.kind, territory.position);
      state = appendChronicle(state, [
        {
          type: "battle_resolved",
          primaryFactionId: arrival.factionId,
          ...(combat.defenderFactionId ? { secondaryFactionId: combat.defenderFactionId } : {}),
          territoryId: territory.id,
          territoryName,
          data: {
            winner: combat.winner,
            captured: combat.captured,
            attackerLosses: combat.attackerLosses,
            defenderLosses: combat.defenderLosses,
          },
        },
        ...(combat.captured ? [{
          type: "territory_captured" as const,
          primaryFactionId: arrival.factionId,
          ...(combat.defenderFactionId ? { secondaryFactionId: combat.defenderFactionId } : {}),
          territoryId: territory.id,
          territoryName,
          data: { method: combat.defenderFactionId ? "conquest" as const : "neutral_claim" as const },
        }] : []),
      ]);
      resolvedBattles.push({
        marchId: arrival.marchId,
        territoryId: territory.id,
        attackerFactionId: arrival.factionId,
        defenderFactionId: combat.defenderFactionId,
        winner: combat.winner,
        captured: combat.captured,
        attackerLosses: combat.attackerLosses,
        defenderLosses: combat.defenderLosses,
      });
    }
  }

  const ai = tickAIFactions(state, 0, options.aiTemperament);
  return {
    state: recordHegemonyVictory(ai.state),
    aiEvents: ai.events,
    arrivals: marches.events,
    resolvedBattles,
  };
}
