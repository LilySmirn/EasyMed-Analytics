import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import {
    ensureClinicalRecommendationsCached,
    readCachedKr,
} from "@/lib/analytics/clinicalRecommendations/krCache";
import {
    combineAnalyticalFilter,
    normalizeAnalyticalFilter,
} from "@/lib/analytics/filters";
import type { NormalizedAnalyticalFilter } from "@/lib/analytics/filters/types";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "@/lib/analytics/service/aggregateBy.js";
import {
    defaultGrainForGroupBy,
    resolveMetricDependencies,
} from "@/lib/analytics/service/dependencies.js";
import { analyticsDiagnostics } from "@/lib/analytics/service/diagnostics";
import {
    ensureProcessCacheFingerprint,
    estimateProcessCacheBytes,
    readCachedProcessedVisit,
    readCachedProcessedVisitMkb,
} from "@/lib/analytics/service/processCache";
import {
    collectVisitMkbPairs,
    getOrProcessVisit,
    getOrProcessVisitMkb,
} from "@/lib/analytics/service/processUnits";
import type {
    AnalyticalChunkResult,
    AnalyticalGrain,
    AnalyticalGroupBy,
    AnalyticalQuery,
} from "@/lib/analytics/service/types";
import { PROCESS_CACHE_VERSION } from "@/lib/analytics/service/versions";
import type { AnalyticalVisit, AnalyticalVisitSource } from "@/lib/analytics/types";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";

/** Ensure test metric is registered when service loads. */
import "@/lib/analytics/service/visitCountMetric.js";
import "@/lib/analytics/metrics/definitions/assignments.js";
import "@/lib/analytics/metrics/definitions/assignedBeyondKr.js";
import "@/lib/analytics/metrics/definitions/oukrDeviation.js";
import "@/lib/analytics/metrics/definitions/lostRevenue.js";
import { ensureExcelOrganizationPriceCatalogs } from "@/lib/excelDataset/organizationPriceCatalog";
import { getOrganizationPriceFingerprint } from "@/lib/analytics/finance/organizationPriceCatalog.js";
import { isExcelDataSource } from "@/lib/dataSource";

export type ProcessAnalyticsChunkInput = AnalyticalQuery & {
    source: AnalyticalVisitSource;
    store?: CacheStore;
};

const IN_FLIGHT_GLOBAL_KEY = "__easymedAnalyticsChunkInFlight__";

type InFlightState = {
    keys: Map<string, Promise<AnalyticalChunkResult>>;
};

type GlobalWithInFlight = typeof globalThis & {
    [IN_FLIGHT_GLOBAL_KEY]?: InFlightState;
};

function getInFlightState(): InFlightState {
    const globalStore = globalThis as GlobalWithInFlight;
    if (!globalStore[IN_FLIGHT_GLOBAL_KEY]) {
        globalStore[IN_FLIGHT_GLOBAL_KEY] = { keys: new Map() };
    }
    return globalStore[IN_FLIGHT_GLOBAL_KEY]!;
}

function buildInFlightKey(
    fingerprint: string,
    filter: NormalizedAnalyticalFilter,
    metrics: string[],
    groupBy: AnalyticalGroupBy,
    grain: AnalyticalGrain
): string {
    return [
        fingerprint,
        PROCESS_CACHE_VERSION,
        JSON.stringify(filter),
        metrics.slice().sort().join(","),
        groupBy,
        grain,
    ].join("::");
}

function isNormalizedFilter(
    value: unknown
): value is NormalizedAnalyticalFilter {
    return (
        Boolean(value) &&
        typeof value === "object" &&
        Array.isArray((value as NormalizedAnalyticalFilter).doctorIds) &&
        Object.prototype.hasOwnProperty.call(value, "emptySelection")
    );
}

/**
 * Time-boxed analytics progress for the current selection.
 * Metric-agnostic: OUKR is one consumer via groupBy/metrics, not the core model.
 */
