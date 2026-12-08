import {
    parseListParam,
    resolveOrganizationKeysFromBranch,
} from "./primitives.js";

/**
 * @returns {import("./types.ts").NormalizedAnalyticalFilter}
 */
export function createEmptyNormalizedFilter() {
    return {
        organizationKeys: null,
        doctorIds: [],
        specialties: [],
        visitTypes: [],
        dateFrom: null,
        dateTo: null,
        mkbCodes: [],
        emptySelection: false,
    };
}

/**
 * Normalize raw API / TopFilters input into a canonical filter.
 * Does not load data and does not depend on KR / metrics.
 *
 * @param {import("./types.ts").AnalyticalFilterInput | null | undefined} input
 * @returns {import("./types.ts").NormalizedAnalyticalFilter}
 */
export function normalizeAnalyticalFilter(input = {}) {
    const raw = input ?? {};
    const dateFrom = pickFirstNonEmpty(raw.dateFrom, raw.from);
    const dateTo = pickFirstNonEmpty(raw.dateTo, raw.to);

    const doctorIds = Array.from(
        new Set([...parseListParam(raw.doctorId), ...parseListParam(raw.doctor)])
    );

    const mkbCodes = Array.from(
        new Set([
            ...parseListParam(raw.nosology),
            ...parseListParam(raw.mkb),
            ...parseListParam(raw.mkbCode),
        ])
    );

    return {
        organizationKeys: resolveOrganizationKeysFromBranch(raw.branch),
        doctorIds,
        specialties: parseListParam(raw.specialty),
        visitTypes: parseListParam(raw.type),
        dateFrom,
        dateTo,
        mkbCodes,
        emptySelection: false,
    };
}

/**
 * Combine global TopFilters with page drill-down context.
 *
 * Rules (existing product behavior):
 * - context.doctorId intersects global doctor allowlist when global doctors are set;
 *   empty intersection → emptySelection;
 * - context.specialty overrides global specialty when present;
 * - context.nosologyCode adds / replaces MKB restriction.
 *
 * @param {import("./types.ts").AnalyticalFilterInput | import("./types.ts").NormalizedAnalyticalFilter} globalFilter
 * @param {import("./types.ts").AnalyticalPageContext | null | undefined} context
 * @returns {import("./types.ts").NormalizedAnalyticalFilter}
 */
export function combineAnalyticalFilter(globalFilter, context = null) {
    const base = isNormalized(globalFilter)
        ? { ...globalFilter, doctorIds: [...globalFilter.doctorIds], specialties: [...globalFilter.specialties], visitTypes: [...globalFilter.visitTypes], mkbCodes: [...globalFilter.mkbCodes] }
        : normalizeAnalyticalFilter(globalFilter);

    if (!context) {
        return base;
    }

    if (context.specialty != null && String(context.specialty).trim()) {
        base.specialties = parseListParam(context.specialty);
    }

    if (context.nosologyCode != null && String(context.nosologyCode).trim()) {
        base.mkbCodes = parseListParam(context.nosologyCode);
    }

    if (context.doctorId != null && String(context.doctorId).trim()) {
        const pageDoctorId = String(context.doctorId).trim();
        if (base.doctorIds.length > 0) {
            if (base.doctorIds.includes(pageDoctorId)) {
                base.doctorIds = [pageDoctorId];
            } else {
                base.doctorIds = [];
                base.emptySelection = true;
            }
        } else {
            base.doctorIds = [pageDoctorId];
        }
    }

    return base;
}

/**
 * @param {unknown} value
 * @returns {value is import("./types.ts").NormalizedAnalyticalFilter}
 */
function isNormalized(value) {
    return (
        Boolean(value) &&
        typeof value === "object" &&
        Array.isArray(/** @type {any} */ (value).doctorIds) &&
        Object.prototype.hasOwnProperty.call(value, "emptySelection")
    );
}

/**
 * @param {...(string | null | undefined)} values
 * @returns {string | null}
 */
function pickFirstNonEmpty(...values) {
    for (const value of values) {
        if (value == null) continue;
        const trimmed = String(value).trim();
        if (trimmed) return trimmed;
    }
    return null;
}
