import { readKrCache, withKrInFlight, writeKrCache } from "./cache.js";
import { normalizeMkbCode } from "./normalizeText.js";

/**
 * @param {string} mkbCode
 * @returns {Promise<import("./types.ts").ClinicalRecommendationsResponse>}
 */
async function requestClinicalRecommendations(mkbCode) {
    const code = normalizeMkbCode(mkbCode);
    const response = await fetch(
        `/api/clinical-recommendations?code=${encodeURIComponent(code)}`,
        { cache: "no-store" }
    );

    if (!response.ok) {
        throw new Error(`Clinical recommendations request failed: ${response.status}`);
    }

    const payload = await response.json();
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.recommendations)) {
        throw new Error("Invalid clinical recommendations payload");
    }

    return {
        code: normalizeMkbCode(payload.code ?? code),
        recommendations: payload.recommendations,
    };
}

/**
 * Load KR variants for an MKB with sessionStorage cache + in-flight dedupe.
 * Does not cache errors.
 *
 * @param {string} mkbCode
 * @returns {Promise<{
 *   status: "ok",
 *   data: import("./types.ts").ClinicalRecommendationsResponse,
 *   fromCache: boolean
 * } | {
 *   status: "error",
 *   mkbCode: string,
 *   error: Error
 * }>}
 */
export async function fetchClinicalRecommendationsForMkb(mkbCode) {
    const code = normalizeMkbCode(mkbCode);
    if (!code) {
        return {
            status: "error",
            mkbCode: code,
            error: new Error("Empty MKB code"),
        };
    }

    const cached = readKrCache(code);
    if (cached) {
        return { status: "ok", data: cached, fromCache: true };
    }

    try {
        const data = await withKrInFlight(code, () => requestClinicalRecommendations(code));
        writeKrCache(code, data);
        return { status: "ok", data, fromCache: false };
    } catch (error) {
        return {
            status: "error",
            mkbCode: code,
            error: error instanceof Error ? error : new Error(String(error)),
        };
    }
}

/**
 * @param {string[]} mkbCodes
 */
export async function fetchClinicalRecommendationsForMkbs(mkbCodes) {
    const uniqueCodes = Array.from(
        new Set(mkbCodes.map((code) => normalizeMkbCode(code)).filter(Boolean))
    );

    const results = await Promise.all(
        uniqueCodes.map((code) => fetchClinicalRecommendationsForMkb(code))
    );

    return results;
}
