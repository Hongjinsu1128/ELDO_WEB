import {
  createGameStore,
  createInitialState,
  exportGameState,
  importGameState,
  loadGame,
  saveGame,
  type AIFactionEvent,
  type BattleResolvedEvent,
  type GameStore,
  type LoadResult,
  type SaveAdapter,
  type SaveResult,
} from "../../core";
import { isPlayerDefeated } from "../../core/victory";
import { createIndexedDbSaveAdapter } from "../../infrastructure/persistence/indexeddb/indexedDbSaveAdapter";
import { createExternalStore, type ExternalStore } from "../../ui-state/externalStore";
import { createUiStore, type UiStore } from "../../ui-state/uiState";

export type RuntimeScreen = "loading" | "new-game" | "ready" | "error";
export type RuntimeSaveStatus = "idle" | "saving" | "saved" | "failed";
export type RuntimeGameSpeed = 1 | 5 | 20;

export interface RuntimeState {
  readonly screen: RuntimeScreen;
  readonly core: GameStore | null;
  readonly loadResult: LoadResult | null;
  readonly saveStatus: RuntimeSaveStatus;
  readonly saveResult: SaveResult | null;
  readonly paused: boolean;
  readonly speed: RuntimeGameSpeed;
  readonly battleNotifications: readonly BattleResolvedEvent[];
  readonly battleHistory: readonly BattleResolvedEvent[];
  readonly vassalEvents: readonly AIFactionEvent[];
}

export interface Runtime {
  readonly state: ExternalStore<RuntimeState>;
  readonly ui: UiStore;
  boot(): Promise<void>;
  startNewGame(options?: { mapSize: import("../../core/newGame").MapSize; factionCount: number }): void;
  save(): Promise<SaveResult | null>;
  exportSave(): string | null;
  importSave(contents: string): Promise<boolean>;
  setPaused(paused: boolean): void;
  setSpeed(speed: RuntimeGameSpeed): void;
  clearBattleNotifications(): void;
}

const MAX_FRAME_DELTA_SECONDS = 5;
const FRAME_DISPATCH_INTERVAL_SECONDS = 0.25;

