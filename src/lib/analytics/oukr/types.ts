import type { RecommendationFallbackReason } from "@/lib/clinicalRecommendations/types";

export type OukrCellStatus =
    | "ok"
    | "pending"
    | "partial"
    | "missing-kr"
    | "error";

export type OukrContributionStatus = "ok" | "missing-kr" | "error" | "pending";

/**
 * Per visit×MKB contribution shared by OUKR and derived metrics.
 * Computed once per pair; aggregation rules differ per indicator.
 */
export type OukrContribution = {
    status: OukrContributionStatus;
    /**
     * OUKR count for this pair (unique required-diagnostics).
     * Alias of `oukr` kept for backward compatibility with sum aggregation.
     * Set when status === "ok" (including explicit 0).
     */
    value: number | null;
    /** Unique required-diagnostics count for the selected KR. */
    oukr: number | null;
    /** How many of those required diagnostics matched visit services. */
    matchedRequired: number | null;
    /**
     * Individual assignability percent: matchedRequired / oukr × 100.
     * null when oukr === 0 or status !== "ok" (excluded from average).
     */
    appointmentOukrPercent: number | null;
    selectedViaFallback: boolean;
    fallbackReason: RecommendationFallbackReason | null;
    recommendationId: string | null;
    recommendationTitle: string | null;
    error?: string | null;
};

export type OukrNosologyMetric = {
    mkbCode: string;
    oukr: number | null;
    oukrStatus: OukrCellStatus;
    oukrCoverage: {
        ready: number;
        total: number;
        missingKr: number;
        error: number;
        pending: number;
        fallback: number;
        calculated?: number;
        incomplete?: number;
        grain?: "visit" | "visit-mkb";
    };
    /** Arithmetic mean of individual appointmentOukrPercent values. */
    assignedOUKRAvg: number | null;
};

export type OukrChunkProgress = {
    datasetFingerprint: string;
    krReady: number;
    krTotal: number;
    contributionsReady: number;
    contributionsTotal: number;
    done: boolean;
    /** True when this request stopped early due to time budget. */
    budgetExhausted: boolean;
};

export type OukrChunkResult = {
    metrics: OukrNosologyMetric[];
    progress: OukrChunkProgress;
};
