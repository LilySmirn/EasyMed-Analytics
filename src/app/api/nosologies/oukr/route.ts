import { NextResponse } from "next/server";
import { isExcelDataSource } from "@/lib/dataSource";
import { processOukrChunk } from "@/lib/analytics/oukr/processChunk";
import { getAnalyticalVisitSource } from "@/lib/analytics/visitSourceFactory";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Hobby/Pro-safe default; overridden via query when needed. */
export const maxDuration = 60;

function parsePriorityCodes(raw: string | null): string[] {
    if (!raw) return [];
    return raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
}

/**
 * Time-boxed OUKR computation for current nosology filters.
 * Client calls repeatedly until progress.done (or gives up on stalled generation).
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
    const filter = {
        branch: searchParams.get("branch"),
        specialty: searchParams.get("specialty"),
        type: searchParams.get("type"),
        doctor: searchParams.get("doctor"),
        dateFrom: searchParams.get("dateFrom") ?? searchParams.get("from"),
        dateTo: searchParams.get("dateTo") ?? searchParams.get("to"),
    };

    const priorityMkbCodes = parsePriorityCodes(searchParams.get("priority"));
    const budgetMs = Number(searchParams.get("budgetMs") ?? 2800);
    const maxKrFetches = Number(searchParams.get("maxKrFetches") ?? 24);
    const maxContributions = Number(searchParams.get("maxContributions") ?? 1200);

    try {
        const result = await processOukrChunk({
            source,
            filter,
            priorityMkbCodes,
            budgetMs: Number.isFinite(budgetMs) ? budgetMs : 2800,
            maxKrFetches: Number.isFinite(maxKrFetches) ? maxKrFetches : 24,
            maxContributions: Number.isFinite(maxContributions) ? maxContributions : 1200,
            krConcurrency: 6,
        });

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
