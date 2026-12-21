import {
    ASSIGNMENT_METRIC_IDS,
    METRIC_ASSIGNED_TOTAL,
    METRIC_AVG_ASSIGNMENTS_PER_VISIT,
    METRIC_VISITS_WITHOUT_ASSIGNMENTS,
} from "@/lib/analytics/metrics/definitions/assignments.js";
import { createAnalyticsService } from "@/lib/analytics/service/analyticsService";
import type {
    AnalyticalGroupBy,
    AnalyticalGrain,
    AnalyticalGroupRow,
} from "@/lib/analytics/service/types";
import type { AnalyticalPageContext } from "@/lib/analytics/filters/types";
import { getAnalyticalVisitSource } from "@/lib/analytics/visitSourceFactory";

export type AssignmentFilterInput = {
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
};

export type AssignmentMetricFields = {
    assignedTotal: number | null;
    avgAssignmentsPerVisit: number | null;
    visitsWithoutAssignments: number | null;
};

function toFiniteOrNull(value: number | null | undefined): number | null {
    return value != null && Number.isFinite(value) ? value : null;
}

export function readAssignmentFields(
    group: AnalyticalGroupRow | null | undefined
): AssignmentMetricFields {
    if (!group) {
        return {
            assignedTotal: null,
            avgAssignmentsPerVisit: null,
            visitsWithoutAssignments: null,
        };
    }

    return {
        assignedTotal: toFiniteOrNull(group.metrics[METRIC_ASSIGNED_TOTAL]),
        avgAssignmentsPerVisit: toFiniteOrNull(
            group.metrics[METRIC_AVG_ASSIGNMENTS_PER_VISIT]
        ),
        visitsWithoutAssignments: toFiniteOrNull(
            group.metrics[METRIC_VISITS_WITHOUT_ASSIGNMENTS]
        ),
    };
}

export function assignmentFilterFromSearchParams(
    searchParams: URLSearchParams
): AssignmentFilterInput {
    return {
        branch: searchParams.get("branch"),
        specialty: searchParams.get("specialty"),
        type: searchParams.get("type"),
        doctor: searchParams.get("doctor"),
        doctorId: searchParams.get("doctorId"),
        dateFrom: searchParams.get("dateFrom") ?? searchParams.get("from"),
        dateTo: searchParams.get("dateTo") ?? searchParams.get("to"),
        from: searchParams.get("from"),
        to: searchParams.get("to"),
        nosology: searchParams.get("nosology"),
        mkb: searchParams.get("mkb"),
        mkbCode: searchParams.get("mkbCode"),
    };
}

/**
 * KR-independent assignment metrics for the current filtered selection.
 * Completes in one pass: no clinical recommendation fetch or matching.
 */
export async function computeAssignmentMetricGroups(options: {
    filter?: AssignmentFilterInput | null;
    context?: AnalyticalPageContext | null;
    groupBy: AnalyticalGroupBy;
    grain?: AnalyticalGrain;
}): Promise<AnalyticalGroupRow[]> {
    const source = getAnalyticalVisitSource();
    if (!source) return [];

    const service = createAnalyticsService({ source });
    const result = await service.processChunk({
        filter: options.filter ?? {},
        context: options.context ?? null,
        metrics: ASSIGNMENT_METRIC_IDS.slice(),
        groupBy: options.groupBy,
        grain: options.grain,
        budgetMs: 12_000,
        maxKrFetches: 0,
        maxProcessUnits: 100_000,
    });

    return result.groups;
}

export function indexAssignmentGroups(
    groups: AnalyticalGroupRow[],
    keyFn: (group: AnalyticalGroupRow) => string[]
): Map<string, AnalyticalGroupRow> {
    const index = new Map<string, AnalyticalGroupRow>();
    for (const group of groups) {
        for (const key of keyFn(group)) {
            const normalized = key.trim();
            if (!normalized) continue;
            index.set(normalized, group);
            index.set(normalized.toLowerCase(), group);
        }
    }
    return index;
}