export async function processAnalyticsChunk(
    input: ProcessAnalyticsChunkInput
): Promise<AnalyticalChunkResult> {
    const store = input.store ?? getDefaultAnalyticsCacheStore();
    const budgetMs = input.budgetMs ?? 2_800;
    const startedAt = Date.now();
    const deadlineAt = startedAt + budgetMs;
    const maxKrFetches = input.maxKrFetches ?? 24;
    const maxProcessUnits = input.maxProcessUnits ?? 2_500;
    const krConcurrency = input.krConcurrency ?? 6;

    const groupBy: AnalyticalGroupBy = input.groupBy ?? "nosology";
    const grain: AnalyticalGrain = input.grain ?? defaultGrainForGroupBy(groupBy);
    const metricIds = input.metrics?.length ? input.metrics : [];
    const deps = resolveMetricDependencies(metricIds);

    const fingerprint = await input.source.getFingerprint();
    ensureProcessCacheFingerprint(fingerprint, store);
    if (isExcelDataSource()) {
        await ensureExcelOrganizationPriceCatalogs();
    }

    const normalizedFilter = input.context
        ? combineAnalyticalFilter(input.filter ?? {}, input.context)
        : isNormalizedFilter(input.filter)
          ? input.filter
          : normalizeAnalyticalFilter(input.filter ?? {});

    const inFlightKey = buildInFlightKey(
        fingerprint,
        normalizedFilter,
        metricIds,
        groupBy,
        grain
    );
    const inFlight = getInFlightState();
    const existing = inFlight.keys.get(inFlightKey);
    if (existing) {
        return existing;
    }

    const run = runChunk({
        input,
        store,
        fingerprint,
        normalizedFilter,
        groupBy,
        grain,
        metricIds,
        deps,
        deadlineAt,
        maxKrFetches,
        maxProcessUnits,
        krConcurrency,
        startedAt,
    }).finally(() => {
        inFlight.keys.delete(inFlightKey);
    });

    inFlight.keys.set(inFlightKey, run);
    return run;
}

