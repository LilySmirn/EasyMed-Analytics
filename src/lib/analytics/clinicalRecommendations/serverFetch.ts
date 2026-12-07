import {
    isValidMkbCodeParam,
    normalizeUpstreamRecommendations,
} from "@/lib/clinicalRecommendations/normalizeUpstream";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import type { ClinicalRecommendationsResponse } from "@/lib/clinicalRecommendations/types";

const EASYMED_MKB_URL = "https://easymed.pro/php/API/get-mkb.php";
const DEFAULT_TIMEOUT_MS = 12_000;

export type UpstreamCredentials = {
    username: string;
    password: string;
};

export type ServerKrFetchResult =
    | {
          status: "ok";
          data: ClinicalRecommendationsResponse;
      }
    | {
          status: "empty";
          data: ClinicalRecommendationsResponse;
      }
    | {
          status: "error";
          mkbCode: string;
          error: string;
          httpStatus?: number;
      };

export function readUpstreamCredentials(
    env: NodeJS.ProcessEnv = process.env
): UpstreamCredentials | null {
    const username = env.EASYMED_API_USERNAME?.trim();
    const password = env.EASYMED_API_PASSWORD?.trim();
    if (!username || !password) return null;
    return { username, password };
}

function buildUpstreamUrl(code: string, credentials: UpstreamCredentials): URL {
    const upstreamUrl = new URL(EASYMED_MKB_URL);
    upstreamUrl.searchParams.set("code", code);
    upstreamUrl.searchParams.set("username", credentials.username);
    upstreamUrl.searchParams.set("password", credentials.password);
    return upstreamUrl;
}

/**
 * Fetch and normalize clinical recommendations for one MKB from upstream.
 * Shared by /api/clinical-recommendations and the OUKR engine.
 */
export async function fetchUpstreamClinicalRecommendations(
    rawCode: string,
    options?: {
        credentials?: UpstreamCredentials | null;
        timeoutMs?: number;
        fetchImpl?: typeof fetch;
    }
): Promise<ServerKrFetchResult> {
    if (!isValidMkbCodeParam(rawCode)) {
        return {
            status: "error",
            mkbCode: normalizeMkbCode(rawCode),
            error: "Missing or invalid MKB code",
            httpStatus: 400,
        };
    }

    const code = normalizeMkbCode(rawCode);
    const credentials = options?.credentials ?? readUpstreamCredentials();
    if (!credentials) {
        return {
            status: "error",
            mkbCode: code,
            error: "Clinical recommendations API is not configured",
            httpStatus: 503,
        };
    }

    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const fetchImpl = options?.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const upstreamResponse = await fetchImpl(buildUpstreamUrl(code, credentials), {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
        });

        if (!upstreamResponse.ok) {
            return {
                status: "error",
                mkbCode: code,
                error: "Upstream clinical recommendations request failed",
                httpStatus: upstreamResponse.status,
            };
        }

        const upstreamPayload = await upstreamResponse.json();
        const recommendations = normalizeUpstreamRecommendations(upstreamPayload, code);
        const data: ClinicalRecommendationsResponse = { code, recommendations };

        if (recommendations.length === 0) {
            return { status: "empty", data };
        }

        return { status: "ok", data };
    } catch (error) {
        const message =
            error instanceof Error && error.name === "AbortError"
                ? "Upstream clinical recommendations request timed out"
                : error instanceof Error
                  ? error.message
                  : "Failed to load clinical recommendations";
        return {
            status: "error",
            mkbCode: code,
            error: message,
        };
    } finally {
        clearTimeout(timer);
    }
}
