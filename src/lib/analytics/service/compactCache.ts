import type { CacheStore } from "@/lib/analytics/cache/types";
import { readCachedKr } from "@/lib/analytics/clinicalRecommendations/krCache";
import {
    buildMeasuresFromMatchPairs,
    extractMatchPairsFromMeasures,
    rollupMeasuresFromMatchPairs,
} from "@/lib/analytics/process/buildMeasuresFromMatchPairs.js";
import type {
    ProcessedVisit,
    ProcessedVisitMkb,
} from "@/lib/analytics/process/types";
import { unmatchedAssignmentsAcrossSelectedKr } from "@/lib/analytics/formulas/countAssignedBeyondKr.js";
import type { AnalyticalVisit } from "@/lib/analytics/types";
import type { ClinicalRecommendationCandidate } from "@/lib/clinicalRecommendations/types";
import { getOrganizationPriceFingerprint } from "@/lib/analytics/finance/organizationPriceCatalog.js";

/**
 * Compact visit×MKB cache payload.
 * KR measure catalogs stay in clinical-recommendations cache (shared by reference).
 * Individual matching results are matchPairs only — no duplicated candidate.measures.
 */
export type CompactVisitMkbRecord = {
    kind: "compact-visit-mkb-v3";
    visitId: string;
    mkbCode: string;
    status: ProcessedVisitMkb["status"];
    selectedViaFallback: boolean;
    fallbackReason: ProcessedVisitMkb["fallbackReason"];
    recommendationId: string | null;
    recommendationTitle: string | null;
    /**
     * Upstream reuses the same cr_m_id across age/visitType variants.
     * Hydration must match the exact selected candidate, not the first id hit.
     */
    recommendationVisitType: string | null;
    recommendationAgeCategory: string | null;
    metrics: Record<string, number | null>;
    oukr: number | null;
    matchedRequired: number | null;
    appointmentOukrPercent: number | null;
    lostRevenueCompleteness?: ProcessedVisitMkb["lostRevenueCompleteness"];
    potentialRevenueCompleteness?: ProcessedVisitMkb["potentialRevenueCompleteness"];
    actualRevenueCompleteness?: ProcessedVisitMkb["actualRevenueCompleteness"];
    priceFingerprint?: string | null;
    availability: ProcessedVisitMkb["availability"];
    error?: string | null;
    matchPairs: Array<{ measureId: string; visitServiceId: string | null }>;
    unmatchedVisitServiceIds: string[];
};

export type CompactVisitRecord = {
    kind: "compact-visit-v3";
    visitId: string;
    visitType: string | null;
    status: ProcessedVisit["status"];
    coverage: ProcessedVisit["coverage"];
    metrics: Record<string, number | null>;
    oukr: number | null;
    matchedRequired: number | null;
    appointmentOukrPercent: number | null;
    lostRevenueCompleteness?: ProcessedVisit["lostRevenueCompleteness"];
    potentialRevenueCompleteness?: ProcessedVisit["potentialRevenueCompleteness"];
    actualRevenueCompleteness?: ProcessedVisit["actualRevenueCompleteness"];
    priceFingerprint?: string | null;
    availability: ProcessedVisit["availability"];
    diagnosisKeys: Array<{
        mkbCode: string;
        status: ProcessedVisitMkb["status"];
        recommendationId: string | null;
    }>;
};

export function isCompactVisitMkbRecord(value: unknown): value is CompactVisitMkbRecord {
    return Boolean(
        value &&
            typeof value === "object" &&
            ((value as CompactVisitMkbRecord).kind === "compact-visit-mkb-v3" ||
                (value as { kind?: string }).kind === "compact-visit-mkb-v2")
    );
}

export function isCompactVisitRecord(value: unknown): value is CompactVisitRecord {
    return Boolean(
        value &&
            typeof value === "object" &&
            ((value as CompactVisitRecord).kind === "compact-visit-v3" ||
                (value as { kind?: string }).kind === "compact-visit-v2")
    );
}