async function runChunk(options: {
    input: ProcessAnalyticsChunkInput;
    store: CacheStore;
    fingerprint: string;
    normalizedFilter: NormalizedAnalyticalFilter;
    groupBy: AnalyticalGroupBy;
    grain: AnalyticalGrain;
    metricIds: string[];
    deps: ReturnType<typeof resolveMetricDependencies>;
    deadlineAt: number;
    maxKrFetches: number;
    maxProcessUnits: number;
    krConcurrency: number;
    startedAt: number;
}): Promise<AnalyticalChunkResult> {
    const {
        input,
        store,
        fingerprint,
        normalizedFilter,
        groupBy,
        grain,
        metricIds,
        deps,
        deadlineAt,
        maxKrFetches,
        maxProcessUnits,
        krConcurrency,
        startedAt,
    } = options;

    const visits = await input.source.getVisits(normalizedFilter);
    const visitsById = new Map(visits.map((visit) => [visit.id, visit]));
    const restrictMkb =
        normalizedFilter.mkbCodes.length > 0 ? normalizedFilter.mkbCodes : null;

    const pairs = collectVisitMkbPairs(visits, grain === "visit-mkb" ? restrictMkb : null);
    const uniqueMkbCodes = Array.from(new Set(pairs.map((pair) => pair.mkbCode)));

    const priorityNormalized = (input.priorityMkbCodes ?? [])
        .map((code) => normalizeMkbCode(code) || code.trim())
        .filter(Boolean);
    const priorityVisitSet = new Set(input.priorityVisitIds ?? []);
    const priorityMkbSet = new Set(priorityNormalized);

    let budgetExhausted = false;
    let unitsProcessed = 0;

    const needsKr = deps.needsClinicalRecommendations || deps.needsMatching;

    if (needsKr) {
        // 1) Process units whose KR is already cached (priority first).
        const orderedPairs = orderPairs(pairs, priorityMkbSet, priorityVisitSet);
        const firstPass = processPendingVisitMkb({
            pairs: orderedPairs,
            store,
            fingerprint,
            deadlineAt,
            maxProcessUnits,
        });
        unitsProcessed += firstPass.processed;
        budgetExhausted = firstPass.budgetExhausted;

        // 2) Fetch more KR within budget.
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
                const beforeFetches = analyticsDiagnostics.snapshot().krUpstreamFetches;
                const krProgress = await ensureClinicalRecommendationsCached(missingCodes, {
                    store,
                    concurrency: krConcurrency,
                    deadlineAt,
                    priorityCodes: priorityNormalized,
                });
                // Count newly attempted upstream work approximately via fetched.
                analyticsDiagnostics.incr(
                    "krUpstreamFetches",
                    Math.max(0, krProgress.fetched)
                );
                void beforeFetches;
                if (krProgress.timedOut || Date.now() >= deadlineAt) {
                    budgetExhausted = true;
                }
            }
        }

        // 3) Process newly available KR units / visit rollups.
        if (!budgetExhausted && Date.now() < deadlineAt && unitsProcessed < maxProcessUnits) {
            if (grain === "visit") {
                const visitPass = processPendingVisits({
                    visits: orderVisits(visits, priorityVisitSet),
                    store,
                    fingerprint,
                    deadlineAt,
                    maxProcessUnits: maxProcessUnits - unitsProcessed,
                });
                unitsProcessed += visitPass.processed;
                if (visitPass.budgetExhausted) budgetExhausted = true;
            } else {
                const secondPass = processPendingVisitMkb({
                    pairs: orderPairs(pairs, priorityMkbSet, priorityVisitSet),
                    store,
                    fingerprint,
                    deadlineAt,
                    maxProcessUnits: maxProcessUnits - unitsProcessed,
                });
                unitsProcessed += secondPass.processed;
                if (secondPass.budgetExhausted) budgetExhausted = true;
            }
        }
    } else {
        // KR-independent metrics: no upstream KR, no matching.
        // Aggregation uses visit/source fields only.
    }

    if (Date.now() >= deadlineAt) {
        budgetExhausted = true;
    }

    const groups = aggregateAnalyticalUnits(
        buildAggregateUnits(visits, {
            grain,
            restrictMkbCodes: restrictMkb,
            lookupVisitMkb: (visitId, mkbCode) => {
                if (!needsKr) {
                    const visit = visitsById.get(visitId);
                    return visit ? buildKrIndependentVisitMkbUnit(visit, mkbCode) : null;
                }
                const visit = visitsById.get(visitId);
                const cached = readCachedProcessedVisitMkb(visitId, mkbCode, {
                    store,
                    datasetFingerprint: fingerprint,
                }) as ReturnType<typeof readCachedProcessedVisitMkb> & {
                    compact?: { priceFingerprint?: string | null };
                };
                if (
                    visit &&
                    deps.needsFinance &&
                    cached?.compact?.priceFingerprint != null &&
                    cached.compact.priceFingerprint !==
                        getOrganizationPriceFingerprint(visit.organizationKey)
                ) {
                    return getOrProcessVisitMkb({
                        visit,
                        mkbCode,
                        datasetFingerprint: fingerprint,
                        store,
                    });
                }
                return cached?.processed ?? null;
            },
            lookupVisit: (visitId) => {
                if (!needsKr) {
                    const visit = visitsById.get(visitId);
                    return visit ? buildKrIndependentVisitUnit(visit) : null;
                }
                const visit = visitsById.get(visitId);
                const cached = readCachedProcessedVisit(visitId, {
                    store,
                    datasetFingerprint: fingerprint,
                }) as ReturnType<typeof readCachedProcessedVisit> & {
                    compact?: { priceFingerprint?: string | null };
                };
                if (
                    visit &&
                    deps.needsFinance &&
                    cached?.compact?.priceFingerprint != null &&
                    cached.compact.priceFingerprint !==
                        getOrganizationPriceFingerprint(visit.organizationKey)
                ) {
                    return getOrProcessVisit({
                        visit,
                        datasetFingerprint: fingerprint,
                        store,
                    });
                }
                return cached?.processed ?? null;
            },
        }),
        { groupBy, metrics: metricIds, grain }
    );

    let krReady = 0;
    if (needsKr) {
        for (const code of uniqueMkbCodes) {
            if (readCachedKr(code, store)) krReady += 1;
        }
    }

    let unitsReady = 0;
    let unitsTotal = 0;
    if (!needsKr) {
        unitsTotal = grain === "visit-mkb" ? pairs.length : visits.length;
        unitsReady = unitsTotal;
    } else if (grain === "visit") {
        unitsTotal = visits.length;
        for (const visit of visits) {
            const cached = readCachedProcessedVisit(visit.id, {
                store,
                datasetFingerprint: fingerprint,
            });
            if (cached && cached.processed.status !== "pending") unitsReady += 1;
        }
    } else {
        unitsTotal = pairs.length;
        for (const pair of pairs) {
            const cached = readCachedProcessedVisitMkb(pair.visit.id, pair.mkbCode, {
                store,
                datasetFingerprint: fingerprint,
            });
            if (cached && cached.processed.status !== "pending") unitsReady += 1;
        }
    }

    const done =
        unitsTotal === 0 ||
        (!needsKr && unitsReady >= unitsTotal) ||
        (needsKr &&
            krReady >= uniqueMkbCodes.length &&
            unitsReady >= unitsTotal);

    if (Date.now() >= deadlineAt) {
        budgetExhausted = true;
    }

    analyticsDiagnostics.set("processMs", Date.now() - startedAt);
    estimateProcessCacheBytes(store);

    return {
        groups,
        progress: {
            datasetFingerprint: fingerprint,
            processCacheVersion: PROCESS_CACHE_VERSION,
            krReady: needsKr ? krReady : uniqueMkbCodes.length,
            krTotal: needsKr ? uniqueMkbCodes.length : 0,
            unitsReady,
            unitsTotal,
            done,
            budgetExhausted,
            krNotRequired: !needsKr,
        },
        diagnostics: analyticsDiagnostics.snapshot(),
        filter: normalizedFilter,
        grain,
        groupBy,
    };
}

