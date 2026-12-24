import type { CacheStore } from "@/lib/analytics/cache/types";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import {
    combineAnalyticalFilter,
    normalizeAnalyticalFilter,
} from "@/lib/analytics/filters";
import type {
    AnalyticalFilterInput,
    AnalyticalPageContext,
    NormalizedAnalyticalFilter,
} from "@/lib/analytics/filters/types";
import type { ProcessedVisit, ProcessedVisitMkb } from "@/lib/analytics/process/types";
import { projectAppointmentTable } from "@/lib/analytics/process/projectAppointmentTable.js";
import {
    processAnalyticsChunk,
    type ProcessAnalyticsChunkInput,
} from "@/lib/analytics/service/processChunk";
import {
    ensureProcessCacheFingerprint,
    readCachedProcessedVisit,
    readCachedProcessedVisitMkb,
} from "@/lib/analytics/service/processCache";
import {
    getOrProcessVisit,
    getOrProcessVisitMkb,
} from "@/lib/analytics/service/processUnits";
import { aggregateProcessedSelection } from "@/lib/analytics/service/aggregateBy.js";
import type {
    AnalyticalChunkResult,
    AnalyticalGroupBy,
    AnalyticalQuery,
} from "@/lib/analytics/service/types";
import type { AnalyticalVisit, AnalyticalVisitSource } from "@/lib/analytics/types";
import {
    ensureClinicalRecommendationsCached,
    readCachedKr,
} from "@/lib/analytics/clinicalRecommendations/krCache";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";

import "@/lib/analytics/service/visitCountMetric.js";
import "@/lib/analytics/metrics/definitions/assignments.js";
import "@/lib/analytics/metrics/definitions/assignedBeyondKr.js";
import "@/lib/analytics/metrics/definitions/oukrDeviation.js";
import "@/lib/analytics/metrics/definitions/lostRevenue.js";
import { ensureExcelOrganizationPriceCatalogs } from "@/lib/excelDataset/organizationPriceCatalog";
import { getOrganizationPriceFingerprint } from "@/lib/analytics/finance/organizationPriceCatalog.js";
import { isExcelDataSource } from "@/lib/dataSource";

export type AnalyticsService = {
    getFingerprint(): Promise<string>;
    selectVisits(
        filter?: AnalyticalFilterInput | NormalizedAnalyticalFilter | null,
        context?: AnalyticalPageContext | null
    ): Promise<AnalyticalVisit[]>;
    processChunk(query: AnalyticalQuery): Promise<AnalyticalChunkResult>;
    getProcessedVisitMkb(
        visit: AnalyticalVisit,
        mkbCode: string,
        options?: { fetchKr?: boolean }
    ): Promise<ProcessedVisitMkb>;
    getProcessedVisit(
        visit: AnalyticalVisit,
        options?: { fetchKr?: boolean }
    ): Promise<ProcessedVisit>;
    getAppointmentDetails(
        visit: AnalyticalVisit,
        options?: { fetchKr?: boolean }
    ): Promise<{
        processed: ProcessedVisit;
        table: ReturnType<typeof projectAppointmentTable>;
    }>;
    aggregateSelection(input: {
        visits: AnalyticalVisit[];
        metrics: string[];
        groupBy: AnalyticalGroupBy;
        grain?: "visit" | "visit-mkb";
        restrictMkbCodes?: string[] | null;
    }): Promise<ReturnType<typeof aggregateProcessedSelection>>;
};

function resolveFilter(
    filter?: AnalyticalFilterInput | NormalizedAnalyticalFilter | null,
    context?: AnalyticalPageContext | null
): NormalizedAnalyticalFilter {
    if (context) {
        return combineAnalyticalFilter(filter ?? {}, context);
    }
    if (
        filter &&
        typeof filter === "object" &&
        Array.isArray((filter as NormalizedAnalyticalFilter).doctorIds) &&
        Object.prototype.hasOwnProperty.call(filter, "emptySelection")
    ) {
        return filter as NormalizedAnalyticalFilter;
    }
    return normalizeAnalyticalFilter(filter ?? {});
}

