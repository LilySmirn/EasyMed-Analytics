import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import {
    ensureClinicalRecommendationsCached,
    readCachedKr,
} from "@/lib/analytics/clinicalRecommendations/krCache";
import { aggregateOukrByNosology } from "@/lib/analytics/oukr/aggregate.js";
import { computeOukrContribution } from "@/lib/analytics/oukr/computeContribution.js";
import {
    ensureOukrIndexFingerprint,
    readOukrContribution,
    writeOukrContribution,
} from "@/lib/analytics/oukr/contributionIndex";
import type { OukrChunkResult, OukrContribution } from "@/lib/analytics/oukr/types";
import type {
    AnalyticalNosologyFilter,
    AnalyticalVisit,
    AnalyticalVisitSource,
} from "@/lib/analytics/types";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";

export type ProcessOukrChunkInput = {
    source: AnalyticalVisitSource;
    filter?: AnalyticalNosologyFilter;
    /** ICD codes currently shown / prioritized (e.g. top nosologies for filters). */
    priorityMkbCodes?: string[];
    /** Soft wall-clock budget for this HTTP request. */
    budgetMs?: number;
    /** Max upstream KR fetches to start in this chunk. */
    maxKrFetches?: number;
    /** Max visit×MKB contributions to compute in this chunk. */
    maxContributions?: number;
    krConcurrency?: number;
    store?: CacheStore;
};

function collectPairs(
    visits: AnalyticalVisit[]
): Array<{ visit: AnalyticalVisit; mkbCode: string }> {
    const pairs: Array<{ visit: AnalyticalVisit; mkbCode: string }> = [];
    for (const visit of visits) {
        const codes = Array.from(
            new Set((visit.mkbCodes ?? []).map((code) => code.trim()).filter(Boolean))
        );
        for (const mkbCode of codes) {
            pairs.push({ visit, mkbCode });
        }
    }
    return pairs;
}

function resolveKrStatus(
    mkbCode: string,
    store: CacheStore
): {
    krStatus: "ok" | "empty" | "error" | "pending";
    candidates: import("@/lib/clinicalRecommendations/types").ClinicalRecommendationCandidate[];
    krError?: string | null;
} {
    const cached = readCachedKr(mkbCode, store);
    if (!cached) {
        return { krStatus: "pending", candidates: [] };
    }
    if (cached.status === "error") {
        return {
            krStatus: "error",
            candidates: [],
            krError: cached.error,
        };
    }
    return {
        krStatus: cached.status,
        candidates: cached.recommendations,
    };
}

function computePendingContributions(options: {
    pairs: Array<{ visit: AnalyticalVisit; mkbCode: string }>;
    store: CacheStore;
    deadlineAt: number;
    maxContributions: number;
}): { computed: number; budgetExhausted: boolean } {
    let computed = 0;
    let budgetExhausted = false;

    for (const pair of options.pairs) {
        if (Date.now() >= options.deadlineAt) {
            budgetExhausted = true;
            break;
        }
        if (computed >= options.maxContributions) {
            budgetExhausted = true;
            break;
        }

        const existing = readOukrContribution(pair.visit.id, pair.mkbCode, options.store);
        if (existing && existing.status !== "pending") {
            continue;
        }

        const kr = resolveKrStatus(pair.mkbCode, options.store);
        if (kr.krStatus === "pending") {
            continue;
        }

        const contribution = computeOukrContribution({
            mkbCode: pair.mkbCode,
            visitType: pair.visit.visitType,
            visitServices: pair.visit.services,
            krStatus: kr.krStatus,
            candidates: kr.candidates,
            krError: kr.krError,
        }) as OukrContribution;

        writeOukrContribution(pair.visit.id, pair.mkbCode, contribution, options.store);
        computed += 1;
    }

    return { computed, budgetExhausted };
}

/**
 * Time-boxed OUKR progress for the current filter set.
 * Safe for serverless: all work happens inside this call; caller re-invokes to continue.
 *
 * Order of work inside one chunk:
 * 1) compute contributions for KR already in cache (priority pairs first);
 * 2) fetch more KR within remaining budget;
 * 3) compute contributions for newly fetched KR.
 */
