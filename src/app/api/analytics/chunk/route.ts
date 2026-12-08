import { NextResponse } from "next/server";
import { isExcelDataSource } from "@/lib/dataSource";
import {
    analyticsChunkParamsFromSearchParams,
    runAnalyticsChunkRequest,
} from "@/lib/analytics/service/chunkRequest";
import { getAnalyticalVisitSource } from "@/lib/analytics/visitSourceFactory";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Hobby/Pro-safe default; overridden via query when needed. */
export const maxDuration = 60;

/**
 * Shared progressive analytics chunk API for all analytical pages.
 * Returns metrics-only groups from createAnalyticsService().processChunk.
 */
export async function GET(request: Request) {
    if (!isExcelDataSource()) {
        return NextResponse.json(
            { error: "Analytics chunk enrichment is only available in excel mode" },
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

    try {
        const result = await runAnalyticsChunkRequest({
            source,
            params: analyticsChunkParamsFromSearchParams(searchParams),
        });

        return NextResponse.json(result, {
            headers: {
                "Cache-Control": "private, no-store",
                "X-Data-Source": "excel",
                "X-Analytics-Done": result.progress.done ? "1" : "0",
                "X-Analytics-Fingerprint": result.progress.datasetFingerprint,
                "X-Analytics-GroupBy": result.groupBy,
                "X-Analytics-Grain": result.grain,
            },
        });
    } catch (error) {
        console.error("[api/analytics/chunk] failed", error);
        return NextResponse.json(
            { error: "Failed to compute analytics chunk" },
            { status: 500, headers: { "Cache-Control": "private, no-store" } }
        );
    }
}
