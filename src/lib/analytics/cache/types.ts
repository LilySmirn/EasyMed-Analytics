/**
 * Storage port for server-side analytics caches.
 * Current implementation: process memory via globalThis.
 * Future: Redis / DB / disk without changing business logic.
 */

export type CacheEntry<T> = {
    value: T;
    /** Epoch ms when the entry was written. */
    updatedAt: number;
    /** Optional absolute expiry (epoch ms). */
    expiresAt?: number | null;
};

export type CacheStore = {
    get<T>(namespace: string, key: string): CacheEntry<T> | null;
    set<T>(
        namespace: string,
        key: string,
        value: T,
        options?: { ttlMs?: number | null }
    ): void;
    delete(namespace: string, key: string): void;
    clearNamespace(namespace: string): void;
    /** List keys currently held in a namespace (may be empty after cold start). */
    keys(namespace: string): string[];
};
