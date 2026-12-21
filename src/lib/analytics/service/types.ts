import type {
    AnalyticalFilterInput,
    AnalyticalPageContext,
    NormalizedAnalyticalFilter,
} from "@/lib/analytics/filters/types";
import type { AnalyticalVisit, AnalyticalVisitSource } from "@/lib/analytics/types";
import type {
    ProcessedVisit,
    ProcessedVisitMkb,
} from "@/lib/analytics/process/types";
import type { CacheStore } from "@/lib/analytics/cache/types";

/** How processed units are bucketed before metric aggregation. */
export type AnalyticalGroupBy =
    | "nosology"
    | "doctor"
    | "specialty"
    | "doctor-within-nosology"
    | "visit"
    | "none";

/** Analysis grain for individual values feeding aggregation. */
export type AnalyticalGrain = "visit-mkb" | "visit";

export type AnalyticalQuery = {
    /** Global TopFilters (or already normalized filter). */
    filter?: AnalyticalFilterInput | NormalizedAnalyticalFilter | null;
    /** Page drill-down context; combined via combineAnalyticalFilter. */
    context?: AnalyticalPageContext | null;
    /** Metric ids from metricRegistry. */
    metrics: string[];
    groupBy?: AnalyticalGroupBy;
    /**
     * Preferred grain. Defaults from groupBy:
     * nosology / doctor-within-nosology → visit-mkb; otherwise visit.
     */
    grain?: AnalyticalGrain;
    /** Prioritize these ICD codes (normalized matching). */
    priorityMkbCodes?: string[];
    /** Prioritize these scoped visit ids. */
    priorityVisitIds?: string[];
    /** Soft wall-clock budget for one chunk (ms). */
    budgetMs?: number;
    maxKrFetches?: number;
    /** Max visit×MKB (or visit) units to process in this chunk. */
    maxProcessUnits?: number;
    krConcurrency?: number;
};

export type AnalyticalCoverage = {
    /**
     * Units whose processing attempt finished.
     * Includes missing-kr and error; not a count of successful metric calculations.
     */
    ready: number;
    total: number;
    missingKr: number;
    error: number;
    pending: number;
    fallback: number;
    /** Units with source data sufficient to calculate KR-dependent metrics. */
    calculated?: number;
    /** Visit-level units with incomplete diagnosis coverage. */
    incomplete?: number;
    grain?: AnalyticalGrain;
};

export type AnalyticalGroupMetricStatus =
    | "ok"
    | "pending"
    | "partial"
    | "missing-kr"
    | "error"
    | "empty";

export type AnalyticalGroupRow = {
    /** Stable group key (normalized where applicable). */
    key: string;
    /** Display labels / ids for UI mapping. */
    labels: {
        mkbCode?: string;
        doctorId?: string;
        specialty?: string;
        visitId?: string;
    };
    /** Aggregated metric values by metric id. */
    metrics: Record<string, number | null>;
    status: AnalyticalGroupMetricStatus;
    coverage: AnalyticalCoverage;
    /** Completeness of each requested metric; independent of processing progress. */
    metricStatuses?: Record<string, AnalyticalGroupMetricStatus>;
    metricCoverage?: Record<string, AnalyticalCoverage>;
};

export type AnalyticalChunkProgress = {
    datasetFingerprint: string;
    processCacheVersion: string;
    krReady: number;
    krTotal: number;
    unitsReady: number;
    unitsTotal: number;
    done: boolean;
    budgetExhausted: boolean;
    /** True when requested metrics do not require clinical recommendations. */
    krNotRequired: boolean;
};

export type AnalyticalDiagnosticsSnapshot = {
    krUpstreamFetches: number;
    matchingRuns: number;
    visitsProcessed: number;
    visitMkbProcessed: number;
    processCacheHits: number;
    processCacheMisses: number;
    krCacheHits: number;
    krCacheMisses: number;
    processMs: number;
    estimatedProcessCacheBytes: number;
};

export type AnalyticalChunkResult = {
    groups: AnalyticalGroupRow[];
    progress: AnalyticalChunkProgress;
    diagnostics: AnalyticalDiagnosticsSnapshot;
    filter: NormalizedAnalyticalFilter;
    grain: AnalyticalGrain;
    groupBy: AnalyticalGroupBy;
};

export type AnalyticsServiceOptions = {
    source: AnalyticalVisitSource;
    store?: CacheStore;
};

export type GetProcessedVisitOptions = {
    visit: AnalyticalVisit;
    /** When false, do not start KR fetches — pending stays pending. */
    fetchKr?: boolean;
    store?: CacheStore;
};

export type CachedProcessedVisitMkb = {
    processCacheVersion: string;
    datasetFingerprint: string;
    /** Fingerprint of KR payload used for this entry (or status token). */
    krFingerprint: string;
    visitId: string;
    mkbCode: string;
    /** Metrics-oriented view (safe for aggregation; measures may be empty). */
    processed: ProcessedVisitMkb;
    /** Compact reconstruction payload (stage 3.1). */
    compact?: import("@/lib/analytics/service/compactCache").CompactVisitMkbRecord;
};

export type CachedProcessedVisit = {
    processCacheVersion: string;
    datasetFingerprint: string;
    /** Combined fingerprint of per-MKB KR inputs. */
    krFingerprint: string;
    visitId: string;
    /** Metrics-oriented view (safe for aggregation; measures may be empty). */
    processed: ProcessedVisit;
    /** Compact reconstruction payload (stage 3.1). */
    compact?: import("@/lib/analytics/service/compactCache").CompactVisitRecord;
};
