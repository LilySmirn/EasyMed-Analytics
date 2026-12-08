/**
 * Shared query parsing for /api/analytics/chunk (and thin adapters).
 * Kept as .js for node:test without a TS loader.
 */

/**
 * @param {string | null | undefined} raw
 * @returns {string[]}
 */
export function parseCsv(raw) {
    if (!raw) return [];
    return String(raw)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
}

/**
 * @param {URLSearchParams} searchParams
 */
export function analyticsChunkParamsFromSearchParams(searchParams) {
    return {
        groupBy: searchParams.get("groupBy"),
        grain: searchParams.get("grain"),
        metrics: searchParams.get("metrics"),
        priority: searchParams.get("priority"),
        priorityVisits: searchParams.get("priorityVisits"),
        responseKeys: searchParams.get("responseKeys"),
        budgetMs: searchParams.get("budgetMs"),
        maxKrFetches: searchParams.get("maxKrFetches"),
        maxProcessUnits: searchParams.get("maxProcessUnits"),
        branch: searchParams.get("branch"),
        specialty: searchParams.get("specialty"),
        type: searchParams.get("type"),
        doctor: searchParams.get("doctor"),
        doctorId: searchParams.get("doctorId"),
        dateFrom: searchParams.get("dateFrom") ?? searchParams.get("from"),
        dateTo: searchParams.get("dateTo") ?? searchParams.get("to"),
        from: searchParams.get("from"),
        to: searchParams.get("to"),
        nosology: searchParams.get("nosology"),
        mkb: searchParams.get("mkb"),
        mkbCode: searchParams.get("mkbCode"),
        contextDoctorId: searchParams.get("contextDoctorId"),
        contextNosology: searchParams.get("contextNosology"),
        contextSpecialty: searchParams.get("contextSpecialty"),
    };
}
