import { METRIC_VISIT_COUNT } from "@/lib/analytics/service/visitCountMetric.js";
import { createAnalyticsService } from "@/lib/analytics/service/analyticsService";
import type {
    AnalyticalGroupBy,
    AnalyticalGrain,
    AnalyticalGroupRow,
} from "@/lib/analytics/service/types";
import type {
    AnalyticalFilterInput,
    AnalyticalPageContext,
} from "@/lib/analytics/filters/types";
import { getAnalyticalVisitSource } from "@/lib/analytics/visitSourceFactory";

/**
 * KR-independent visit counts for the current filtered selection.
 * Uses the shared visitCount metric, common filtering, and grouping.
 * Completes in one pass: no clinical recommendation fetch, matching, or finance.
 */
export async function computeVisitCountGroups(options: {
    filter?: AnalyticalFilterInput | null;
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
        metrics: [METRIC_VISIT_COUNT],
        groupBy: options.groupBy,
        grain: options.grain,
        budgetMs: 12_000,
        maxKrFetches: 0,
        maxProcessUnits: 100_000,
    });

    return result.groups;
}

export function readVisitCount(
    group: AnalyticalGroupRow | null | undefined
): number {
    const value = group?.metrics?.[METRIC_VISIT_COUNT];
    return value != null && Number.isFinite(value) ? value : 0;
}

export function readSelectionVisitCount(groups: AnalyticalGroupRow[]): number {
    if (groups.length === 0) return 0;
    return readVisitCount(groups[0]);
}

export function indexVisitCountGroups(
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
