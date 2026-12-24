import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import {
    clearKrCacheForTests,
    KR_CACHE_NAMESPACE,
} from "@/lib/analytics/clinicalRecommendations/krCache";
import {
    clearProcessCaches,
    invalidateProcessCachesForMkb,
    invalidateProcessCachesForVisit,
} from "@/lib/analytics/service/processCache";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import { ANALYTICAL_VISITS_NAMESPACE } from "@/lib/excelDataset/mapVisitServices";

/**
 * Central invalidation helpers for analytics caches.
 * Memory cache is not durable — callers must tolerate cold starts.
 */
export function invalidateAnalyticsDataset(
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    store.clearNamespace(ANALYTICAL_VISITS_NAMESPACE);
    clearProcessCaches(store);
}

export function invalidateVisitData(
    visitId: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    invalidateProcessCachesForVisit(visitId, store);
    // Dataset cache holds all visits; fingerprint change will rebuild.
    // Drop visit-derived process only — full dataset rebuild is via fingerprint.
}

export function invalidateClinicalRecommendationsForMkb(
    mkbCode: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    const code = normalizeMkbCode(mkbCode);
    if (code) {
        store.delete(KR_CACHE_NAMESPACE, code);
    }
    invalidateProcessCachesForMkb(mkbCode, store);
}

export function invalidateAllClinicalRecommendations(
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    store.clearNamespace(KR_CACHE_NAMESPACE);
    clearProcessCaches(store);
}

export function invalidateProcessAlgorithm(
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    clearProcessCaches(store);
}

/**
 * Price-list changes must refresh financial metrics without dropping KR matching.
 * Compact records keep matchPairs; the next read reprices lost revenue.
 * Call after replacing an organization catalog via setOrganizationPriceCatalog.
 */
export function invalidateOrganizationPriceResults(
    _organizationKey?: string | null,
    _store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    // Intentionally does not clear process caches: getOrProcessVisit / VisitMkb
    // compare compact.priceFingerprint with the current organization catalog.
}

/** Test helper — wipes KR + process caches (not Excel dataset disk cache). */
export function resetAnalyticsDerivedCachesForTests(
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    clearKrCacheForTests(store);
    clearProcessCaches(store);
}
