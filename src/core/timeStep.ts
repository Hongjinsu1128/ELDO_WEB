import type { GameSpeed } from "./economy";

/**
 * Upper bound of game seconds simulated by one `tickSimulation` call. AI decisions only
 * run at call boundaries (decision interval is 300 game seconds), so large frame deltas
 * must be split to keep AI/economy behavior independent of speed and frame rate.
 * PROVISIONAL (T-016 decision T1): changing it changes the outcome of a seeded game.
 */
export const TURN_GAME_SECONDS = 3600;

export const MAX_SIMULATION_STEP_GAME_SECONDS = 60;

/** Largest span one `AdvanceTick` command may advance (T7), in game seconds (one game day). */
export const MAX_ADVANCE_GAME_SECONDS = 86_400;

export function isGameSpeed(value: unknown): value is GameSpeed {
  return value === 1 || value === 5 || value === 20;
}

/**
 * Splits a game-second span into full steps followed by one remainder step, so every
 * step is at most MAX_SIMULATION_STEP_GAME_SECONDS and spans that are multiples of it
 * run on the same grid regardless of how the caller chunks them.
 */
export function planSimulationSteps(gameSeconds: number): number[] {
  if (!Number.isFinite(gameSeconds) || gameSeconds <= 0) {
    throw new Error("Game seconds must be a positive finite number.");
  }
  const steps: number[] = [];
  let remaining = gameSeconds;
  while (remaining > MAX_SIMULATION_STEP_GAME_SECONDS) {
    steps.push(MAX_SIMULATION_STEP_GAME_SECONDS);
    remaining -= MAX_SIMULATION_STEP_GAME_SECONDS;
  }
  if (remaining > 0) steps.push(remaining);
  return steps;
}
