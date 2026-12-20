import { useRuntime } from "../../app/runtime/RuntimeContext";
import { useStoreSnapshot } from "./useStoreSnapshot";
import type { GameState } from "../../core";
import type { UiState } from "../../ui-state/uiState";

export function useGameSnapshot(): GameState {
  const runtime = useRuntime();
  const core = useStoreSnapshot(runtime.state).core;
  if (!core) throw new Error("GameStore is not ready");
  return useStoreSnapshot(core);
}

export function useUiState(): UiState {
  return useStoreSnapshot(useRuntime().ui);
}
