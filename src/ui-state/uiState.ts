import { createExternalStore, type ExternalStore } from './externalStore';

export interface UiState {
  readonly selectedId: string | null;
}

export type UiStore = ExternalStore<UiState>;

export function createUiStore(): UiStore {
  return createExternalStore<UiState>({ selectedId: null });
}
