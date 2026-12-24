import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import { analyticsDiagnostics } from "@/lib/analytics/service/diagnostics";
import {
    isCompactVisitMkbRecord,
    isCompactVisitRecord,
    toAggregateUnitFromCompact,
    toAggregateVisitFromCompact,
    toCompactVisit,
    toCompactVisitMkb,
    type CompactVisitMkbRecord,
    type CompactVisitRecord,
} from "@/lib/analytics/service/compactCache";
import type {
    CachedProcessedVisit,
    CachedProcessedVisitMkb,
} from "@/lib/analytics/service/types";
import { PROCESS_CACHE_VERSION } from "@/lib/analytics/service/versions";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import type { ProcessedVisit, ProcessedVisitMkb } from "@/lib/analytics/process/types";

export const PROCESS_VISIT_MKB_NAMESPACE = "analytics-process-visit-mkb:v3";
export const PROCESS_VISIT_NAMESPACE = "analytics-process-visit:v3";
export const PROCESS_META_NAMESPACE = "analytics-process-meta:v3";
export const PROCESS_META_KEY = "current";

/** Soft caps — entry count and approximate retained JSON bytes. */
export const MAX_VISIT_MKB_CACHE_ENTRIES = 40_000;
export const MAX_VISIT_CACHE_ENTRIES = 25_000;
/** ~192 MiB soft budget for process-cache JSON-shaped payloads (heuristic). */
export const MAX_PROCESS_CACHE_BYTES = 192 * 1024 * 1024;

export type ProcessCacheMeta = {
    datasetFingerprint: string;
    processCacheVersion: string;
};

type StoredVisitMkb = CachedProcessedVisitMkb & {
    compact?: CompactVisitMkbRecord;
};

type StoredVisit = CachedProcessedVisit & {
    compact?: CompactVisitRecord;
};

export function buildVisitMkbCacheKey(visitId: string, mkbCode: string): string {
    const mkb = normalizeMkbCode(mkbCode) || String(mkbCode || "").trim();
    return `${PROCESS_CACHE_VERSION}|${visitId}|${mkb}`;
}

export function buildVisitCacheKey(visitId: string): string {
    return `${PROCESS_CACHE_VERSION}|${visitId}`;
}

export function readProcessCacheMeta(
    store: CacheStore = getDefaultAnalyticsCacheStore()
): ProcessCacheMeta | null {
    return store.get<ProcessCacheMeta>(PROCESS_META_NAMESPACE, PROCESS_META_KEY)?.value ?? null;
}

export function ensureProcessCacheFingerprint(
    datasetFingerprint: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    const current = readProcessCacheMeta(store);
    if (
        current?.datasetFingerprint === datasetFingerprint &&
        current?.processCacheVersion === PROCESS_CACHE_VERSION
    ) {
        return;
    }
    store.clearNamespace(PROCESS_VISIT_MKB_NAMESPACE);
    store.clearNamespace(PROCESS_VISIT_NAMESPACE);
    // Also clear legacy v1 namespaces if present.
    store.clearNamespace("analytics-process-visit-mkb:v1");
    store.clearNamespace("analytics-process-visit:v1");
    store.clearNamespace("analytics-process-meta:v1");
    store.clearNamespace("analytics-process-visit-mkb:v2");
    store.clearNamespace("analytics-process-visit:v2");
    store.clearNamespace("analytics-process-meta:v2");
    store.set(PROCESS_META_NAMESPACE, PROCESS_META_KEY, {
        datasetFingerprint,
        processCacheVersion: PROCESS_CACHE_VERSION,
    } satisfies ProcessCacheMeta);
}

/** @deprecated kept for API compatibility — compact records replace slim full objects. */
export function slimProcessedVisitMkb(processed: ProcessedVisitMkb): ProcessedVisitMkb {
    return toAggregateUnitFromCompact(toCompactVisitMkb(processed));
}

/** @deprecated */
export function slimProcessedVisit(processed: ProcessedVisit): ProcessedVisit {
    return toAggregateVisitFromCompact(toCompactVisit(processed));
}

function approximateBytes(value: unknown): number {
    return analyticsDiagnostics.estimateJsonBytes(value);
}

function evictOldest(namespace: string, maxEntries: number, store: CacheStore) {
    const keys = store.keys(namespace);
    if (keys.length <= maxEntries) return;
    const ranked = keys.map((key) => {
        const entry = store.get(namespace, key);
        return { key, updatedAt: entry?.updatedAt ?? 0 };
    });
    ranked.sort((a, b) => a.updatedAt - b.updatedAt);
    const removeCount = ranked.length - maxEntries;
    for (let i = 0; i < removeCount; i += 1) {
        store.delete(namespace, ranked[i].key);
    }
}

/**
 * Entry-count eviction plus periodic soft byte-budget trim.
 * Byte check is sampled to avoid O(n) work on every write.
 */
