import { NextResponse } from "next/server";
import {
    isValidMkbCodeParam,
    normalizeUpstreamRecommendations,
} from "@/lib/clinicalRecommendations/normalizeUpstream";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import type { ClinicalRecommendationsResponse } from "@/lib/clinicalRecommendations/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };
const EASYMED_MKB_URL = "https://easymed.pro/php/API/get-mkb.php";

function getCredentials() {
    const username = process.env.EASYMED_API_USERNAME?.trim();
    const password = process.env.EASYMED_API_PASSWORD?.trim();

    if (!username || !password) {
        return null;
    }

    return { username, password };
}

function buildUpstreamUrl(code: string, username: string, password: string) {
    const upstreamUrl = new URL(EASYMED_MKB_URL);
    upstreamUrl.searchParams.set("code", code);
    upstreamUrl.searchParams.set("username", username);
    upstreamUrl.searchParams.set("password", password);
    return upstreamUrl;
}

export async function GET(req: Request) {
    const { searchParams } = new URL(req.url);
    const rawCode = searchParams.get("code");

    if (!isValidMkbCodeParam(rawCode)) {
        return NextResponse.json(
            { error: "Missing required parameter: code" },
            { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        );
    }

    const credentials = getCredentials();
    if (!credentials) {
        return NextResponse.json(
            { error: "Clinical recommendations API is not configured" },
            { status: 503, headers: PRIVATE_NO_STORE_HEADERS }
        );
    }

    const code = normalizeMkbCode(rawCode);

    try {
        const upstreamUrl = buildUpstreamUrl(code, credentials.username, credentials.password);
        const upstreamResponse = await fetch(upstreamUrl, {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store",
        });

        if (!upstreamResponse.ok) {
            return NextResponse.json(
                { error: "Upstream clinical recommendations request failed" },
                { status: 502, headers: PRIVATE_NO_STORE_HEADERS }
            );
        }

        const upstreamPayload = await upstreamResponse.json();
        const recommendations = normalizeUpstreamRecommendations(upstreamPayload, code);

        const payload: ClinicalRecommendationsResponse = {
            code,
            recommendations,
        };

        return NextResponse.json(payload, { headers: PRIVATE_NO_STORE_HEADERS });
    } catch {
        return NextResponse.json(
            { error: "Failed to load clinical recommendations" },
            { status: 502, headers: PRIVATE_NO_STORE_HEADERS }
        );
    }
}