export function toCompactVisitMkb(
    processed: ProcessedVisitMkb,
    organizationKey?: string | null
): CompactVisitMkbRecord {
    const selected =
        processed.selection?.status === "selected" ? processed.selection.selected : null;
    const selectedCandidate = selected?.candidate ?? null;

    // Prefer exact matching pairs from selection — aggregated row matchedVisitServiceId
    // is not a faithful per-measureId map after multi-variant merges.
    const matchPairs =
        selected?.pairs?.map((pair) => ({
            measureId: pair.measureId,
            visitServiceId: pair.visitServiceId,
        })) ?? extractMatchPairsFromMeasures(processed.measures);

    return {
        kind: "compact-visit-mkb-v3",
        visitId: processed.visitId,
        mkbCode: processed.mkbCode,
        status: processed.status,
        selectedViaFallback: processed.selectedViaFallback,
        fallbackReason: processed.fallbackReason,
        recommendationId: processed.recommendationId,
        recommendationTitle: processed.recommendationTitle,
        recommendationVisitType: selectedCandidate?.visitType ?? null,
        recommendationAgeCategory: selectedCandidate?.ageCategory ?? null,
        metrics: processed.metrics,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
        lostRevenueCompleteness: processed.lostRevenueCompleteness ?? null,
        potentialRevenueCompleteness: processed.potentialRevenueCompleteness ?? null,
        actualRevenueCompleteness: processed.actualRevenueCompleteness ?? null,
        priceFingerprint: getOrganizationPriceFingerprint(organizationKey),
        availability: processed.availability,
        error: processed.error ?? null,
        matchPairs,
        unmatchedVisitServiceIds: (processed.unmatchedVisitServices ?? []).map(
            (service) => service.id
        ),
    };
}

export function toCompactVisit(processed: ProcessedVisit): CompactVisitRecord {
    return {
        kind: "compact-visit-v3",
        visitId: processed.visitId,
        visitType: processed.visitType,
        status: processed.status,
        coverage: processed.coverage,
        metrics: processed.metrics,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
        lostRevenueCompleteness: processed.lostRevenueCompleteness ?? null,
        potentialRevenueCompleteness: processed.potentialRevenueCompleteness ?? null,
        actualRevenueCompleteness: processed.actualRevenueCompleteness ?? null,
        priceFingerprint: getOrganizationPriceFingerprint(processed.source?.organizationKey),
        availability: processed.availability,
        diagnosisKeys: (processed.diagnoses ?? []).map((diagnosis) => ({
            mkbCode: diagnosis.mkbCode,
            status: diagnosis.status,
            recommendationId: diagnosis.recommendationId,
        })),
    };
}

/**
 * Metrics-only view for aggregation — no measure hydration.
 */
export function toAggregateUnitFromCompact(
    record: CompactVisitMkbRecord
): ProcessedVisitMkb {
    return {
        visitId: record.visitId,
        mkbCode: record.mkbCode,
        status: record.status,
        selectedViaFallback: record.selectedViaFallback,
        fallbackReason: record.fallbackReason,
        recommendationId: record.recommendationId,
        recommendationTitle: record.recommendationTitle,
        selection: null,
        measures: [],
        unmatchedVisitServices: [],
        metrics: record.metrics,
        oukr: record.oukr,
        matchedRequired: record.matchedRequired,
        appointmentOukrPercent: record.appointmentOukrPercent,
        lostRevenueCompleteness: record.lostRevenueCompleteness ?? null,
        potentialRevenueCompleteness: record.potentialRevenueCompleteness ?? null,
        actualRevenueCompleteness: record.actualRevenueCompleteness ?? null,
        availability: record.availability,
        error: record.error ?? null,
    };
}

export function toAggregateVisitFromCompact(record: CompactVisitRecord): ProcessedVisit {
    return {
        visitId: record.visitId,
        visitType: record.visitType,
        source: {
            dateIso: null,
            employeeId: null,
            organizationKey: null,
            specialty: null,
            services: [],
            mkbCodes: [],
        },
        diagnoses: [],
        measures: [],
        unmatchedVisitServices: [],
        status: record.status,
        coverage: record.coverage,
        metrics: record.metrics,
        oukr: record.oukr,
        matchedRequired: record.matchedRequired,
        appointmentOukrPercent: record.appointmentOukrPercent,
        lostRevenueCompleteness: record.lostRevenueCompleteness ?? null,
        potentialRevenueCompleteness: record.potentialRevenueCompleteness ?? null,
        actualRevenueCompleteness: record.actualRevenueCompleteness ?? null,
        availability: record.availability,
    };
}

function findCandidate(
    store: CacheStore,
    mkbCode: string,
    recommendationId: string | null,
    recommendationVisitType?: string | null,
    recommendationAgeCategory?: string | null
): ClinicalRecommendationCandidate | null {
    if (!recommendationId) return null;
    const cached = readCachedKr(mkbCode, store);
    if (!cached || cached.status === "error") return null;

    const matches = cached.recommendations.filter(
        (candidate) => candidate.id === recommendationId
    );
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];

    const exact = matches.find(
        (candidate) =>
            (recommendationVisitType == null ||
                candidate.visitType === recommendationVisitType) &&
            (recommendationAgeCategory == null ||
                candidate.ageCategory === recommendationAgeCategory)
    );
    return exact ?? null;
}