export async function processOukrChunk(
    input: ProcessOukrChunkInput
): Promise<OukrChunkResult> {
    const store = input.store ?? getDefaultAnalyticsCacheStore();
    const budgetMs = input.budgetMs ?? 2_800;
    const startedAt = Date.now();
    const deadlineAt = startedAt + budgetMs;
    const maxKrFetches = input.maxKrFetches ?? 24;
    const maxContributions = input.maxContributions ?? 2_500;
    const krConcurrency = input.krConcurrency ?? 6;

    const fingerprint = await input.source.getFingerprint();
    ensureOukrIndexFingerprint(fingerprint, store);

    const visits = await input.source.getVisits(input.filter ?? {});
    const pairs = collectPairs(visits);

    const uniqueMkbCodes = Array.from(
        new Set(pairs.map((pair) => normalizeMkbCode(pair.mkbCode) || pair.mkbCode))
    );

    const priorityNormalized = (input.priorityMkbCodes ?? [])
        .map((code) => normalizeMkbCode(code) || code.trim())
        .filter(Boolean);
    const prioritySet = new Set(priorityNormalized);

    const orderedPairs = pairs.slice().sort((left, right) => {
        const leftCode = normalizeMkbCode(left.mkbCode) || left.mkbCode;
        const rightCode = normalizeMkbCode(right.mkbCode) || right.mkbCode;
        const leftRank = prioritySet.has(leftCode) ? 0 : 1;
        const rightRank = prioritySet.has(rightCode) ? 0 : 1;
        if (leftRank !== rightRank) return leftRank - rightRank;
        return 0;
    });

    // 1) Use already-cached KR immediately.
    let contributionsComputed = 0;
    let budgetExhausted = false;

    const firstPass = computePendingContributions({
        pairs: orderedPairs,
        store,
        deadlineAt,
        maxContributions,
    });
    contributionsComputed += firstPass.computed;
    budgetExhausted = firstPass.budgetExhausted;

    // 2) Fetch more KR with remaining budget (priority first).
    if (!budgetExhausted && Date.now() < deadlineAt) {
        const missingCodes: string[] = [];
        for (const code of [...priorityNormalized, ...uniqueMkbCodes]) {
            if (!code) continue;
            if (readCachedKr(code, store)) continue;
            if (missingCodes.includes(code)) continue;
            missingCodes.push(code);
            if (missingCodes.length >= maxKrFetches) break;
        }

        if (missingCodes.length > 0) {
            const krProgress = await ensureClinicalRecommendationsCached(missingCodes, {
                store,
                concurrency: krConcurrency,
                deadlineAt,
                priorityCodes: priorityNormalized,
            });
            if (krProgress.timedOut || Date.now() >= deadlineAt) {
                budgetExhausted = true;
            }
        }
    }

    // 3) Compute contributions for newly available KR.
    if (!budgetExhausted && Date.now() < deadlineAt && contributionsComputed < maxContributions) {
        const secondPass = computePendingContributions({
            pairs: orderedPairs,
            store,
            deadlineAt,
            maxContributions: maxContributions - contributionsComputed,
        });
        contributionsComputed += secondPass.computed;
        if (secondPass.budgetExhausted) {
            budgetExhausted = true;
        }
    }

    if (Date.now() >= deadlineAt) {
        budgetExhausted = true;
    }

    const metrics = aggregateOukrByNosology(visits, (visitId, mkbCode) =>
        readOukrContribution(visitId, mkbCode, store)
    );

    let krReady = 0;
    for (const code of uniqueMkbCodes) {
        if (readCachedKr(code, store)) krReady += 1;
    }

    let contributionsReady = 0;
    for (const pair of pairs) {
        const contribution = readOukrContribution(pair.visit.id, pair.mkbCode, store);
        if (contribution && contribution.status !== "pending") {
            contributionsReady += 1;
        }
    }

    const done =
        pairs.length === 0 ||
        (krReady >= uniqueMkbCodes.length && contributionsReady >= pairs.length);

    return {
        metrics,
        progress: {
            datasetFingerprint: fingerprint,
            krReady,
            krTotal: uniqueMkbCodes.length,
            contributionsReady,
            contributionsTotal: pairs.length,
            done,
            budgetExhausted,
        },
    };
}
