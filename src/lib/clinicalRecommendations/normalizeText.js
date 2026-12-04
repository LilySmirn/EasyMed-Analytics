/**
 * Shared text/code normalization for KR ↔ Excel matching.
 */

const CYRILLIC_TO_LATIN_CODE_CHARS = {
    А: "A",
    В: "B",
    Е: "E",
    К: "K",
    М: "M",
    Н: "H",
    О: "O",
    Р: "P",
    С: "C",
    Т: "T",
    Х: "X",
    а: "A",
    в: "B",
    е: "E",
    к: "K",
    м: "M",
    н: "H",
    о: "O",
    р: "P",
    с: "C",
    т: "T",
    х: "X",
};

/**
 * @param {unknown} value
 * @returns {string}
 */
export function asTrimmedString(value) {
    if (typeof value !== "string") {
        if (value == null) return "";
        return String(value).trim();
    }
    return value.trim();
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeMkbCode(value) {
    return asTrimmedString(value).toUpperCase();
}

/**
 * Normalize a medical service code for exact comparison.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeServiceCode(value) {
    const raw = asTrimmedString(value);
    if (!raw) return "";

    let result = "";
    for (const char of raw) {
        if (/\s/.test(char)) continue;
        result += CYRILLIC_TO_LATIN_CODE_CHARS[char] ?? char;
    }

    return result.toUpperCase().replace(/Ё/g, "Е");
}

/**
 * Normalize a service/measure title for exact comparison.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeServiceName(value) {
    return asTrimmedString(value)
        .toLocaleLowerCase("ru")
        .replace(/ё/g, "е")
        .replace(/\s+/g, " ");
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
export function nullableNormalizedCode(value) {
    const normalized = normalizeServiceCode(value);
    return normalized || null;
}

/**
 * Normalize upstream SMNN_CODE (string | string[] | null | empty) into unique codes.
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizeSmnnCodes(value) {
    /** @type {string[]} */
    const rawItems = [];

    if (Array.isArray(value)) {
        for (const item of value) {
            if (typeof item === "string" && item.trim()) {
                rawItems.push(item.trim());
            } else if (item != null && typeof item !== "object") {
                const asString = String(item).trim();
                if (asString) rawItems.push(asString);
            }
        }
    } else if (typeof value === "string" && value.trim()) {
        rawItems.push(value.trim());
    }

    const unique = new Set();
    for (const item of rawItems) {
        unique.add(item);
    }
    return Array.from(unique);
}

/**
 * Stable fingerprint for a set of SMNN codes (order-independent).
 * @param {string[] | null | undefined} codes
 * @returns {string}
 */
export function smnnCodesFingerprint(codes) {
    if (!Array.isArray(codes) || codes.length === 0) return "";
    return [...normalizeSmnnCodes(codes)].sort((a, b) => a.localeCompare(b)).join("|");
}
