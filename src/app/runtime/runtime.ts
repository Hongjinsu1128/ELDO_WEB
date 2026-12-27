import {
  createGameStore,
  createInitialState,
  exportGameState,
  importGameState,
  loadGame,
  saveGame,
  TURN_GAME_SECONDS,
  type AIFactionEvent,
  type BattleResolvedEvent,
  type GameStore,
  type LoadResult,
  type SaveAdapter,
  type SaveResult,
} from "../../core";
import { createIndexedDbSaveAdapter } from "../../infrastructure/persistence/indexeddb/indexedDbSaveAdapter";
import { createExternalStore, type ExternalStore } from "../../ui-state/externalStore";
import { createUiStore, type UiStore } from "../../ui-state/uiState";

export type RuntimeScreen = "loading" | "new-game" | "ready" | "error";
export type RuntimeSaveStatus = "idle" | "saving" | "saved" | "failed";
export type RuntimeGameSpeed = 1 | 2 | 4;

export interface TurnSummary {
  readonly completedTurn: number;
  readonly resourceChanges: Readonly<Record<"wood" | "stone" | "iron" | "food" | "gold", number>>;
  readonly battleCount: number;
  readonly aiEventCount: number;
  readonly completedTasks: readonly string[];
}

export interface RuntimeState {
  readonly screen: RuntimeScreen;
  readonly core: GameStore | null;
  readonly loadResult: LoadResult | null;
  readonly saveStatus: RuntimeSaveStatus;
  readonly saveResult: SaveResult | null;
  readonly turnSummary: TurnSummary | null;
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
  endTurn(): import("../../core").CommandResult;
  clearBattleNotifications(): void;
}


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
    turnSummary: null,
    paused: false,
    speed: 1,
    battleNotifications: [],
    battleHistory: [],
    vassalEvents: [],
  });
  const ui = createUiStore();

  const stopTimeLoop = (): void => {};
  const ensureTimeLoop = (): void => {};

  const boot = async (): Promise<void> => {
    stopTimeLoop();
    state.set({
      screen: "loading",
      core: null,
      loadResult: null,
      saveStatus: "idle",
      saveResult: null,
      turnSummary: null,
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
        turnSummary: null,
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
        turnSummary: null,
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
        turnSummary: null,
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
      turnSummary: null,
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
    ensureTimeLoop();
  };

  const setSpeed = (speed: RuntimeGameSpeed): void => {
    if (speed !== 1 && speed !== 2 && speed !== 4) return;
    const current = state.getSnapshot();
    if (current.screen !== "ready" || current.speed === speed) return;
    state.set({ ...current, speed });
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
      turnSummary: null, paused: false, speed: 1, battleNotifications: [], battleHistory: [], vassalEvents: [],
    });
    ensureTimeLoop();
    return true;
  };

  const clearTurnSummary = (): void => {
    const current = state.getSnapshot();
    if (current.turnSummary) state.set({ ...current, turnSummary: null });
  };

  const endTurn = (): import("../../core").CommandResult => {
    const current = state.getSnapshot();
    if (current.screen !== "ready" || !current.core) return { ok: false, reason: "rejected", detail: "게임이 준비되지 않았습니다." };
    const before = current.core.getSnapshot();
    const playerId = before.factions.find(f => !f.aiControlled)?.id;
    const resourceKeys = ["wood", "stone", "iron", "food", "gold"] as const;
    const totals = (game: typeof before) => resourceKeys.map(key => game.territories.reduce((sum, territory) => sum + (territory.ownerFactionId === playerId ? territory.economyState?.resources[key] ?? 0 : 0), 0));
    const previous = totals(before);
    const result = current.core.dispatch({ type: "AdvanceTurn" });
    if (result.ok) {
      const latest = state.getSnapshot();
      const after = current.core.getSnapshot();
      const next = totals(after);
      const resourceChanges = Object.fromEntries(resourceKeys.map((key, i) => [key, next[i] - previous[i]])) as Record<(typeof resourceKeys)[number], number>;
      const completedTasks: string[] = [];
      for (const oldTerritory of before.territories) {
        if (oldTerritory.ownerFactionId !== playerId || !oldTerritory.economyState) continue;
        const newTerritory = after.territories.find(t => t.id === oldTerritory.id);
        if (!newTerritory || newTerritory.ownerFactionId !== playerId || !newTerritory.economyState) continue;
        for (const entry of oldTerritory.economyState.buildingQueue) {
          if (!newTerritory.economyState.buildingQueue.some(q => q.id === entry.id) &&
              (newTerritory.combatState?.localBuildings[entry.buildingType] ?? 0) >= entry.targetLevel)
            completedTasks.push(`${oldTerritory.id}: ${entry.buildingType} Lv.${entry.targetLevel} 건설 완료`);
        }
        for (const entry of oldTerritory.economyState.unitQueue) {
          if (!newTerritory.economyState.unitQueue.some(q => q.id === entry.id) &&
              (newTerritory.combatState?.localGarrison[entry.unitType] ?? 0) -
              (oldTerritory.combatState?.localGarrison[entry.unitType] ?? 0) >= entry.quantity)
            completedTasks.push(`${oldTerritory.id}: ${entry.unitType} × ${entry.quantity} 모집 완료`);
        }
      }
      for (const convoy of before.resourceTransports ?? []) {
        if (convoy.status !== "outbound" || !before.territories.some(t => t.id === convoy.originSettlementId && t.ownerFactionId === playerId)) continue;
        const updated = (after.resourceTransports ?? []).find(t => t.id === convoy.id);
        if (!updated || updated.status !== "outbound")
          completedTasks.push(`${convoy.destinationSettlementId}: 자원 수송 도착`);
      }
      const turnSummary: TurnSummary = { completedTasks, completedTurn: Math.floor(before.elapsedSeconds / TURN_GAME_SECONDS) + 1, resourceChanges, battleCount: result.report?.events.length ?? 0, aiEventCount: result.report?.vassalEvents?.length ?? 0 };
      state.set({ ...latest, turnSummary, battleHistory: [...latest.battleHistory, ...(result.report?.events ?? [])], battleNotifications: [...latest.battleNotifications, ...(result.report?.events ?? [])], vassalEvents: [...latest.vassalEvents, ...(result.report?.vassalEvents ?? [])].slice(-50) });
    }
    return result;
  };

  const clearBattleNotifications = (): void => {
    const current = state.getSnapshot();
    if (current.battleNotifications.length === 0) return;
    state.set({ ...current, battleNotifications: [] });
  };

  return { state, ui, boot, startNewGame, save, exportSave, importSave, setPaused, setSpeed, endTurn, clearTurnSummary, clearBattleNotifications };
}
