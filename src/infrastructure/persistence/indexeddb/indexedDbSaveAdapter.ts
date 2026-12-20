import type { SaveAdapter, StorageReadResult, StorageWriteResult } from "../../../core";

const DATABASE_NAME = "eldoria-local";
const DATABASE_VERSION = 1;
const STORE_NAME = "saves";
const ACTIVE_SAVE_KEY = "active";

function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "QuotaExceededError";
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB open was blocked"));
  });
}

export function createIndexedDbSaveAdapter(): SaveAdapter {
  async function withDatabase<T>(operation: (database: IDBDatabase) => Promise<T>): Promise<T> {
    const database = await openDatabase();
    try {
      return await operation(database);
    } finally {
      database.close();
    }
  }

  return {
    async read(): Promise<StorageReadResult> {
      try {
        return await withDatabase((database) => new Promise((resolve) => {
          const transaction = database.transaction(STORE_NAME, "readonly");
          const request = transaction.objectStore(STORE_NAME).get(ACTIVE_SAVE_KEY);
          request.onsuccess = () => {
            const value: unknown = request.result;
            resolve(typeof value === "string" ? { kind: "found", data: value } : { kind: "empty" });
          };
          request.onerror = () => resolve({ kind: "unavailable" });
          transaction.onabort = () => resolve({ kind: "unavailable" });
        }));
      } catch {
        return { kind: "unavailable" };
      }
    },

    async write(data: string): Promise<StorageWriteResult> {
      try {
        return await withDatabase((database) => new Promise((resolve) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          transaction.objectStore(STORE_NAME).put(data, ACTIVE_SAVE_KEY);
          transaction.oncomplete = () => resolve({ kind: "ok" });
          transaction.onerror = () => resolve({
            kind: "failed",
            reason: isQuotaError(transaction.error) ? "quota" : "unknown",
          });
          transaction.onabort = () => resolve({
            kind: "failed",
            reason: isQuotaError(transaction.error) ? "quota" : "unknown",
          });
        }));
      } catch (error) {
        return { kind: "failed", reason: isQuotaError(error) ? "quota" : "unavailable" };
      }
    },

    async clear(): Promise<StorageWriteResult> {
      try {
        return await withDatabase((database) => new Promise((resolve) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          transaction.objectStore(STORE_NAME).delete(ACTIVE_SAVE_KEY);
          transaction.oncomplete = () => resolve({ kind: "ok" });
          transaction.onerror = () => resolve({ kind: "failed", reason: "unknown" });
          transaction.onabort = () => resolve({ kind: "failed", reason: "unknown" });
        }));
      } catch {
        return { kind: "failed", reason: "unavailable" };
      }
    },
  };
}
