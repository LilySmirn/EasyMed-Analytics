import type {
    ClinicalAnalyticalSectionId,
    ClinicalMeasureCategoryId,
    MeasureVariant,
    RecommendationFallbackReason,
    RecommendationSelectionResult,
    VisitServiceForMatching,
} from "@/lib/clinicalRecommendations/types";
import type { AnalyticalVisit } from "@/lib/analytics/types";

/**
 * Availability of a specific data dependency (KR, finance, plan, …).
 * Independent of other sources — missing KR must not block visit counts / revenue.
 */
export type DataAvailabilityStatus =
    | "ready"
    | "pending"
    | "missing"
    | "error"
    | "partial"
    | "not-required";

export type DataDependencyKind =
    | "visit"
    | "diagnoses"
    | "assignments"
    | "clinicalRecommendations"
    | "matching"
    | "finance"
    | "plan"
    | "otherPeriod";

export type DataAvailability = {
    kind: DataDependencyKind;
    status: DataAvailabilityStatus;
    error?: string | null;
};

/**
 * Calculation grain for individual metric values.
 * Aggregation / period / plan-fact metrics use higher levels.
 */
export type CalculationLevel =
    | "assignment"
    | "visit-mkb"
    | "visit"
    | "aggregate"
    | "derived"
    | "period-comparison"
    | "plan-fact";

/** Domain measure after matching + deduplication (UI-agnostic). */
export type ProcessedMeasure = {
    /** Stable aggregate identity (code / name / medication key). */
    key: string;
    title: string;
    sCode: string | null;
    categoryId: ClinicalMeasureCategoryId;
    /** Original category before UI section projection. */
    sourceCategoryId: ClinicalMeasureCategoryId;
    section: ClinicalAnalyticalSectionId;
    isRequired: boolean;
    matchedVisitServiceId: string | null;
    price: string | null;
    variants: MeasureVariant[];
    sourceMkbCodes: string[];
    sourceRecommendationIds: string[];
};

export type ProcessedVisitMkbStatus =
    | "ok"
    | "pending"
    | "missing-kr"
    | "error"
    | "partial";

/**
 * Visit processing in the context of one ICD / nosology.
 */
export type ProcessedVisitMkb = {
    visitId: string;
    mkbCode: string;
    status: ProcessedVisitMkbStatus;
    selectedViaFallback: boolean;
    fallbackReason: RecommendationFallbackReason | null;
    recommendationId: string | null;
    recommendationTitle: string | null;
    selection: RecommendationSelectionResult | null;
    measures: ProcessedMeasure[];
    unmatchedVisitServices: VisitServiceForMatching[];
    /**
     * Individual metric values keyed by metric id (e.g. oukr, oukrAssignability).
     * Null means “not computable / excluded” for that metric.
     */
    metrics: Record<string, number | null>;
    /** Convenience mirrors of OUKR metrics (first consumers of the core). */
    oukr: number | null;
    matchedRequired: number | null;
    appointmentOukrPercent: number | null;
    /** Completeness of lost-revenue pricing; independent of the numeric metric. */
    lostRevenueCompleteness?: LostRevenueCompleteness | null;
    potentialRevenueCompleteness?: LostRevenueCompleteness | null;
    actualRevenueCompleteness?: LostRevenueCompleteness | null;
    availability: DataAvailability[];
    error?: string | null;
};

export type ProcessedVisitStatus =
    | "ok"
    | "pending"
    | "partial"
    | "missing-kr"
    | "error"
    | "empty";

/**
 * Full visit processing: per-MKB results + cross-MKB rollup.
 */
export type ProcessedVisit = {
    visitId: string;
    visitType: string | null;
    source: Pick<
        AnalyticalVisit,
        "dateIso" | "employeeId" | "organizationKey" | "specialty" | "services" | "mkbCodes"
    >;
    diagnoses: ProcessedVisitMkb[];
    /** Deduplicated measures across all selected KRs for this visit. */
    measures: ProcessedMeasure[];
    unmatchedVisitServices: VisitServiceForMatching[];
    status: ProcessedVisitStatus;
    /**
     * Coverage of KR/matching dependencies for this visit.
     * Partial means some diagnoses lack KR — visit-level KR metrics are not “complete”.
     */
    coverage: {
        diagnosesTotal: number;
        diagnosesReady: number;
        diagnosesPending: number;
        diagnosesMissingKr: number;
        diagnosesError: number;
        fallback: number;
    };
    metrics: Record<string, number | null>;
    oukr: number | null;
    matchedRequired: number | null;
    appointmentOukrPercent: number | null;
    /** Completeness of lost-revenue pricing; independent of the numeric metric. */
    lostRevenueCompleteness?: LostRevenueCompleteness | null;
    potentialRevenueCompleteness?: LostRevenueCompleteness | null;
    actualRevenueCompleteness?: LostRevenueCompleteness | null;
    availability: DataAvailability[];
};

/** Compact completeness payload for lost revenue. */
export type LostRevenueCompleteness = {
    knownSum: number | null;
    unassigned: number;
    priced: number;
    noMatch: number;
    priceConflict: number;
    invalidPrice: number;
    krStatus: DataAvailabilityStatus;
    complete: boolean;
    status:
        | "complete"
        | "partial-prices"
        | "partial-kr"
        | "missing-kr"
        | "pending"
        | "error"
        | "empty";
};

export type EvaluateMeasuresInput = {
    selectedByMkb: Array<{
        mkbCode: string;
        selection: RecommendationSelectionResult;
    }>;
    visitServices: VisitServiceForMatching[];
};

export type EvaluateMeasuresResult = {
    measures: ProcessedMeasure[];
    unmatchedVisitServices: VisitServiceForMatching[];
    unresolvedMkb: Array<{
        mkbCode: string;
        reason: string;
        candidates: Array<{
            id: string;
            title: string;
            ageCategory: string;
            matchCount: number;
            matchRatio: number;
        }>;
    }>;
};
