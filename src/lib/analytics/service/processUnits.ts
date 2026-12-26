import type { CacheStore } from "@/lib/analytics/cache/types";
import { readCachedKr } from "@/lib/analytics/clinicalRecommendations/krCache";
import { computeAppointmentOukrPercent } from "@/lib/analytics/formulas/appointmentOukrPercent.js";
import {
    METRIC_MATCHED_REQUIRED,
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "@/lib/analytics/metrics/definitions/oukr.js";
import { METRIC_ASSIGNED_BEYOND_KR } from "@/lib/analytics/metrics/definitions/assignedBeyondKr.js";
import { METRIC_OUKR_DEVIATION } from "@/lib/analytics/metrics/definitions/oukrDeviation.js";
import {
    METRIC_ACTUAL_REVENUE,
    METRIC_LOST_REVENUE,
    METRIC_POTENTIAL_REVENUE,
} from "@/lib/analytics/metrics/definitions/lostRevenue.js";
import {
    computeAssignedBeyondKr,
    unmatchedAssignmentsAcrossSelectedKr,
} from "@/lib/analytics/formulas/countAssignedBeyondKr.js";
import { computeOukrDeviation } from "@/lib/analytics/formulas/oukrDeviation.js";
import {
    attachLostRevenue,
    emptyLostRevenueCompleteness,
} from "@/lib/analytics/formulas/lostRevenue.js";
import { getOrganizationPriceFingerprint } from "@/lib/analytics/finance/organizationPriceCatalog.js";
import { rollupMeasuresFromMatchPairs } from "@/lib/analytics/process/buildMeasuresFromMatchPairs.js";
import { computeRequiredMeasureStats } from "@/lib/analytics/process/measureStats.js";
import { processVisit } from "@/lib/analytics/process/processVisit.js";
import { processVisitMkb } from "@/lib/analytics/process/processVisitMkb.js";
import type { ProcessedVisit, ProcessedVisitMkb } from "@/lib/analytics/process/types";
import type { AnalyticalVisit } from "@/lib/analytics/types";
import {
    hydrateVisit,
    hydrateVisitMkb,
    toAggregateVisitFromCompact,
    toCompactVisit,
    type CompactVisitMkbRecord,
} from "@/lib/analytics/service/compactCache";
import { analyticsDiagnostics } from "@/lib/analytics/service/diagnostics";
import {
    combineKrFingerprints,
    fingerprintKrRecord,
} from "@/lib/analytics/service/krFingerprint";
import {
    readCachedProcessedVisit,
    readCachedProcessedVisitMkb,
    readCompactVisitMkbRecord,
    writeCachedProcessedVisit,
    writeCachedProcessedVisitMkb,
} from "@/lib/analytics/service/processCache";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import type { ClinicalRecommendationCandidate } from "@/lib/clinicalRecommendations/types";

export type ResolvedKr = {
    krStatus: "ok" | "empty" | "error" | "pending";
    candidates: import("@/lib/clinicalRecommendations/types").ClinicalRecommendationCandidate[];
    krError: string | null;
    fingerprint: string;
};

/** Resolve KR status from cache without fetching. */
export function resolveKrFromCache(mkbCode: string, store: CacheStore): ResolvedKr {
    const cached = readCachedKr(mkbCode, store);
    if (!cached) {
        analyticsDiagnostics.incr("krCacheMisses");
        return {
            krStatus: "pending",
            candidates: [],
            krError: null,
            fingerprint: fingerprintKrRecord(null),
        };
    }
    analyticsDiagnostics.incr("krCacheHits");
    if (cached.status === "error") {
        return {
            krStatus: "error",
            candidates: [],
            krError: cached.error,
            fingerprint: fingerprintKrRecord(cached),
        };
    }
    return {
        krStatus: cached.status,
        candidates: cached.recommendations,
        krError: null,
        fingerprint: fingerprintKrRecord(cached),
    };
}

/**
 * Process (or read) one visit×MKB unit. Does not fetch KR.
 * @param hydrate when true, reconstruct measures from KR + matchPairs (details path).
 */
export function getOrProcessVisitMkb(input: {
    visit: AnalyticalVisit;
    mkbCode: string;
    datasetFingerprint: string;
    store: CacheStore;
    hydrate?: boolean;
}): ProcessedVisitMkb {
    const { visit, mkbCode, datasetFingerprint, store } = input;
    const kr = resolveKrFromCache(mkbCode, store);

    if (kr.krStatus !== "pending") {
        const cached = readCachedProcessedVisitMkb(visit.id, mkbCode, {
            store,
            datasetFingerprint,
            expectedKrFingerprint: kr.fingerprint,
        }) as ReturnType<typeof readCachedProcessedVisitMkb> & {
            compact?: import("@/lib/analytics/service/compactCache").CompactVisitMkbRecord;
        };
        if (cached) {
            const currentPriceFp = getOrganizationPriceFingerprint(visit.organizationKey);
            if (cached.compact && cached.compact.priceFingerprint !== currentPriceFp) {
                const repriced = repriceVisitMkbFromCompact({
                    compact: cached.compact,
                    visit,
                    store,
                    datasetFingerprint,
                    krFingerprint: kr.fingerprint,
                });
                if (repriced) {
                    if (input.hydrate) return repriced;
                    return {
                        ...repriced,
                        measures: [],
                        unmatchedVisitServices: [],
                        selection: null,
                    };
                }
            } else {
                if (input.hydrate && cached.compact) {
                    return hydrateVisitMkb(cached.compact, visit, store);
                }
                return cached.processed;
            }
        }
    }

    const processed = processVisitMkb({
        visitId: visit.id,
        mkbCode,
        visitType: visit.visitType,
        visitServices: visit.services ?? [],
        krStatus: kr.krStatus,
        candidates: kr.candidates,
        krError: kr.krError,
        organizationKey: visit.organizationKey,
    }) as ProcessedVisitMkb;

    // Count actual matching only when KR payload is available (not pending placeholders).
    if (kr.krStatus !== "pending") {
        analyticsDiagnostics.incr("matchingRuns");
        analyticsDiagnostics.incr("visitMkbProcessed");
    }

    writeCachedProcessedVisitMkb(
        {
            visitId: visit.id,
            mkbCode,
            datasetFingerprint,
            krFingerprint: kr.fingerprint,
            processed,
            organizationKey: visit.organizationKey,
        },
        store
    );

    return processed;
}

function repriceVisitMkbFromCompact(input: {
    compact: CompactVisitMkbRecord;
    visit: AnalyticalVisit;
    store: CacheStore;
    datasetFingerprint: string;
    krFingerprint: string;
}): ProcessedVisitMkb | null {
    const hydrated = hydrateVisitMkb(input.compact, input.visit, input.store);
    if (hydrated.status === "error" && input.compact.status === "ok") {
        return null;
    }
    attachLostRevenue(hydrated, input.visit.organizationKey);
    writeCachedProcessedVisitMkb(
        {
            visitId: input.visit.id,
            mkbCode: input.compact.mkbCode,
            datasetFingerprint: input.datasetFingerprint,
            krFingerprint: input.krFingerprint,
            processed: hydrated,
            organizationKey: input.visit.organizationKey,
        },
        input.store
    );
    return hydrated;
}

/**
 * Process (or read) a full visit rollup. Does not fetch KR.
 * @param hydrate when true, reconstruct full measures for details without re-matching.
 */
export function getOrProcessVisit(input: {
    visit: AnalyticalVisit;
    datasetFingerprint: string;
    store: CacheStore;
    hydrate?: boolean;
}): ProcessedVisit {
    const { visit, datasetFingerprint, store } = input;
    const mkbCodes = uniqueNormalizedMkb(visit.mkbCodes ?? []);

    const krByMkb: Record<
        string,
        {
            status: "ok" | "empty" | "error" | "pending";
            candidates?: import("@/lib/clinicalRecommendations/types").ClinicalRecommendationCandidate[];
            error?: string | null;
        }
    > = {};
    const fingerprints: string[] = [];

    for (const mkbCode of mkbCodes) {
        const kr = resolveKrFromCache(mkbCode, store);
        krByMkb[mkbCode] = {
            status: kr.krStatus,
            candidates: kr.candidates,
            error: kr.krError,
        };
        fingerprints.push(`${mkbCode}:${kr.fingerprint}`);
    }

    const combinedFp = combineKrFingerprints(fingerprints);
    const cached = readCachedProcessedVisit(visit.id, {
        store,
        datasetFingerprint,
        expectedKrFingerprint: combinedFp,
    }) as ReturnType<typeof readCachedProcessedVisit> & {
        compact?: import("@/lib/analytics/service/compactCache").CompactVisitRecord;
    };

    const currentPriceFp = getOrganizationPriceFingerprint(visit.organizationKey);
    if (
        cached &&
        !input.hydrate &&
        (cached.compact?.priceFingerprint == null ||
            cached.compact.priceFingerprint === currentPriceFp)
    ) {
        return cached.processed;
    }

    const diagnosisRecords = mkbCodes
        .map((mkbCode) => {
            // Ensure visit×MKB cache is warm (matching once).
            getOrProcessVisitMkb({
                visit,
                mkbCode,
                datasetFingerprint,
                store,
                hydrate: false,
            });
            return readCompactVisitMkbRecord(visit.id, mkbCode, {
                store,
                datasetFingerprint,
                expectedKrFingerprint: resolveKrFromCache(mkbCode, store).fingerprint,
            });
        })
        .filter(Boolean) as CompactVisitMkbRecord[];

    const visitPriceFresh =
        cached?.compact?.priceFingerprint == null ||
        cached.compact.priceFingerprint === currentPriceFp;
    if (
        cached?.compact &&
        input.hydrate &&
        diagnosisRecords.length === mkbCodes.length
    ) {
        const hydrated = hydrateVisit(cached.compact, visit, diagnosisRecords, store);
        if (visitPriceFresh) {
            return hydrated;
        }
        if (
            hydrated.status === "ok" ||
            (hydrated.status === "partial" && hydrated.coverage.diagnosesPending === 0)
        ) {
            attachLostRevenue(hydrated, visit.organizationKey, {
                krPartial: hydrated.status === "partial",
            });
        }
        if (hydrated.status !== "pending") {
            writeCachedProcessedVisit(
                {
                    visitId: visit.id,
                    datasetFingerprint,
                    krFingerprint: combinedFp,
                    processed: hydrated,
                },
                store
            );
        }
        return hydrated;
    }

    // Aggregation path: roll up metrics from compact matchPairs + shared KR refs (no rematch).
    if (!input.hydrate && diagnosisRecords.length === mkbCodes.length) {
        analyticsDiagnostics.incr("visitsProcessed");
        const processed = buildVisitFromCompactDiagnoses(visit, diagnosisRecords, store);
        if (processed.status !== "pending") {
            writeCachedProcessedVisit(
                {
                    visitId: visit.id,
                    datasetFingerprint,
                    krFingerprint: combinedFp,
                    processed,
                },
                store
            );
        }
        return input.hydrate
            ? processed
            : toAggregateVisitFromCompact(toCompactVisit(processed));
    }

    // Fallback: full processVisit path (e.g. missing compact records).
    const diagnoses: ProcessedVisitMkb[] = [];
    for (const mkbCode of mkbCodes) {
        diagnoses.push(
            getOrProcessVisitMkb({
                visit,
                mkbCode,
                datasetFingerprint,
                store,
                hydrate: true,
            })
        );
    }

    analyticsDiagnostics.incr("visitsProcessed");

    const processed = processVisit({
        visit,
        krByMkb,
        diagnoses,
    }) as ProcessedVisit;

    if (processed.status !== "pending") {
        writeCachedProcessedVisit(
            {
                visitId: visit.id,
                datasetFingerprint,
                krFingerprint: combinedFp,
                processed,
            },
            store
        );
    }

    return processed;
}

function buildVisitFromCompactDiagnoses(
    visit: AnalyticalVisit,
    diagnosisRecords: CompactVisitMkbRecord[],
    store: CacheStore
): ProcessedVisit {
    const coverage = {
        diagnosesTotal: diagnosisRecords.length,
        diagnosesReady: 0,
        diagnosesPending: 0,
        diagnosesMissingKr: 0,
        diagnosesError: 0,
        fallback: 0,
    };

    for (const item of diagnosisRecords) {
        if (item.status === "pending") coverage.diagnosesPending += 1;
        else if (item.status === "missing-kr") {
            coverage.diagnosesMissingKr += 1;
            coverage.diagnosesReady += 1;
        } else if (item.status === "error") {
            coverage.diagnosesError += 1;
            coverage.diagnosesReady += 1;
        } else if (item.status === "ok") {
            coverage.diagnosesReady += 1;
            if (item.selectedViaFallback) coverage.fallback += 1;
        }
    }

    const status = resolveVisitStatusFromCoverage(coverage, diagnosisRecords.length);

    const selectedByMkb: Array<{
        mkbCode: string;
        candidate: ClinicalRecommendationCandidate;
        matchPairs: CompactVisitMkbRecord["matchPairs"];
    }> = [];

    for (const item of diagnosisRecords) {
        if (item.status !== "ok" || !item.recommendationId) continue;
        const cached = readCachedKr(item.mkbCode, store);
        const matches =
            cached && cached.status !== "error"
                ? cached.recommendations.filter(
                      (entry) => entry.id === item.recommendationId
                  )
                : [];
        const candidate =
            matches.length <= 1
                ? matches[0] ?? null
                : matches.find(
                      (entry) =>
                          (item.recommendationVisitType == null ||
                              entry.visitType === item.recommendationVisitType) &&
                          (item.recommendationAgeCategory == null ||
                              entry.ageCategory === item.recommendationAgeCategory)
                  ) ?? null;
        if (!candidate) continue;
        selectedByMkb.push({
            mkbCode: item.mkbCode,
            candidate,
            matchPairs: item.matchPairs,
        });
    }

    const rolled =
        selectedByMkb.length > 0
            ? rollupMeasuresFromMatchPairs({
                  selectedByMkb,
                  visitServices: visit.services ?? [],
              })
            : {
                  measures: [],
                  unmatchedVisitServices: visit.services ?? [],
              };

    const visitKrMetricsReady = status === "ok";
    const stats = computeRequiredMeasureStats(rolled.measures);
    const unmatchedVisitServices = visitKrMetricsReady
        ? unmatchedAssignmentsAcrossSelectedKr(
              visit.services ?? [],
              diagnosisRecords.map((item) => ({
                  status: item.status,
                  unmatchedVisitServiceIds: item.unmatchedVisitServiceIds,
              }))
          )
        : rolled.unmatchedVisitServices;
    const metrics = {
        [METRIC_OUKR]: visitKrMetricsReady ? stats.oukr : null,
        [METRIC_MATCHED_REQUIRED]: visitKrMetricsReady ? stats.matchedRequired : null,
        [METRIC_OUKR_ASSIGNABILITY]: visitKrMetricsReady
            ? computeAppointmentOukrPercent(stats.matchedRequired, stats.oukr)
            : null,
        [METRIC_ASSIGNED_BEYOND_KR]: visitKrMetricsReady
            ? computeAssignedBeyondKr({
                  status: "ok",
                  unmatchedVisitServices,
                  measures: rolled.measures,
                  diagnoses: diagnosisRecords,
                  source: { services: visit.services ?? [] },
              })
            : null,
        [METRIC_OUKR_DEVIATION]: visitKrMetricsReady
            ? computeOukrDeviation(stats.oukr, stats.matchedRequired)
            : null,
        [METRIC_LOST_REVENUE]: null,
        [METRIC_POTENTIAL_REVENUE]: null,
        [METRIC_ACTUAL_REVENUE]: null,
    };

    // Diagnoses left empty here — compact visit cache stores diagnosisKeys only.
    // Full diagnoses are hydrated on demand via getAppointmentDetails / hydrate=true.
    const processedVisit = {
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
        diagnoses: diagnosisRecords.map((item) => ({
            visitId: item.visitId,
            mkbCode: item.mkbCode,
            status: item.status,
            selectedViaFallback: item.selectedViaFallback,
            fallbackReason: item.fallbackReason,
            recommendationId: item.recommendationId,
            recommendationTitle: item.recommendationTitle,
            selection: null,
            measures: [],
            unmatchedVisitServices: [],
            metrics: item.metrics,
            oukr: item.oukr,
            matchedRequired: item.matchedRequired,
            appointmentOukrPercent: item.appointmentOukrPercent,
            lostRevenueCompleteness: item.lostRevenueCompleteness ?? null,
            potentialRevenueCompleteness: item.potentialRevenueCompleteness ?? null,
            actualRevenueCompleteness: item.actualRevenueCompleteness ?? null,
            availability: item.availability,
            error: item.error ?? null,
        })),
        measures: rolled.measures,
        unmatchedVisitServices,
        status,
        coverage,
        metrics,
        oukr: metrics[METRIC_OUKR],
        matchedRequired: metrics[METRIC_MATCHED_REQUIRED],
        appointmentOukrPercent: metrics[METRIC_OUKR_ASSIGNABILITY],
        lostRevenueCompleteness: emptyLostRevenueCompleteness(status),
        potentialRevenueCompleteness: emptyLostRevenueCompleteness(status),
        actualRevenueCompleteness: emptyLostRevenueCompleteness(status),
        availability: [
            { kind: "visit" as const, status: "ready" as const },
            {
                kind: "diagnoses" as const,
                status: (coverage.diagnosesTotal > 0 ? "ready" : "missing") as
                    | "ready"
                    | "missing",
            },
            { kind: "assignments" as const, status: "ready" as const },
            {
                kind: "clinicalRecommendations" as const,
                status: (status === "ok"
                    ? "ready"
                    : status === "pending"
                      ? "pending"
                      : status === "partial"
                        ? "partial"
                        : status === "missing-kr"
                          ? "missing"
                          : status === "error"
                            ? "error"
                            : "not-required") as
                    | "ready"
                    | "pending"
                    | "partial"
                    | "missing"
                    | "error"
                    | "not-required",
            },
            {
                kind: "matching" as const,
                status: (status === "ok" ? "ready" : "not-required") as "ready" | "not-required",
            },
            {
                kind: "finance" as const,
                status: (status === "ok" || status === "partial" ? "ready" : "not-required") as
                    | "ready"
                    | "not-required",
            },
        ],
    };

    if (status === "ok" || (status === "partial" && coverage.diagnosesPending === 0)) {
        attachLostRevenue(processedVisit, visit.organizationKey, {
            krPartial: status === "partial",
        });
    }

    return processedVisit;
}

function resolveVisitStatusFromCoverage(
    coverage: ProcessedVisit["coverage"],
    total: number
): ProcessedVisit["status"] {
    if (total === 0) return "empty";
    if (coverage.diagnosesPending === total) return "pending";
    if (coverage.diagnosesPending > 0) return "partial";
    if (coverage.diagnosesReady === coverage.diagnosesMissingKr && coverage.diagnosesError === 0) {
        return "missing-kr";
    }
    if (
        coverage.diagnosesError === coverage.diagnosesReady &&
        coverage.diagnosesMissingKr === 0 &&
        coverage.diagnosesError > 0
    ) {
        return "error";
    }
    if (coverage.diagnosesMissingKr > 0 || coverage.diagnosesError > 0) {
        return "partial";
    }
    return "ok";
}

export function collectVisitMkbPairs(
    visits: AnalyticalVisit[],
    restrictMkbCodes?: string[] | null
): Array<{ visit: AnalyticalVisit; mkbCode: string; displayMkbCode: string }> {
    const restrict = (restrictMkbCodes ?? [])
        .map((code) => normalizeMkbCode(code) || String(code || "").trim())
        .filter(Boolean);
    const restrictSet = restrict.length > 0 ? new Set(restrict) : null;

    const pairs: Array<{ visit: AnalyticalVisit; mkbCode: string; displayMkbCode: string }> =
        [];
    for (const visit of visits) {
        const seen = new Set<string>();
        for (const raw of visit.mkbCodes ?? []) {
            const display = String(raw || "").trim();
            if (!display) continue;
            const normalized = normalizeMkbCode(display) || display;
            if (seen.has(normalized)) continue;
            seen.add(normalized);
            if (restrictSet && !restrictSet.has(normalized)) continue;
            pairs.push({ visit, mkbCode: normalized, displayMkbCode: display });
        }
    }
    return pairs;
}

function uniqueNormalizedMkb(codes: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of codes) {
        const normalized = normalizeMkbCode(raw) || String(raw || "").trim();
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        result.push(normalized);
    }
    return result;
}
