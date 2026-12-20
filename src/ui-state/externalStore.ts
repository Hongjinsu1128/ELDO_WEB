// 프론트 전용 표현 상태용 작은 외부 스토어. Core Store와 같은 subscribe/getSnapshot 규약.
// 표현 상태만 담는다. 게임 규칙에 영향을 주는 값 금지. 저장 대상 아님.
export interface ExternalStore<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  set(next: T): void;
}

export function createExternalStore<T>(initial: T): ExternalStore<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      if (Object.is(next, state)) return;
      state = next;
      for (const l of [...listeners]) l();
    },
  };
}
