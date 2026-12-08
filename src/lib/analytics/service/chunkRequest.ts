import {
    METRIC_MATCHED_REQUIRED,
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "@/lib/analytics/metrics/definitions/oukr.js";
import { createAnalyticsService } from "@/lib/analytics/service/analyticsService";
import type {
    AnalyticalChunkResult,
    AnalyticalGroupBy,
    AnalyticalGrain,
} from "@/lib/analytics/service/types";
import type { AnalyticalVisitSource } from "@/lib/analytics/types";
import type { CacheStore } from "@/lib/analytics/cache/types";
import {
    analyticsChunkParamsFromSearchParams as parseSearchParams,
    parseCsv,
} from "@/lib/analytics/service/chunkRequestParams.js";

const DEFAULT_METRICS = [METRIC_OUKR, METRIC_MATCHED_REQUIRED, METRIC_OUKR_ASSIGNABILITY];

const GROUP_BY_VALUES = new Set<AnalyticalGroupBy>([
    "nosology",
    "doctor",
    "specialty",
    "doctor-within-nosology",
    "visit",
    "none",
]);

const GRAIN_VALUES = new Set<AnalyticalGrain>(["visit", "visit-mkb"]);

export type AnalyticsChunkRequestParams = {
    groupBy?: string | null;
    grain?: string | null;
    metrics?: string | null;
    priority?: string | null;
    priorityVisits?: string | null;
    responseKeys?: string | null;
    budgetMs?: string | null;
    maxKrFetches?: string | null;
    maxProcessUnits?: string | null;
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    doctorId?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
    nosology?: string | null;
    mkb?: string | null;
    mkbCode?: string | null;
    contextDoctorId?: string | null;
    contextNosology?: string | null;
    contextSpecialty?: string | null;
};

function parseGroupBy(raw: string | null | undefined): AnalyticalGroupBy {
    const value = (raw ?? "nosology").trim() as AnalyticalGroupBy;
    return GROUP_BY_VALUES.has(value) ? value : "nosology";
}

function parseGrain(
    raw: string | null | undefined,
    groupBy: AnalyticalGroupBy
): AnalyticalGrain | undefined {
    if (!raw) return undefined;
    const value = raw.trim() as AnalyticalGrain;
    if (!GRAIN_VALUES.has(value)) return undefined;
    // Allow explicit override; defaults remain in processChunk/dependencies.
    void groupBy;
    return value;
}

function parseMetrics(raw: string | null | undefined): string[] {
    const parsed = parseCsv(raw);
    return parsed.length > 0 ? parsed : DEFAULT_METRICS.slice();
}

export function analyticsChunkParamsFromSearchParams(
    searchParams: URLSearchParams
): AnalyticsChunkRequestParams {
    return parseSearchParams(searchParams);
}

/**
 * Shared analytics chunk runner for all Stage 4 pages.
 * Metrics-only aggregation via createAnalyticsService().processChunk.
 */
export async function runAnalyticsChunkRequest(options: {
    source: AnalyticalVisitSource;
    params: AnalyticsChunkRequestParams;
    store?: CacheStore;
}): Promise<AnalyticalChunkResult> {
    const { params, source, store } = options;
    const groupBy = parseGroupBy(params.groupBy);
    const grain = parseGrain(params.grain, groupBy);
    const metrics = parseMetrics(params.metrics);

    const budgetMs = Number(params.budgetMs ?? 2800);
    const maxKrFetches = Number(params.maxKrFetches ?? 24);
    const maxProcessUnits = Number(params.maxProcessUnits ?? 1200);

    const service = createAnalyticsService({ source, store });
    const result = await service.processChunk({
        filter: {
            branch: params.branch,
            specialty: params.specialty,
            type: params.type,
            doctor: params.doctor,
            doctorId: params.doctorId,
            dateFrom: params.dateFrom ?? params.from,
            dateTo: params.dateTo ?? params.to,
            nosology: params.nosology,
            mkb: params.mkb,
            mkbCode: params.mkbCode,
        },
        context: {
            doctorId: params.contextDoctorId,
            nosologyCode: params.contextNosology,
            specialty: params.contextSpecialty,
            analysisLevel:
                grain ??
                (groupBy === "nosology" || groupBy === "doctor-within-nosology"
                    ? "visit-mkb"
                    : "visit"),
        },
        metrics,
        groupBy,
        grain,
        priorityMkbCodes: parseCsv(params.priority),
        priorityVisitIds: parseCsv(params.priorityVisits),
        budgetMs: Number.isFinite(budgetMs) ? budgetMs : 2800,
        maxKrFetches: Number.isFinite(maxKrFetches) ? maxKrFetches : 24,
        maxProcessUnits: Number.isFinite(maxProcessUnits) ? maxProcessUnits : 1200,
        krConcurrency: 6,
    });

    const responseKeys = new Set(parseCsv(params.responseKeys).map((key) => key.toLowerCase()));
    if (responseKeys.size === 0) {
        return result;
    }

    return {
        ...result,
        groups: result.groups.filter((group) => {
            if (responseKeys.has(group.key.toLowerCase())) return true;
            const doctorId = group.labels.doctorId?.toLowerCase();
            const visitId = group.labels.visitId?.toLowerCase();
            const mkb = group.labels.mkbCode?.toLowerCase();
            const specialty = group.labels.specialty?.toLowerCase();
            return (
                (doctorId != null && responseKeys.has(doctorId)) ||
                (visitId != null && responseKeys.has(visitId)) ||
                (mkb != null && responseKeys.has(mkb)) ||
                (specialty != null && responseKeys.has(specialty))
            );
        }),
    };
}
