import type { CombatChronicleEvent } from "./settlementTypes";
import type { CombatInputSnapshot, CombatResult } from "./types";

/** Single canonical Chronicle projection shared by settlement and every downstream consumer. */
export function createCombatChronicleEvent(
  input: CombatInputSnapshot,
  result: CombatResult,
): CombatChronicleEvent {
  if (input.battleId !== result.battleId || input.snapshotHash !== result.snapshotHash
    || input.command.commandId !== result.initiatingCommandId) {
    throw new Error("Cannot record Chronicle event from mismatched combat input/result.");
  }
  return {
    eventId: result.battleId,
    eventType: "combat_resolved",
    battleId: result.battleId,
    commandId: input.command.commandId,
    commandType: input.command.commandType,
    territoryId: input.territory.territoryId,
    resultCode: result.resultCode,
    winnerFactionId: result.winnerFactionId,
    casualties: result.casualties,
    rulesetVersion: result.rulesetVersion,
    balanceParameterVersion: result.balanceParameterVersion,
    worldGenerationVersion: input.worldGenerationVersion,
    snapshotHash: result.snapshotHash,
    canonicalOutputHash: result.canonicalOutputHash,
    gameSecondQ: input.command.arrivalGameSecondQ,
  };
}
