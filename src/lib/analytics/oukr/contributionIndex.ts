import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import type { OukrContribution } from "@/lib/analytics/oukr/types";
import { buildOukrContributionKey } from "@/lib/analytics/oukr/computeContribution.js";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";

/** v2 stores oukr / matchedRequired / appointmentOukrPercent alongside OUKR value. */
export const OUKR_CONTRIBUTION_NAMESPACE = "oukr-contributions:v2";
export const OUKR_INDEX_META_NAMESPACE = "oukr-index-meta:v2";
export const OUKR_INDEX_META_KEY = "current";

export type OukrIndexMeta = {
    datasetFingerprint: string;
};

export function readOukrIndexMeta(
    store: CacheStore = getDefaultAnalyticsCacheStore()
): OukrIndexMeta | null {
    return store.get<OukrIndexMeta>(OUKR_INDEX_META_NAMESPACE, OUKR_INDEX_META_KEY)?.value ?? null;
}

export function ensureOukrIndexFingerprint(
    datasetFingerprint: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    const current = readOukrIndexMeta(store);
    if (current?.datasetFingerprint === datasetFingerprint) {
        return;
    }
    store.clearNamespace(OUKR_CONTRIBUTION_NAMESPACE);
    store.set(OUKR_INDEX_META_NAMESPACE, OUKR_INDEX_META_KEY, {
        datasetFingerprint,
    } satisfies OukrIndexMeta);
}

export function readOukrContribution(
    visitId: string,
    mkbCode: string,
    store: CacheStore = getDefaultAnalyticsCacheStore()
): OukrContribution | null {
    const key = buildOukrContributionKey(visitId, mkbCode);
    return store.get<OukrContribution>(OUKR_CONTRIBUTION_NAMESPACE, key)?.value ?? null;
}

export function writeOukrContribution(
    visitId: string,
    mkbCode: string,
    contribution: OukrContribution,
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    // Do not persist pending placeholders — they would block recalculation after KR arrives.
    if (contribution.status === "pending") return;

    const key = buildOukrContributionKey(visitId, normalizeMkbCode(mkbCode) || mkbCode);
    const ttlMs = contribution.status === "error" ? 60_000 : null;
    store.set(OUKR_CONTRIBUTION_NAMESPACE, key, contribution, { ttlMs });
}

export function clearOukrContributionIndexForTests(
    store: CacheStore = getDefaultAnalyticsCacheStore()
) {
    store.clearNamespace(OUKR_CONTRIBUTION_NAMESPACE);
    store.clearNamespace(OUKR_INDEX_META_NAMESPACE);
}