function buildKrIndependentVisitUnit(visit: AnalyticalVisit) {
    return {
        visitId: visit.id,
        visitType: visit.visitType,
        source: {
            dateIso: visit.dateIso,
            employeeId: visit.employeeId,
            organizationKey: visit.organizationKey,
            specialty: visit.specialty ?? null,
            services: visit.services ?? [],
            mkbCodes: visit.mkbCodes ?? [],
        },
        diagnoses: [],
        measures: [],
        unmatchedVisitServices: [],
        status: "ok" as const,
        coverage: {
            diagnosesTotal: 0,
            diagnosesReady: 0,
            diagnosesPending: 0,
            diagnosesMissingKr: 0,
            diagnosesError: 0,
            fallback: 0,
        },
        metrics: {},
        oukr: null,
        matchedRequired: null,
        appointmentOukrPercent: null,
        availability: [
            { kind: "visit" as const, status: "ready" as const },
            { kind: "assignments" as const, status: "ready" as const },
        ],
    };
}

function buildKrIndependentVisitMkbUnit(visit: AnalyticalVisit, mkbCode: string) {
    return {
        visitId: visit.id,
        mkbCode,
        status: "ok" as const,
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: null,
        recommendationTitle: null,
        selection: null,
        measures: [],
        unmatchedVisitServices: [],
        metrics: {},
        oukr: null,
        matchedRequired: null,
        appointmentOukrPercent: null,
        availability: [
            { kind: "visit" as const, status: "ready" as const },
            { kind: "assignments" as const, status: "ready" as const },
        ],
    };
}

