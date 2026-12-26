import { pollAnalyticsChunk } from "@/lib/analytics/client/pollAnalyticsChunk";
import type { AnalyticalChunkResult, AnalyticalGroupRow } from "@/lib/analytics/service/types";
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
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import type { FiltersState } from "@/context/FiltersContext";
import type { DateRange } from "react-day-picker";

export type OukrMetricFields = {
    oukr: number | null;
    matchedRequired: number | null;
    assignability: number | null;
    assignedBeyondKr: number | null;
    oukrDeviation: number | null;
    lostRevenue: number | null;
    lostRevenueStatus: AnalyticalGroupRow["status"];
    lostRevenueCoverage: AnalyticalGroupRow["coverage"];
    potentialRevenue: number | null;
    potentialRevenueStatus: AnalyticalGroupRow["status"];
    potentialRevenueCoverage: AnalyticalGroupRow["coverage"];
    actualRevenue: number | null;
    actualRevenueStatus: AnalyticalGroupRow["status"];
    actualRevenueCoverage: AnalyticalGroupRow["coverage"];
    status: AnalyticalGroupRow["status"];
    coverage: AnalyticalGroupRow["coverage"];
};

export function readOukrFields(group: AnalyticalGroupRow): OukrMetricFields {
    return {
        oukr: toFiniteOrNull(group.metrics[METRIC_OUKR]),
        matchedRequired: toFiniteOrNull(group.metrics[METRIC_MATCHED_REQUIRED]),
        assignability: toFiniteOrNull(group.metrics[METRIC_OUKR_ASSIGNABILITY]),
        assignedBeyondKr: toFiniteOrNull(group.metrics[METRIC_ASSIGNED_BEYOND_KR]),
        oukrDeviation: toFiniteOrNull(group.metrics[METRIC_OUKR_DEVIATION]),
        lostRevenue: toFiniteOrNull(group.metrics[METRIC_LOST_REVENUE]),
        lostRevenueStatus: group.metricStatuses?.[METRIC_LOST_REVENUE] ?? group.status,
        lostRevenueCoverage: group.metricCoverage?.[METRIC_LOST_REVENUE] ?? group.coverage,
        potentialRevenue: toFiniteOrNull(group.metrics[METRIC_POTENTIAL_REVENUE]),
        potentialRevenueStatus:
            group.metricStatuses?.[METRIC_POTENTIAL_REVENUE] ?? group.status,
        potentialRevenueCoverage:
            group.metricCoverage?.[METRIC_POTENTIAL_REVENUE] ?? group.coverage,
        actualRevenue: toFiniteOrNull(group.metrics[METRIC_ACTUAL_REVENUE]),
        actualRevenueStatus: group.metricStatuses?.[METRIC_ACTUAL_REVENUE] ?? group.status,
        actualRevenueCoverage: group.metricCoverage?.[METRIC_ACTUAL_REVENUE] ?? group.coverage,
        status: group.status,
        coverage: group.coverage,
    };
}

function toFiniteOrNull(value: number | null | undefined): number | null {
    return value != null && Number.isFinite(value) ? value : null;
}

export type PollOukrEnrichmentOptions = {
    filters: FiltersState;
    dateRange?: DateRange | undefined;
    groupBy:
        | "nosology"
        | "doctor"
        | "specialty"
        | "doctor-within-nosology"
        | "visit"
        | "none";
    grain?: "visit" | "visit-mkb";
    /** Priority ICD codes (comma-joined by caller or array). */
    priority?: string[] | string;
    /** Priority / response visit ids for visit grain pages. */
    visitIds?: string[];
    /** Restrict returned groups to these keys (case-insensitive). */
    responseKeys?: string[];
    contextDoctorId?: string | null;
    contextNosology?: string | null;
    contextSpecialty?: string | null;
    onChunk: (result: AnalyticalChunkResult) => void;
    onGiveUp?: () => void;
    shouldCancel?: () => boolean;
    maxRounds?: number;
    maxStallRounds?: number;
    maxFingerprintResets?: number;
    fetchChunk?: (url: string) => Promise<AnalyticalChunkResult>;
};

/**
 * Shared client progressive loader for OUKR / assignability enrichment.
 * All Stage 4 pages should use this instead of page-specific poll loops.
 */
export async function pollOukrEnrichment(
    options: PollOukrEnrichmentOptions
): Promise<"done" | "cancelled" | "gave-up"> {
    const priority = Array.isArray(options.priority)
        ? options.priority.join(",")
        : options.priority ?? "";
    const visitIds = options.visitIds ?? [];
    const responseKeys = options.responseKeys ?? visitIds;

    const fetchChunk =
        options.fetchChunk ??
        (async (url: string) => {
            const response = await fetch(url, { cache: "no-store" });
            if (!response.ok) {
                throw new Error(`Analytics chunk failed: ${response.status}`);
            }
            return response.json() as Promise<AnalyticalChunkResult>;
        });

    return pollAnalyticsChunk({
        fetchChunk: () => {
            const url = buildUrlWithTopFilters("/api/analytics/chunk", options.filters, {
                dateRange: options.dateRange,
                extraParams: {
                    groupBy: options.groupBy,
                    ...(options.grain ? { grain: options.grain } : {}),
                    metrics: `${METRIC_OUKR},${METRIC_MATCHED_REQUIRED},${METRIC_OUKR_ASSIGNABILITY},${METRIC_ASSIGNED_BEYOND_KR},${METRIC_OUKR_DEVIATION},${METRIC_LOST_REVENUE},${METRIC_POTENTIAL_REVENUE},${METRIC_ACTUAL_REVENUE}`,
                    ...(priority ? { priority } : {}),
                    ...(visitIds.length > 0 ? { priorityVisits: visitIds.join(",") } : {}),
                    ...(responseKeys.length > 0 ? { responseKeys: responseKeys.join(",") } : {}),
                    ...(options.contextDoctorId
                        ? { contextDoctorId: options.contextDoctorId }
                        : {}),
                    ...(options.contextNosology
                        ? { contextNosology: options.contextNosology }
                        : {}),
                    ...(options.contextSpecialty
                        ? { contextSpecialty: options.contextSpecialty }
                        : {}),
                },
            });
            return fetchChunk(url);
        },
        getProgress: (payload) => ({
            datasetFingerprint: payload.progress.datasetFingerprint,
            done: payload.progress.done,
            readyCount: payload.progress.unitsReady,
        }),
        onChunk: options.onChunk,
        onGiveUp: options.onGiveUp,
        shouldCancel: options.shouldCancel,
        maxRounds: options.maxRounds,
        maxStallRounds: options.maxStallRounds,
        maxFingerprintResets: options.maxFingerprintResets,
    });
}
