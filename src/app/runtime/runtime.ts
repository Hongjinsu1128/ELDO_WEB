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

export interface TurnTask {
  readonly category: "construction" | "recruitment" | "transport" | "combat" | "diplomacy";
  readonly message: string;
}

export interface TurnSummary {
  readonly completedTurn: number;
  readonly resourceChanges: Readonly<Record<"wood" | "stone" | "iron" | "food" | "gold", number>>;
  readonly battleCount: number;
  readonly aiEventCount: number;
  readonly completedTasks: readonly TurnTask[];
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
  clearTurnSummary(): void;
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


  const boot = async (): Promise<void> => {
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
  };

  const setPaused = (paused: boolean): void => {
    const current = state.getSnapshot();
    if (current.screen !== "ready" || current.paused === paused) return;
    state.set({ ...current, paused });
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
      const completedTasks: TurnTask[] = [];
      for (const completion of result.report?.queueCompletions ?? []) {
        if (completion.factionId !== playerId) continue;
        for (const entry of completion.completedBuildings)
          completedTasks.push({ category: "construction", message: `${completion.settlementId}: ${entry.buildingType} Lv.${entry.targetLevel} 건설 완료` });
        for (const entry of completion.completedUnits)
          completedTasks.push({ category: "recruitment", message: `${completion.settlementId}: ${entry.unitType} × ${entry.quantity} 모집 완료` });
      }
      for (const event of result.report?.transportEvents ?? []) {
        if (event.factionId !== playerId) continue;
        if (event.kind === "delivered") completedTasks.push({ category: "transport", message: `${event.settlementId}: 자원 수송 도착` });
        if (event.kind === "returned") completedTasks.push({ category: "transport", message: `${event.settlementId}: 자원 수송대 귀환` });
        if (event.kind === "lost") completedTasks.push({ category: "transport", message: `${event.settlementId}: 자원 수송 실패` });
      }
      for (const event of result.report?.events ?? []) {
        if (event.attackerFactionId !== playerId && event.defenderFactionId !== playerId) continue;
        completedTasks.push({ category: "combat", message: `${event.territoryId}: ${event.winner === "attacker" ? "공격군 승리" : "방어군 승리"}${event.captured ? " · 영토 점령" : ""} · 손실 공격군 ${event.attackerLosses} / 방어군 ${event.defenderLosses}` });
      }
      for (const event of result.report?.vassalEvents ?? []) {
        if (!("overlordFactionId" in event) || event.overlordFactionId !== playerId) continue;
        if (event.kind === "vassal_independence") completedTasks.push({ category: "diplomacy", message: `${event.vassalFactionId}: 독립` });
        if (event.kind === "vassal_rebellion") completedTasks.push({ category: "diplomacy", message: `${event.vassalFactionId}: 반란` });
        if (event.kind === "vassal_strike_refused") completedTasks.push({ category: "diplomacy", message: `${event.vassalFactionId}: 출정 거부` });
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