function orderPairs(
    pairs: Array<{ visit: AnalyticalVisit; mkbCode: string; displayMkbCode: string }>,
    priorityMkbSet: Set<string>,
    priorityVisitSet: Set<string>
) {
    return pairs.slice().sort((left, right) => {
        const leftVisit = priorityVisitSet.has(left.visit.id) ? 0 : 1;
        const rightVisit = priorityVisitSet.has(right.visit.id) ? 0 : 1;
        if (leftVisit !== rightVisit) return leftVisit - rightVisit;
        const leftMkb = priorityMkbSet.has(left.mkbCode) ? 0 : 1;
        const rightMkb = priorityMkbSet.has(right.mkbCode) ? 0 : 1;
        return leftMkb - rightMkb;
    });
}

function orderVisits(visits: AnalyticalVisit[], priorityVisitSet: Set<string>) {
    return visits.slice().sort((left, right) => {
        const leftRank = priorityVisitSet.has(left.id) ? 0 : 1;
        const rightRank = priorityVisitSet.has(right.id) ? 0 : 1;
        return leftRank - rightRank;
    });
}

function processPendingVisitMkb(options: {
    pairs: Array<{ visit: AnalyticalVisit; mkbCode: string }>;
    store: CacheStore;
    fingerprint: string;
    deadlineAt: number;
    maxProcessUnits: number;
}): { processed: number; budgetExhausted: boolean } {
    let processed = 0;
    let budgetExhausted = false;

    for (const pair of options.pairs) {
        if (Date.now() >= options.deadlineAt) {
            budgetExhausted = true;
            break;
        }
        if (processed >= options.maxProcessUnits) {
            budgetExhausted = true;
            break;
        }

        const existing = readCachedProcessedVisitMkb(pair.visit.id, pair.mkbCode, {
            store: options.store,
            datasetFingerprint: options.fingerprint,
        }) as ReturnType<typeof readCachedProcessedVisitMkb> & {
            compact?: { priceFingerprint?: string | null };
        };
        if (existing && existing.processed.status !== "pending") {
            const cachedPriceFp = existing.compact?.priceFingerprint;
            const currentPriceFp = getOrganizationPriceFingerprint(pair.visit.organizationKey);
            if (cachedPriceFp == null || cachedPriceFp === currentPriceFp) {
                continue;
            }
        }

        const kr = readCachedKr(pair.mkbCode, options.store);
        if (!kr) continue;

        getOrProcessVisitMkb({
            visit: pair.visit,
            mkbCode: pair.mkbCode,
            datasetFingerprint: options.fingerprint,
            store: options.store,
        });
        processed += 1;
    }

    return { processed, budgetExhausted };
}

function processPendingVisits(options: {
    visits: AnalyticalVisit[];
    store: CacheStore;
    fingerprint: string;
    deadlineAt: number;
    maxProcessUnits: number;
}): { processed: number; budgetExhausted: boolean } {
    let processed = 0;
    let budgetExhausted = false;

    for (const visit of options.visits) {
        if (Date.now() >= options.deadlineAt) {
            budgetExhausted = true;
            break;
        }
        if (processed >= options.maxProcessUnits) {
            budgetExhausted = true;
            break;
        }

        const existing = readCachedProcessedVisit(visit.id, {
            store: options.store,
            datasetFingerprint: options.fingerprint,
        }) as ReturnType<typeof readCachedProcessedVisit> & {
            compact?: { priceFingerprint?: string | null };
        };
        if (existing && existing.processed.status !== "pending") {
            const cachedPriceFp = existing.compact?.priceFingerprint;
            const currentPriceFp = getOrganizationPriceFingerprint(visit.organizationKey);
            if (cachedPriceFp == null || cachedPriceFp === currentPriceFp) {
                continue;
            }
        }

        const codes = (visit.mkbCodes ?? [])
            .map((code) => normalizeMkbCode(code) || code.trim())
            .filter(Boolean);
        const allKrReady = codes.every((code) => Boolean(readCachedKr(code, options.store)));
        if (!allKrReady) continue;

        getOrProcessVisit({
            visit,
            datasetFingerprint: options.fingerprint,
            store: options.store,
        });
        processed += 1;
    }

    return { processed, budgetExhausted };
}

/** Test helper */
export function clearAnalyticsChunkInFlightForTests() {
    getInFlightState().keys.clear();
}