/**
 * Shared server-side analytics facade.
 * Pages / thin API routes should prefer this over page-specific pipelines.
 */
export function createAnalyticsService(options: {
    source: AnalyticalVisitSource;
    store?: CacheStore;
}): AnalyticsService {
    const store = options.store ?? getDefaultAnalyticsCacheStore();
    const source = options.source;

    async function ensureFingerprint() {
        const fingerprint = await source.getFingerprint();
        ensureProcessCacheFingerprint(fingerprint, store);
        if (isExcelDataSource()) {
            await ensureExcelOrganizationPriceCatalogs();
        }
        return fingerprint;
    }

    async function ensureKrForVisit(visit: AnalyticalVisit, fetchKr: boolean) {
        if (!fetchKr) return;
        const codes = Array.from(
            new Set(
                (visit.mkbCodes ?? [])
                    .map((code) => normalizeMkbCode(code) || code.trim())
                    .filter(Boolean)
            )
        );
        const missing = codes.filter((code) => !readCachedKr(code, store));
        if (missing.length === 0) return;
        await ensureClinicalRecommendationsCached(missing, {
            store,
            concurrency: 6,
            deadlineAt: Date.now() + 10_000,
        });
    }

    return {
        getFingerprint: () => source.getFingerprint(),

        async selectVisits(filter, context) {
            const normalized = resolveFilter(filter, context);
            return source.getVisits(normalized);
        },

        processChunk(query) {
            const input: ProcessAnalyticsChunkInput = {
                ...query,
                source,
                store,
            };
            return processAnalyticsChunk(input);
        },

        async getProcessedVisitMkb(visit, mkbCode, opts) {
            const fingerprint = await ensureFingerprint();
            await ensureKrForVisit(visit, opts?.fetchKr !== false);
            return getOrProcessVisitMkb({
                visit,
                mkbCode,
                datasetFingerprint: fingerprint,
                store,
                hydrate: true,
            });
        },

        async getProcessedVisit(visit, opts) {
            const fingerprint = await ensureFingerprint();
            await ensureKrForVisit(visit, opts?.fetchKr !== false);
            return getOrProcessVisit({
                visit,
                datasetFingerprint: fingerprint,
                store,
                hydrate: Boolean(opts && "hydrate" in opts ? opts.hydrate : false),
            });
        },

        async getAppointmentDetails(visit, opts) {
            const fingerprint = await ensureFingerprint();
            await ensureKrForVisit(visit, opts?.fetchKr !== false);
            const processed = getOrProcessVisit({
                visit,
                datasetFingerprint: fingerprint,
                store,
                hydrate: true,
            });
            return {
                processed,
                table: projectAppointmentTable(processed),
            };
        },

        async aggregateSelection(input) {
            const fingerprint = await ensureFingerprint();
            const visitsById = new Map(input.visits.map((visit) => [visit.id, visit]));
            return aggregateProcessedSelection({
                visits: input.visits,
                metrics: input.metrics,
                groupBy: input.groupBy,
                grain: input.grain,
                restrictMkbCodes: input.restrictMkbCodes,
                lookupVisitMkb: (visitId: string, mkbCode: string) => {
                    const visit = visitsById.get(visitId);
                    const cached = readCachedProcessedVisitMkb(visitId, mkbCode, {
                        store,
                        datasetFingerprint: fingerprint,
                    }) as ReturnType<typeof readCachedProcessedVisitMkb> & {
                        compact?: { priceFingerprint?: string | null };
                    };
                    if (
                        visit &&
                        cached?.compact &&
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
                lookupVisit: (visitId: string) => {
                    const visit = visitsById.get(visitId);
                    const cached = readCachedProcessedVisit(visitId, {
                        store,
                        datasetFingerprint: fingerprint,
                    }) as ReturnType<typeof readCachedProcessedVisit> & {
                        compact?: { priceFingerprint?: string | null };
                    };
                    if (
                        visit &&
                        cached?.compact &&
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
            });
        },
    };
}