// 새 게임 시드는 Runtime이 정한다(Core는 시계/난수에 접근하지 않음).
function createWorldSeed(): string {
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffff).toString(36)}`;
}

export function createRuntime(adapter: SaveAdapter = createIndexedDbSaveAdapter()): Runtime {
  const state = createExternalStore<RuntimeState>({
    screen: "loading",
    core: null,
    loadResult: null,
    saveStatus: "idle",
    saveResult: null,
    paused: false,
    speed: 1,
    battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
  });
  const ui = createUiStore();

  let frameHandle: number | null = null;
  let lastFrameTimestamp: number | null = null;
  let accumulatedRealSeconds = 0;
  let loopCore: GameStore | null = null;

  const stopTimeLoop = (): void => {
    if (frameHandle !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(frameHandle);
    }
    frameHandle = null;
    lastFrameTimestamp = null;
    accumulatedRealSeconds = 0;
    loopCore = null;
  };

  const ensureTimeLoop = (): void => {
    const initial = state.getSnapshot();
    if (initial.screen !== "ready" || !initial.core || typeof window === "undefined") {
      stopTimeLoop();
      return;
    }
    if (loopCore !== initial.core) {
      stopTimeLoop();
      loopCore = initial.core;
    }
    if (frameHandle !== null) return;

    const onFrame = (timestamp: number): void => {
      frameHandle = null;
      const current = state.getSnapshot();
      if (current.screen !== "ready" || !current.core || current.core !== loopCore) {
        stopTimeLoop();
        return;
      }

      const campaign = current.core.getSnapshot();
      if (campaign.victory || isPlayerDefeated(campaign)) {
        state.set({ ...current, paused: true });
        stopTimeLoop();
        return;
      }

      if (lastFrameTimestamp === null) {
        lastFrameTimestamp = timestamp;
      } else {
        const frameDelta = Math.max(
          0,
          Math.min((timestamp - lastFrameTimestamp) / 1000, MAX_FRAME_DELTA_SECONDS),
        );
        lastFrameTimestamp = timestamp;

        if (current.paused) {
          accumulatedRealSeconds = 0;
        } else {
          accumulatedRealSeconds += frameDelta;
          if (accumulatedRealSeconds >= FRAME_DISPATCH_INTERVAL_SECONDS) {
            const dtSeconds = accumulatedRealSeconds;
            accumulatedRealSeconds = 0;
            const result = current.core.dispatch({
              type: "AdvanceTick",
              dtSeconds,
              speed: current.speed,
            });
            if (result.ok && (result.report?.events.length || result.report?.vassalEvents?.length)) {
              const latest = state.getSnapshot();
              const autoPause = current.speed === 20 && (result.report?.events.length ?? 0) > 0;
              state.set({
                ...latest,
                battleHistory: [...latest.battleHistory, ...(result.report?.events ?? [])],
                vassalEvents: [...latest.vassalEvents, ...(result.report?.vassalEvents ?? [])].slice(-50),
                ...(autoPause ? {
                  paused: true,
                  battleNotifications: [...latest.battleNotifications, ...(result.report?.events ?? [])],
                } : {}),
              });
              if (autoPause) {
                // Do not accumulate wall-clock time while the automatic pause is being applied.
                lastFrameTimestamp = null;
                accumulatedRealSeconds = 0;
              }
            }
          }
        }
      }

      frameHandle = window.requestAnimationFrame(onFrame);
    };

    frameHandle = window.requestAnimationFrame(onFrame);
  };

  const boot = async (): Promise<void> => {
    stopTimeLoop();
    state.set({
      screen: "loading",
      core: null,
      loadResult: null,
      saveStatus: "idle",
      saveResult: null,
      paused: false,
      speed: 1,
      battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
    });
    const result = await loadGame(adapter);
    if (result.kind === "loaded") {
      state.set({
        screen: "ready",
        core: createGameStore(result.state),
        loadResult: result,
        saveStatus: "idle",
        saveResult: null,
        paused: false,
        speed: 1,
        battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
      });
      ensureTimeLoop();
    } else if (result.kind === "not_found") {
      state.set({
        screen: "new-game",
        core: null,
        loadResult: result,
        saveStatus: "idle",
        saveResult: null,
        paused: false,
        speed: 1,
        battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
      });
    } else {
      state.set({
        screen: "error",
        core: null,
        loadResult: result,
        saveStatus: "idle",
        saveResult: null,
        paused: false,
        speed: 1,
        battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
      });
    }
  };

  const startNewGame = (options?: { mapSize: import("../../core/newGame").MapSize; factionCount: number }): void => {
    const current = state.getSnapshot();
    // A confirmed restart from the title screen is valid even when a save is already loaded.
    if (current.screen !== "new-game" && current.screen !== "ready") return;
    stopTimeLoop();
    state.set({
      screen: "ready",
      core: createGameStore(createInitialState({ seed: createWorldSeed(), ...options })),
      loadResult: { kind: "not_found" },
      saveStatus: "idle",
      saveResult: null,
      paused: false,
      speed: 1,
      battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
    });
    ensureTimeLoop();
  };

  const setPaused = (paused: boolean): void => {
    const current = state.getSnapshot();
    if (current.screen !== "ready" || current.paused === paused) return;
    state.set({ ...current, paused });
    // Do not count the time spent between the control click and the next animation frame.
    lastFrameTimestamp = null;
    accumulatedRealSeconds = 0;
    ensureTimeLoop();
  };

  const setSpeed = (speed: RuntimeGameSpeed): void => {
    if (speed !== 1 && speed !== 5 && speed !== 20) return;
    const current = state.getSnapshot();
    if (current.screen !== "ready" || current.speed === speed) return;
    state.set({ ...current, speed });
    lastFrameTimestamp = null;
    accumulatedRealSeconds = 0;
    ensureTimeLoop();
  };

  const save = async (): Promise<SaveResult | null> => {
    const current = state.getSnapshot();
    // Saving is available only after a loaded game or explicit new-game choice.
    if (current.screen !== "ready" || !current.core || current.saveStatus === "saving") return null;

    state.set({ ...current, saveStatus: "saving", saveResult: null });
    const result = await saveGame(adapter, current.core.getSnapshot());
    state.set({
      ...state.getSnapshot(),
      saveStatus: result.kind === "saved" ? "saved" : "failed",
      saveResult: result,
    });
    return result;
  };

  const exportSave = (): string | null => {
    const current = state.getSnapshot();
    if (current.screen !== "ready" || !current.core) return null;
    try { return exportGameState(current.core.getSnapshot()); } catch { return null; }
  };

  const importSave = async (contents: string): Promise<boolean> => {
    const current = state.getSnapshot();
    if (current.screen !== "ready" || !current.core || current.saveStatus === "saving") return false;
    let imported;
    try { imported = importGameState(contents); } catch { return false; }
    const result = await saveGame(adapter, imported);
    if (result.kind !== "saved") return false;
    stopTimeLoop();
    state.set({
      ...state.getSnapshot(), screen: "ready", core: createGameStore(imported),
      loadResult: { kind: "loaded", state: imported }, saveStatus: "saved", saveResult: result,
      paused: true, speed: 1, battleNotifications: [], battleHistory: [], vassalEvents: [],
    });
    ensureTimeLoop();
    return true;
  };

  const clearBattleNotifications = (): void => {
    const current = state.getSnapshot();
    if (current.battleNotifications.length === 0) return;
    state.set({ ...current, battleNotifications: [] });
  };

  return { state, ui, boot, startNewGame, save, exportSave, importSave, setPaused, setSpeed, clearBattleNotifications };
}
