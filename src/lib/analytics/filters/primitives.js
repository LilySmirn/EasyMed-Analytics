/**
 * Shared filter primitives for analytical selection.
 * Source-agnostic; organization aliases mirror the app's clinic catalog labels.
 */

/**
 * @param {string | null | undefined} value
 * @returns {string[]}
 */
export function parseListParam(value) {
    if (!value) return [];
    return String(value)
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item && item !== "all");
}

/**
 * Resolve TopFilters branch / organization labels to organization keys.
 * Unknown non-empty values → null (no organization restriction), preserving existing behavior.
 *
 * @param {string | null | undefined} branch
 * @returns {string[] | null}
 */
export function resolveOrganizationKeysFromBranch(branch) {
    const values = parseListParam(branch);
    if (values.length === 0) return null;

    /** @type {string[]} */
    const keys = [];

    for (const value of values) {
        const normalized = value.toLowerCase();
        if (
            value === "Филиал 1" ||
            value === "Организация 1" ||
            normalized === "organization1" ||
            normalized === "org1" ||
            normalized === "филиал 1" ||
            normalized === "организация 1"
        ) {
            keys.push("organization1");
            continue;
        }

        if (
            value === "Филиал 2" ||
            value === "Организация 2" ||
            normalized === "organization2" ||
            normalized === "org2" ||
            normalized === "филиал 2" ||
            normalized === "организация 2"
        ) {
            keys.push("organization2");
        }
    }

    return keys.length > 0 ? Array.from(new Set(keys)) : null;
}

/**
 * @param {string | null | undefined} visitType
 * @param {string | string[] | null | undefined} filterType
 * @returns {boolean}
 */
export function matchesVisitType(visitType, filterType) {
    const values = Array.isArray(filterType)
        ? filterType.map((item) => String(item).trim()).filter(Boolean)
        : parseListParam(filterType);
    if (values.length === 0) return true;

    const type = visitType ?? "";
    return values.some((value) => {
        if (value === "first" || value === "primary") {
            return type === "primary";
        }
        if (value === "second" || value === "repeated" || value === "repeat") {
            return type === "repeated" || type === "repeat";
        }
        return type === value;
    });
}

/**
 * Exact or substring specialty match (case-insensitive). Multiple values are OR-ed.
 *
 * @param {string | null | undefined} position
 * @param {string | string[] | null | undefined} specialty
 * @returns {boolean}
 */
export function matchesSpecialty(position, specialty) {
    const values = Array.isArray(specialty)
        ? specialty.map((item) => String(item).trim()).filter(Boolean)
        : parseListParam(specialty);
    if (values.length === 0) return true;

    const normalizedPosition = (position ?? "").trim().toLowerCase();
    return values.some((value) => {
        const normalizedValue = value.trim().toLowerCase();
        return (
            normalizedPosition === normalizedValue ||
            normalizedPosition.includes(normalizedValue)
        );
    });
}

/**
 * Exact ICD membership using canonical uppercase MKB identity.
 * Display casing on visit.mkbCodes is preserved; comparison is normalized.
 *
 * @param {string[] | null | undefined} visitMkbCodes
 * @param {string[]} filterMkbCodes
 * @returns {boolean}
 */
export function matchesMkbCodes(visitMkbCodes, filterMkbCodes) {
    if (!filterMkbCodes || filterMkbCodes.length === 0) return true;
    if (!visitMkbCodes || visitMkbCodes.length === 0) return false;

    const visitSet = new Set(
        visitMkbCodes
            .map((code) => String(code ?? "").trim().toUpperCase())
            .filter(Boolean)
    );
    return filterMkbCodes.some((code) => {
        const normalized = String(code ?? "").trim().toUpperCase();
        return normalized && visitSet.has(normalized);
    });
}