/**
 * Hydrate full ProcessedVisitMkb for appointment details without re-matching.
 */
export function hydrateVisitMkb(
    record: CompactVisitMkbRecord,
    visit: AnalyticalVisit,
    store: CacheStore
): ProcessedVisitMkb {
    const base = toAggregateUnitFromCompact(record);
    if (record.status !== "ok" || !record.recommendationId) {
        return {
            ...base,
            unmatchedVisitServices: (visit.services ?? []).filter((service) =>
                record.unmatchedVisitServiceIds.includes(service.id)
            ),
        };
    }

    const candidate = findCandidate(
        store,
        record.mkbCode,
        record.recommendationId,
        record.recommendationVisitType,
        record.recommendationAgeCategory
    );
    if (!candidate) {
        return {
            ...base,
            status: "error",
            error: "Selected clinical recommendation is no longer in KR cache",
            availability: [
                {
                    kind: "clinicalRecommendations",
                    status: "error",
                    error: "Selected clinical recommendation is no longer in KR cache",
                },
            ],
        };
    }

    const built = buildMeasuresFromMatchPairs({
        mkbCode: record.mkbCode,
        candidate,
        matchPairs: record.matchPairs,
        visitServices: visit.services ?? [],
    });

    return {
        ...base,
        selection: {
            status: "selected",
            selected: {
                candidate,
                matchCount: record.matchPairs.filter((pair) => pair.visitServiceId).length,
                measureCount: candidate.measures?.length ?? 0,
                matchRatio: 0,
                matchedMeasureIds: record.matchPairs
                    .filter((pair) => pair.visitServiceId)
                    .map((pair) => pair.measureId),
                matchedVisitServiceIds: record.matchPairs
                    .map((pair) => pair.visitServiceId)
                    .filter((id): id is string => Boolean(id)),
                pairs: record.matchPairs
                    .filter(
                        (pair): pair is { measureId: string; visitServiceId: string } =>
                            Boolean(pair.visitServiceId)
                    )
                    .map((pair) => ({
                        measureId: pair.measureId,
                        visitServiceId: pair.visitServiceId,
                    })),
            },
            scored: [],
            selectedViaFallback: record.selectedViaFallback,
            fallbackReason: record.fallbackReason,
        },
        measures: built.measures,
        unmatchedVisitServices: built.unmatchedVisitServices,
    };
}

/**
 * Hydrate full ProcessedVisit (details / visit grain with measures) without re-matching.
 */
export function hydrateVisit(
    record: CompactVisitRecord,
    visit: AnalyticalVisit,
    diagnosisRecords: CompactVisitMkbRecord[],
    store: CacheStore
): ProcessedVisit {
    const diagnoses = diagnosisRecords.map((item) => hydrateVisitMkb(item, visit, store));

    const selectedByMkb = diagnosisRecords
        .filter((item) => item.status === "ok" && item.recommendationId)
        .map((item) => {
            const candidate = findCandidate(
                store,
                item.mkbCode,
                item.recommendationId,
                item.recommendationVisitType,
                item.recommendationAgeCategory
            );
            if (!candidate) return null;
            return {
                mkbCode: item.mkbCode,
                candidate,
                matchPairs: item.matchPairs,
            };
        })
        .filter(Boolean) as Array<{
        mkbCode: string;
        candidate: ClinicalRecommendationCandidate;
        matchPairs: CompactVisitMkbRecord["matchPairs"];
    }>;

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

    return {
        visitId: record.visitId,
        visitType: record.visitType ?? visit.visitType,
        source: {
            dateIso: visit.dateIso,
            employeeId: visit.employeeId,
            organizationKey: visit.organizationKey,
            specialty: visit.specialty ?? null,
            services: visit.services ?? [],
            mkbCodes: visit.mkbCodes ?? [],
        },
        diagnoses,
        measures: rolled.measures,
        unmatchedVisitServices:
            record.status === "ok"
                ? unmatchedAssignmentsAcrossSelectedKr(visit.services ?? [], diagnoses)
                : rolled.unmatchedVisitServices,
        status: record.status,
        coverage: record.coverage,
        metrics: record.metrics,
        oukr: record.oukr,
        matchedRequired: record.matchedRequired,
        appointmentOukrPercent: record.appointmentOukrPercent,
        lostRevenueCompleteness: record.lostRevenueCompleteness ?? null,
        potentialRevenueCompleteness: record.potentialRevenueCompleteness ?? null,
        actualRevenueCompleteness: record.actualRevenueCompleteness ?? null,
        availability: record.availability,
    };
}