function evictIfNeeded(namespace: string, maxEntries: number, store: CacheStore) {
    evictOldest(namespace, maxEntries, store);

    const visitMkbCount = store.keys(PROCESS_VISIT_MKB_NAMESPACE).length;
    // Sample ~every 512 inserts once above a meaningful size.
    if (visitMkbCount < 512 || visitMkbCount % 512 !== 0) return;

    let totalBytes = 0;
    for (const key of store.keys(PROCESS_VISIT_MKB_NAMESPACE)) {
        const entry = store.get(PROCESS_VISIT_MKB_NAMESPACE, key);
        if (entry) totalBytes += approximateBytes(entry.value);
    }
    for (const key of store.keys(PROCESS_VISIT_NAMESPACE)) {
        const entry = store.get(PROCESS_VISIT_NAMESPACE, key);
        if (entry) totalBytes += approximateBytes(entry.value);
    }
    if (totalBytes <= MAX_PROCESS_CACHE_BYTES) return;

    const ranked = store.keys(PROCESS_VISIT_MKB_NAMESPACE).map((key) => {
        const entry = store.get(PROCESS_VISIT_MKB_NAMESPACE, key);
        return { key, updatedAt: entry?.updatedAt ?? 0, bytes: approximateBytes(entry?.value) };
    });
    ranked.sort((a, b) => a.updatedAt - b.updatedAt);
    for (const item of ranked) {
        store.delete(PROCESS_VISIT_MKB_NAMESPACE, item.key);
        totalBytes -= item.bytes;
        if (totalBytes <= MAX_PROCESS_CACHE_BYTES * 0.85) break;
    }
}

export function readCachedProcessedVisitMkb(
    visitId: string,
    mkbCode: string,
    options: {
        store?: CacheStore;
        datasetFingerprint: string;
        expectedKrFingerprint?: string | null;
        /** When true, return metrics-only unit (default). */
        aggregateOnly?: boolean;
    }
): CachedProcessedVisitMkb | null {
    const store = options.store ?? getDefaultAnalyticsCacheStore();
    const key = buildVisitMkbCacheKey(visitId, mkbCode);
    const entry = store.get<StoredVisitMkb>(PROCESS_VISIT_MKB_NAMESPACE, key);
    if (!entry?.value) {
        analyticsDiagnostics.incr("processCacheMisses");
        return null;
    }
    const value = entry.value;
    if (
        value.processCacheVersion !== PROCESS_CACHE_VERSION ||
        value.datasetFingerprint !== options.datasetFingerprint
    ) {
        store.delete(PROCESS_VISIT_MKB_NAMESPACE, key);
        analyticsDiagnostics.incr("processCacheMisses");
        return null;
    }
    if (
        options.expectedKrFingerprint != null &&
        value.krFingerprint !== options.expectedKrFingerprint
    ) {
        store.delete(PROCESS_VISIT_MKB_NAMESPACE, key);
        analyticsDiagnostics.incr("processCacheMisses");
        return null;
    }
    analyticsDiagnostics.incr("processCacheHits");

    const compact =
        value.compact ??
        (isCompactVisitMkbRecord(value.processed)
            ? value.processed
            : null);

    if (compact) {
        return {
            processCacheVersion: value.processCacheVersion,
            datasetFingerprint: value.datasetFingerprint,
            krFingerprint: value.krFingerprint,
            visitId: value.visitId,
            mkbCode: value.mkbCode,
            processed: toAggregateUnitFromCompact(compact),
            compact,
        } as CachedProcessedVisitMkb & { compact: CompactVisitMkbRecord };
    }

    return value;
}

export function writeCachedProcessedVisitMkb(
    input: {
        visitId: string;
        mkbCode: string;
        datasetFingerprint: string;
        krFingerprint: string;
        processed: ProcessedVisitMkb;
        organizationKey?: string | null;
    },
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    if (input.processed.status === "pending") return;
    const compact = toCompactVisitMkb(input.processed, input.organizationKey);
    const ttlMs = compact.status === "error" ? 60_000 : null;

    const record: StoredVisitMkb = {
        processCacheVersion: PROCESS_CACHE_VERSION,
        datasetFingerprint: input.datasetFingerprint,
        krFingerprint: input.krFingerprint,
        visitId: input.visitId,
        mkbCode: normalizeMkbCode(input.mkbCode) || input.mkbCode,
        // Store metrics-only view as `processed` for backward readers;
        // compact holds reconstruction data.
        processed: toAggregateUnitFromCompact(compact),
        compact,
    };

    store.set(
        PROCESS_VISIT_MKB_NAMESPACE,
        buildVisitMkbCacheKey(input.visitId, input.mkbCode),
        record,
        { ttlMs }
    );
    evictIfNeeded(PROCESS_VISIT_MKB_NAMESPACE, MAX_VISIT_MKB_CACHE_ENTRIES, store);
}

