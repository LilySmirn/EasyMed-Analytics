import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import {
    fetchUpstreamClinicalRecommendations,
    readUpstreamCredentials,
    type ServerKrFetchResult,
} from "@/lib/analytics/clinicalRecommendations/serverFetch";
import { fingerprintKrRecord } from "@/lib/analytics/service/krFingerprint";
import { invalidateProcessCachesForMkb } from "@/lib/analytics/service/processCache";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import type { ClinicalRecommendationCandidate } from "@/lib/clinicalRecommendations/types";

export const KR_CACHE_NAMESPACE = "clinical-recommendations:v1";

/** Successful / empty KR payloads stay until process restart (or fingerprint clear). */
const OK_TTL_MS = null;
/** Brief TTL so transient upstream failures can be retried. */
const ERROR_TTL_MS = 60_000;

export type CachedKrRecord =
    | {
          status: "ok" | "empty";
          mkbCode: string;
          recommendations: ClinicalRecommendationCandidate[];
      }
    | {
          status: "error";
          mkbCode: string;
          error: string;
          httpStatus?: number;
      };

type InFlightState = {
    promises: Map<string, Promise<CachedKrRecord>>;
};

const IN_FLIGHT_GLOBAL_KEY = "__easymedKrInFlight__";

type GlobalWithInFlight = typeof globalThis & {
    [IN_FLIGHT_GLOBAL_KEY]?: InFlightState;
};

function getInFlightState(): InFlightState {
    const globalStore = globalThis as GlobalWithInFlight;
    if (!globalStore[IN_FLIGHT_GLOBAL_KEY]) {
        globalStore[IN_FLIGHT_GLOBAL_KEY] = { promises: new Map() };
    }
    return globalStore[IN_FLIGHT_GLOBAL_KEY]!;
}

function toCachedRecord(result: ServerKrFetchResult): CachedKrRecord {
    if (result.status === "error") {
        return {
            status: "error",
            mkbCode: result.mkbCode,
            error: result.error,
            httpStatus: result.httpStatus,
        };
    }

    return {
        status: result.status,
        mkbCode: result.data.code,
        recommendations: result.data.recommendations,
    };
}

export function readCachedKr(
    mkbCode: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
): CachedKrRecord | null {
    const code = normalizeMkbCode(mkbCode);
    if (!code) return null;
    return store.get<CachedKrRecord>(KR_CACHE_NAMESPACE, code)?.value ?? null;
}

export function writeCachedKr(
    record: CachedKrRecord,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    const code = normalizeMkbCode(record.mkbCode) || record.mkbCode;
    const previous = store.get<CachedKrRecord>(KR_CACHE_NAMESPACE, code)?.value ?? null;
    const ttlMs = record.status === "error" ? ERROR_TTL_MS : OK_TTL_MS;
    store.set(KR_CACHE_NAMESPACE, code, record, { ttlMs });

    // Invalidate derived process results when KR payload identity changes.
    if (fingerprintKrRecord(previous) !== fingerprintKrRecord(record)) {
        invalidateProcessCachesForMkb(code, store);
    }
}

/**
 * Load KR for one MKB: memory cache → in-flight dedupe → upstream.
 */
export async function getClinicalRecommendationsCached(
    mkbCode: string,
    options?: {
        store?: CacheStore;
        forceRefresh?: boolean;
    }
): Promise<CachedKrRecord> {
    const code = normalizeMkbCode(mkbCode);
    const store = options?.store ?? getDefaultAnalyticsCacheStore();

    if (!code) {
        return { status: "error", mkbCode: "", error: "Empty MKB code" };
    }

    if (!options?.forceRefresh) {
        const cached = readCachedKr(code, store);
        if (cached) return cached;
    }

    const inFlight = getInFlightState();
    const existing = inFlight.promises.get(code);
    if (existing) return existing;

    const promise = (async () => {
        const result = await fetchUpstreamClinicalRecommendations(code, {
            credentials: readUpstreamCredentials(),
        });
        const record = toCachedRecord(result);
        writeCachedKr(record, store);
        return record;
    })().finally(() => {
        inFlight.promises.delete(code);
    });

    inFlight.promises.set(code, promise);
    return promise;
}

async function mapPool<T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<R>,
    shouldStop?: () => boolean
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIndex = 0;

    async function run() {
        while (true) {
            if (shouldStop?.()) return;
            const index = nextIndex;
            nextIndex += 1;
            if (index >= items.length) return;
            results[index] = await worker(items[index]);
        }
    }

    const poolSize = Math.max(1, Math.min(concurrency, items.length || 1));
    await Promise.all(Array.from({ length: poolSize }, () => run()));
    return results;
}

export type EnsureKrOptions = {
    store?: CacheStore;
    concurrency?: number;
    /** Soft deadline — stop starting new upstream fetches after this epoch ms. */
    deadlineAt?: number;
    /** Prefer these codes first (filtered nosologies). */
    priorityCodes?: string[];
};

export type EnsureKrProgress = {
    requested: number;
    fromCache: number;
    fetched: number;
    errors: number;
    empty: number;
    remaining: number;
    timedOut: boolean;
};

/**
 * Ensure KR cache entries exist for the given MKB codes within a time budget.
 * Does not continue work after returning — caller must invoke again for more codes.
 */
export async function ensureClinicalRecommendationsCached(
    mkbCodes: string[],
    options: EnsureKrOptions = {}
): Promise<EnsureKrProgress> {
    const store = options.store ?? getDefaultAnalyticsCacheStore();
    const concurrency = options.concurrency ?? 6;
    const deadlineAt = options.deadlineAt ?? Date.now() + 2_500;

    const unique = Array.from(
        new Set(mkbCodes.map((code) => normalizeMkbCode(code)).filter(Boolean))
    );

    const priority = new Set(
        (options.priorityCodes ?? []).map((code) => normalizeMkbCode(code)).filter(Boolean)
    );

    unique.sort((left, right) => {
        const leftPriority = priority.has(left) ? 0 : 1;
        const rightPriority = priority.has(right) ? 0 : 1;
        if (leftPriority !== rightPriority) return leftPriority - rightPriority;
        return left.localeCompare(right, "en");
    });

    const missing: string[] = [];
    let fromCache = 0;
    for (const code of unique) {
        const cached = readCachedKr(code, store);
        if (cached) {
            fromCache += 1;
        } else {
            missing.push(code);
        }
    }

    let fetched = 0;
    let errors = 0;
    let empty = 0;
    let timedOut = false;

    const shouldStop = () => Date.now() >= deadlineAt;

    if (missing.length > 0 && !shouldStop()) {
        await mapPool(
            missing,
            concurrency,
            async (code) => {
                if (shouldStop()) {
                    timedOut = true;
                    return;
                }
                const record = await getClinicalRecommendationsCached(code, { store });
                if (record.status === "ok") fetched += 1;
                else if (record.status === "empty") {
                    fetched += 1;
                    empty += 1;
                } else {
                    fetched += 1;
                    errors += 1;
                }
            },
            shouldStop
        );
        if (shouldStop()) timedOut = true;
    }

    let remaining = 0;
    for (const code of unique) {
        if (!readCachedKr(code, store)) remaining += 1;
    }

    return {
        requested: unique.length,
        fromCache,
        fetched,
        errors,
        empty,
        remaining,
        timedOut,
    };
}

export function clearKrCacheForTests(store: CacheStore = getDefaultAnalyticsCacheStore()) {
    store.clearNamespace(KR_CACHE_NAMESPACE);
    getInFlightState().promises.clear();
}
