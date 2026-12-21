import type { ImperialLegacyDefinition } from "./types";
import { tickEconomy, type GameSpeed } from "./economy";
import { tickQueues } from "./queues";
import { tickResourceTransports } from "./resourceTransport";
import { tickMarches, type MarchArrivalEvent } from "./march";
import { claimTerritoryLegacy, conquerNeutralTerritory } from "./legacy";
import { resolveMarchCombatV2 } from "./combatV2/runtime";
import { tickAIFactions, type AIFactionEvent } from "./aiFactions";
import { recordHegemonyVictory } from "./victory";
import { awardCapturePrestige } from "./kingdom";
import type { GameState } from "./storage";
import { appendChronicle, territorySnapshotName, type ChronicleDraft } from "./chronicle";
import type { BattleReport } from "./combat";

const sumLosses = (losses: Record<string, number>): number =>
  Object.values(losses).reduce((total, count) => total + count, 0);

function battleDraft(
  report: BattleReport,
  territoryId: string,
  attackerFactionId: string,
  defenderFactionId: string | null,
  captured: boolean,
  territoryName: string,
): ChronicleDraft {
  return {
    type: "battle_resolved",
    primaryFactionId: attackerFactionId,
    secondaryFactionId: defenderFactionId,
    territoryId,
    territoryName,
    data: {
      winner: report.winner,
      captured,
      attackerLosses: sumLosses(report.attacker.losses),
      defenderLosses: sumLosses(report.defender.losses),
    },
  };
}

export interface SimulationTickOptions {
  dtSeconds: number;
  speed?: GameSpeed;
  imperialLegacies?: readonly ImperialLegacyDefinition[];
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
      // Ancient guardian unit IDs remain on the legacy bridge until their explicit
      // canonical V2 roster mapping is approved; ordinary villages use V2 below.
      if (!options.imperialLegacies?.some((legacy) => legacy.id === territory.imperialLegacyId)) continue;
      const legacyResult = conquerNeutralTerritory(state, {
        marchId: arrival.marchId,
        imperialLegacies: options.imperialLegacies,
      });
      state = legacyResult.claim ? awardCapturePrestige(legacyResult.state, arrival.factionId) : legacyResult.state;
      state = appendChronicle(state, [
        battleDraft(legacyResult.report, territory.id, arrival.factionId, null, legacyResult.claim !== null, territorySnapshotName(territory.kind, territory.position)),
        ...(legacyResult.claim ? [{
          type: "territory_captured" as const,
          primaryFactionId: arrival.factionId,
          territoryId: territory.id,
          territoryName: territorySnapshotName(territory.kind, territory.position),
          data: { method: "neutral_claim" as const },
        }] : []),
      ]);
      resolvedBattles.push({
        marchId: arrival.marchId, territoryId: territory.id, attackerFactionId: arrival.factionId,
        defenderFactionId: null, winner: legacyResult.report.winner, captured: legacyResult.claim !== null,
        attackerLosses: sumLosses(legacyResult.report.attacker.losses),
        defenderLosses: sumLosses(legacyResult.report.defender.losses),
      });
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

  const ai = tickAIFactions(state, 0);
  return {
    state: recordHegemonyVictory(ai.state),
    aiEvents: ai.events,
    arrivals: marches.events,
    resolvedBattles,
  };
}
