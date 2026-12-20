import { useSyncExternalStore } from 'react';

interface Subscribable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

// Core Store와 ui-state 모두 쓰는 전체 스냅샷 구독 훅 (Phase 1: selector 미도입).
// store는 runtime이 한 번 생성한 안정된 인스턴스여야 하며, 컴포넌트별 생성 금지.
export function useStoreSnapshot<T>(store: Subscribable<T>): T {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
