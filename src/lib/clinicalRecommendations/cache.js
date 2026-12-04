import { normalizeMkbCode } from "./normalizeText.js";

export const KR_CACHE_VERSION = "v2";
export const KR_CACHE_PREFIX = `easymed-analytics:kr:${KR_CACHE_VERSION}:`;

/** @type {Map<string, Promise<import("./types.ts").ClinicalRecommendationsResponse>>} */
const inFlightRequests = new Map();

/**
 * @param {string} mkbCode
 */
export function buildKrCacheKey(mkbCode) {
    return `${KR_CACHE_PREFIX}${normalizeMkbCode(mkbCode)}`;
}

/**
 * @returns {Storage | null}
 */
function getSessionStorage() {
    try {
        if (typeof window === "undefined" || !window.sessionStorage) {
            return null;
        }
        return window.sessionStorage;
    } catch {
        return null;
    }
}

/**
 * @param {unknown} value
 * @returns {value is import("./types.ts").ClinicalRecommendationsResponse}
 */
export function isValidCachedPayload(value) {
    if (!value || typeof value !== "object") return false;
    const payload = /** @type {Record<string, unknown>} */ (value);
    if (typeof payload.code !== "string" || !payload.code.trim()) return false;
    if (!Array.isArray(payload.recommendations)) return false;
    return true;
}

/**
 * @param {string} mkbCode
 * @returns {import("./types.ts").ClinicalRecommendationsResponse | null}
 */
export function readKrCache(mkbCode) {
    const storage = getSessionStorage();
    if (!storage) return null;

    const key = buildKrCacheKey(mkbCode);

    try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!isValidCachedPayload(parsed)) {
            storage.removeItem(key);
            return null;
        }
        if (normalizeMkbCode(parsed.code) !== normalizeMkbCode(mkbCode)) {
            storage.removeItem(key);
            return null;
        }
        return parsed;
    } catch {
        try {
            storage.removeItem(key);
        } catch {
            // ignore cleanup failures
        }
        return null;
    }
}

/**
 * @param {string} mkbCode
 * @param {import("./types.ts").ClinicalRecommendationsResponse} payload
 * @returns {boolean}
 */
export function writeKrCache(mkbCode, payload) {
    const storage = getSessionStorage();
    if (!storage) return false;
    if (!isValidCachedPayload(payload)) return false;

    const key = buildKrCacheKey(mkbCode);

    try {
        storage.setItem(key, JSON.stringify(payload));
        return true;
    } catch {
        // Quota exceeded or storage blocked — ignore; in-memory/in-flight still work.
        return false;
    }
}

/**
 * Deduplicate parallel fetches for the same MKB.
 * @template T
 * @param {string} mkbCode
 * @param {() => Promise<T>} factory
 * @returns {Promise<T>}
 */
export async function withKrInFlight(mkbCode, factory) {
    const key = buildKrCacheKey(mkbCode);
    const existing = inFlightRequests.get(key);
    if (existing) {
        return /** @type {Promise<T>} */ (existing);
    }

    const promise = Promise.resolve()
        .then(factory)
        .finally(() => {
            inFlightRequests.delete(key);
        });

    inFlightRequests.set(key, /** @type {Promise<any>} */ (promise));
    return promise;
}

/**
 * Test helper — clears in-flight map.
 */
export function clearKrInFlightForTests() {
    inFlightRequests.clear();
}
