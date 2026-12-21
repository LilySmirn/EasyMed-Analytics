import { NextResponse } from "next/server";
import { isExcelDataSource } from "@/lib/dataSource";
import {
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "@/lib/analytics/metrics/definitions/oukr.js";
import {
    analyticsChunkParamsFromSearchParams,
    runAnalyticsChunkRequest,
} from "@/lib/analytics/service/chunkRequest";
import { getAnalyticalVisitSource } from "@/lib/analytics/visitSourceFactory";
import type { OukrCellStatus, OukrChunkResult, OukrNosologyMetric } from "@/lib/analytics/oukr/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Hobby/Pro-safe default; overridden via query when needed. */
export const maxDuration = 60;

/**
 * Time-boxed OUKR computation for current nosology filters.
 * Thin legacy adapter over the shared /analytics/chunk pipeline.
 */
export async function GET(request: Request) {
    if (!isExcelDataSource()) {
        return NextResponse.json(
            { error: "OUKR enrichment is only available in excel mode" },
            { status: 400, headers: { "Cache-Control": "private, no-store" } }
        );
    }

    const source = getAnalyticalVisitSource();
    if (!source) {
        return NextResponse.json(
            { error: "Analytical visit source is not configured" },
            { status: 503, headers: { "Cache-Control": "private, no-store" } }
        );
    }

    const { searchParams } = new URL(request.url);
    const params = analyticsChunkParamsFromSearchParams(searchParams);

    try {
        const chunk = await runAnalyticsChunkRequest({
            source,
            params: {
                ...params,
                groupBy: "nosology",
                grain: "visit-mkb",
                metrics: `${METRIC_OUKR},${METRIC_OUKR_ASSIGNABILITY}`,
            },
        });

        const metrics: OukrNosologyMetric[] = chunk.groups.map((group) => {
            const status = mapGroupStatus(group.status);
            return {
                mkbCode: group.labels.mkbCode || group.key,
                oukr: toFiniteOrNull(group.metrics[METRIC_OUKR]),
                oukrStatus: status,
                oukrCoverage: {
                    ready: group.coverage.ready,
                    total: group.coverage.total,
                    missingKr: group.coverage.missingKr,
                    error: group.coverage.error,
                    pending: group.coverage.pending,
                    fallback: group.coverage.fallback,
                    calculated: group.coverage.calculated,
                    incomplete: group.coverage.incomplete,
                    grain: group.coverage.grain,
                },
                assignedOUKRAvg: toFiniteOrNull(group.metrics[METRIC_OUKR_ASSIGNABILITY]),
            };
        });

        const result: OukrChunkResult = {
            metrics,
            progress: {
                datasetFingerprint: chunk.progress.datasetFingerprint,
                krReady: chunk.progress.krReady,
                krTotal: chunk.progress.krTotal,
                contributionsReady: chunk.progress.unitsReady,
                contributionsTotal: chunk.progress.unitsTotal,
                done: chunk.progress.done,
                budgetExhausted: chunk.progress.budgetExhausted,
            },
        };

        return NextResponse.json(result, {
            headers: {
                "Cache-Control": "private, no-store",
                "X-Data-Source": "excel",
                "X-Oukr-Done": result.progress.done ? "1" : "0",
                "X-Oukr-Fingerprint": result.progress.datasetFingerprint,
            },
        });
    } catch (error) {
        console.error("[api/nosologies/oukr] failed", error);
        return NextResponse.json(
            { error: "Failed to compute OUKR chunk" },
            { status: 500, headers: { "Cache-Control": "private, no-store" } }
        );
    }
}

function mapGroupStatus(status: string): OukrCellStatus {
    if (
        status === "ok" ||
        status === "pending" ||
        status === "partial" ||
        status === "missing-kr" ||
        status === "error"
    ) {
        return status;
    }
    if (status === "empty") return "missing-kr";
    return "pending";
}

function toFiniteOrNull(value: number | null | undefined): number | null {
    return value != null && Number.isFinite(value) ? value : null;
}
