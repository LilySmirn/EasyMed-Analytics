import { NextResponse } from "next/server";
import { isValidMkbCodeParam } from "@/lib/clinicalRecommendations/normalizeUpstream";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import {
    getClinicalRecommendationsCached,
} from "@/lib/analytics/clinicalRecommendations/krCache";
import { fetchUpstreamClinicalRecommendations } from "@/lib/analytics/clinicalRecommendations/serverFetch";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

/**
 * Appointment-details KR endpoint.
 * Uses the shared server fetch + process cache when available, without touching
 * the browser sessionStorage cache used by the appointment page client.
 */
export async function GET(req: Request) {
    const { searchParams } = new URL(req.url);
    const rawCode = searchParams.get("code");

    if (!isValidMkbCodeParam(rawCode)) {
        return NextResponse.json(
            { error: "Missing required parameter: code" },
            { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        );
    }

    const code = normalizeMkbCode(rawCode);

    try {
        // Prefer process cache (shared with OUKR). On miss, fetch upstream once.
        const cached = await getClinicalRecommendationsCached(code);
        if (cached.status === "error") {
            const status =
                cached.httpStatus === 400
                    ? 400
                    : cached.httpStatus === 503
                      ? 503
                      : 502;
            return NextResponse.json(
                { error: cached.error },
                { status, headers: PRIVATE_NO_STORE_HEADERS }
            );
        }

        return NextResponse.json(
            {
                code: cached.mkbCode,
                recommendations: cached.recommendations,
            },
            { headers: PRIVATE_NO_STORE_HEADERS }
        );
    } catch {
        // Fallback path if cache layer throws unexpectedly.
        const result = await fetchUpstreamClinicalRecommendations(code);
        if (result.status === "error") {
            const status =
                result.httpStatus === 400
                    ? 400
                    : result.httpStatus === 503
                      ? 503
                      : 502;
            return NextResponse.json(
                { error: result.error },
                { status, headers: PRIVATE_NO_STORE_HEADERS }
            );
        }

        return NextResponse.json(result.data, { headers: PRIVATE_NO_STORE_HEADERS });
    }
}