export function readCachedProcessedVisit(
    visitId: string,
    options: {
        store?: CacheStore;
        datasetFingerprint: string;
        expectedKrFingerprint?: string | null;
    }
): CachedProcessedVisit | null {
    const store = options.store ?? getDefaultAnalyticsCacheStore();
    const key = buildVisitCacheKey(visitId);
    const entry = store.get<StoredVisit>(PROCESS_VISIT_NAMESPACE, key);
    if (!entry?.value) {
        analyticsDiagnostics.incr("processCacheMisses");
        return null;
    }
    const value = entry.value;
    if (
        value.processCacheVersion !== PROCESS_CACHE_VERSION ||
        value.datasetFingerprint !== options.datasetFingerprint
    ) {
        store.delete(PROCESS_VISIT_NAMESPACE, key);
        analyticsDiagnostics.incr("processCacheMisses");
        return null;
    }
    if (
        options.expectedKrFingerprint != null &&
        value.krFingerprint !== options.expectedKrFingerprint
    ) {
        store.delete(PROCESS_VISIT_NAMESPACE, key);
        analyticsDiagnostics.incr("processCacheMisses");
        return null;
    }
    analyticsDiagnostics.incr("processCacheHits");

    const compact =
        value.compact ??
        (isCompactVisitRecord(value.processed) ? value.processed : null);

    if (compact) {
        return {
            processCacheVersion: value.processCacheVersion,
            datasetFingerprint: value.datasetFingerprint,
            krFingerprint: value.krFingerprint,
            visitId: value.visitId,
            processed: toAggregateVisitFromCompact(compact),
            compact,
        } as CachedProcessedVisit & { compact: CompactVisitRecord };
    }

    return value;
}

export function writeCachedProcessedVisit(
    input: {
        visitId: string;
        datasetFingerprint: string;
        krFingerprint: string;
        processed: ProcessedVisit;
    },
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    if (input.processed.status === "pending") return;
    const compact = toCompactVisit(input.processed);
    const ttlMs = compact.status === "error" ? 60_000 : null;

    const record: StoredVisit = {
        processCacheVersion: PROCESS_CACHE_VERSION,
        datasetFingerprint: input.datasetFingerprint,
        krFingerprint: input.krFingerprint,
        visitId: input.visitId,
        processed: toAggregateVisitFromCompact(compact),
        compact,
    };

    store.set(PROCESS_VISIT_NAMESPACE, buildVisitCacheKey(input.visitId), record, { ttlMs });
    evictIfNeeded(PROCESS_VISIT_NAMESPACE, MAX_VISIT_CACHE_ENTRIES, store);
}

export function readCompactVisitMkbRecord(
    visitId: string,
    mkbCode: string,
    options: {
        store?: CacheStore;
        datasetFingerprint: string;
        expectedKrFingerprint?: string | null;
    }
): CompactVisitMkbRecord | null {
    const cached = readCachedProcessedVisitMkb(visitId, mkbCode, options) as
        | (CachedProcessedVisitMkb & { compact?: CompactVisitMkbRecord })
        | null;
    return cached?.compact ?? null;
}

export function invalidateProcessCachesForMkb(
    mkbCode: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    const normalized = normalizeMkbCode(mkbCode) || mkbCode;
    const suffix = `|${normalized}`;
    for (const key of store.keys(PROCESS_VISIT_MKB_NAMESPACE)) {
        if (key.endsWith(suffix)) {
            store.delete(PROCESS_VISIT_MKB_NAMESPACE, key);
        }
    }
    store.clearNamespace(PROCESS_VISIT_NAMESPACE);
}

export function invalidateProcessCachesForVisit(
    visitId: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    const visitPrefix = `${PROCESS_CACHE_VERSION}|${visitId}|`;
    for (const key of store.keys(PROCESS_VISIT_MKB_NAMESPACE)) {
        if (key.startsWith(visitPrefix)) {
            store.delete(PROCESS_VISIT_MKB_NAMESPACE, key);
        }
    }
    store.delete(PROCESS_VISIT_NAMESPACE, buildVisitCacheKey(visitId));
}

export function clearProcessCaches(
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    store.clearNamespace(PROCESS_VISIT_MKB_NAMESPACE);
    store.clearNamespace(PROCESS_VISIT_NAMESPACE);
    store.clearNamespace(PROCESS_META_NAMESPACE);
}

export function estimateProcessCacheBytes(
    store: CacheStore = getDefaultAnalyticsCacheStore()
): number {
    let total = 0;
    for (const key of store.keys(PROCESS_VISIT_MKB_NAMESPACE)) {
        const entry = store.get(PROCESS_VISIT_MKB_NAMESPACE, key);
        if (entry) total += approximateBytes(entry.value);
    }
    for (const key of store.keys(PROCESS_VISIT_NAMESPACE)) {
        const entry = store.get(PROCESS_VISIT_NAMESPACE, key);
        if (entry) total += approximateBytes(entry.value);
    }
    analyticsDiagnostics.set("estimatedProcessCacheBytes", total);
    return total;
}
