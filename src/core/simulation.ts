import type { ImperialLegacyDefinition } from "./types";
import { tickEconomy, type GameSpeed } from "./economy";
import { tickQueues } from "./queues";
import { tickMarches, type MarchArrivalEvent } from "./march";
import { conquerNeutralTerritory } from "./legacy";
import { resolveMarchBattle } from "./combat";
import { tickAIFactions, type AIFactionEvent } from "./aiFactions";
import { recordHegemonyVictory } from "./victory";
import { awardCapturePrestige } from "./kingdom";
import type { GameState } from "./storage";
import { setTerritoryOwner } from "./tileTerritory";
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
  const queues = tickQueues(economy.state, gameSeconds);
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

    if (territory.ownerFactionId === null
      && (territory.kind === "village" || territory.kind === "ruin")) {
      if (territory.kind === "ruin"
        && !options.imperialLegacies?.some((legacy) => legacy.id === territory.imperialLegacyId)) {
        continue;
      }
      const result = conquerNeutralTerritory(state, {
        marchId: arrival.marchId,
        imperialLegacies: options.imperialLegacies,
      });
      state = result.claim ? awardCapturePrestige(result.state, arrival.factionId) : result.state;
      state = appendChronicle(state, [
        battleDraft(result.report, territory.id, arrival.factionId, null, result.claim !== null, territorySnapshotName(territory.kind, territory.position)),
        ...(result.claim ? [{
          type: "territory_captured" as const,
          primaryFactionId: arrival.factionId,
          territoryId: territory.id,
          territoryName: territorySnapshotName(territory.kind, territory.position),
          data: { method: "neutral_claim" as const },
        }] : []),
      ]);
      resolvedBattles.push({
        marchId: arrival.marchId,
        territoryId: territory.id,
        attackerFactionId: arrival.factionId,
        defenderFactionId: null,
        winner: result.report.winner,
        captured: result.claim !== null,
        attackerLosses: sumLosses(result.report.attacker.losses),
        defenderLosses: sumLosses(result.report.defender.losses),
      });
      continue;
    }

    if (territory.ownerFactionId !== null
      && territory.ownerFactionId !== arrival.factionId) {
      const result = resolveMarchBattle(state, { marchId: arrival.marchId });
      state = result.state;
      const captured = result.report.winner === "attacker";
      if (captured) {
        state = awardCapturePrestige(state, arrival.factionId);
        state = setTerritoryOwner(state, territory.id, arrival.factionId);
      }
      state = appendChronicle(state, [
        battleDraft(result.report, territory.id, arrival.factionId, territory.ownerFactionId, captured, territorySnapshotName(territory.kind, territory.position)),
        ...(captured ? [{
          type: "territory_captured" as const,
          primaryFactionId: arrival.factionId,
          secondaryFactionId: territory.ownerFactionId,
          territoryId: territory.id,
          territoryName: territorySnapshotName(territory.kind, territory.position),
          data: { method: "conquest" as const },
        }] : []),
      ]);
      resolvedBattles.push({
        marchId: arrival.marchId,
        territoryId: territory.id,
        attackerFactionId: arrival.factionId,
        defenderFactionId: territory.ownerFactionId,
        winner: result.report.winner,
        captured,
        attackerLosses: sumLosses(result.report.attacker.losses),
        defenderLosses: sumLosses(result.report.defender.losses),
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
