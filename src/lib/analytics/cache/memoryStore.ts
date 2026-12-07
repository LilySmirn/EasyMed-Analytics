import type { CacheEntry, CacheStore } from "@/lib/analytics/cache/types";

type NamespaceMap = Map<string, CacheEntry<unknown>>;

type MemoryCacheState = {
    namespaces: Map<string, NamespaceMap>;
};

const GLOBAL_KEY = "__easymedAnalyticsMemoryCache__";

type GlobalWithMemoryCache = typeof globalThis & {
    [GLOBAL_KEY]?: MemoryCacheState;
};

function getState(): MemoryCacheState {
    const globalStore = globalThis as GlobalWithMemoryCache;
    if (!globalStore[GLOBAL_KEY]) {
        globalStore[GLOBAL_KEY] = {
            namespaces: new Map(),
        };
    }
    return globalStore[GLOBAL_KEY]!;
}

function getNamespaceMap(namespace: string): NamespaceMap {
    const state = getState();
    let map = state.namespaces.get(namespace);
    if (!map) {
        map = new Map();
        state.namespaces.set(namespace, map);
    }
    return map;
}

function isExpired(entry: CacheEntry<unknown>): boolean {
    return typeof entry.expiresAt === "number" && entry.expiresAt > 0 && Date.now() >= entry.expiresAt;
}

/**
 * Process-local CacheStore backed by globalThis.
 * Survives across route modules in one Node process; not shared across Vercel isolates.
 */
export function createMemoryCacheStore(): CacheStore {
    return {
        get<T>(namespace: string, key: string): CacheEntry<T> | null {
            const map = getNamespaceMap(namespace);
            const entry = map.get(key);
            if (!entry) return null;
            if (isExpired(entry)) {
                map.delete(key);
                return null;
            }
            return entry as CacheEntry<T>;
        },

        set<T>(namespace: string, key: string, value: T, options?: { ttlMs?: number | null }) {
            const ttlMs = options?.ttlMs;
            const updatedAt = Date.now();
            const expiresAt =
                typeof ttlMs === "number" && ttlMs > 0 ? updatedAt + ttlMs : null;
            getNamespaceMap(namespace).set(key, {
                value,
                updatedAt,
                expiresAt,
            });
        },

        delete(namespace: string, key: string) {
            getNamespaceMap(namespace).delete(key);
        },

        clearNamespace(namespace: string) {
            getState().namespaces.delete(namespace);
        },

        keys(namespace: string): string[] {
            const map = getState().namespaces.get(namespace);
            if (!map) return [];
            const result: string[] = [];
            Array.from(map.entries()).forEach(([key, entry]) => {
                if (isExpired(entry)) {
                    map.delete(key);
                    return;
                }
                result.push(key);
            });
            return result;
        },
    };
}

/** Shared default store for analytics caches in this process. */
let defaultStore: CacheStore | null = null;

export function getDefaultAnalyticsCacheStore(): CacheStore {
    if (!defaultStore) {
        defaultStore = createMemoryCacheStore();
    }
    return defaultStore;
}

/** Test helper — drops all namespaces from the default store. */
export function resetDefaultAnalyticsCacheStoreForTests() {
    const state = getState();
    state.namespaces.clear();
    defaultStore = createMemoryCacheStore();
}
