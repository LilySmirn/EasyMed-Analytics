/**
 * Absolute count of unassigned required clinical-recommendation measures.
 *
 * Отклонение ОУКР = oukr − matchedRequired.
 *
 * Uses already computed OUKR and matched-required counts. Does not derive the
 * value from assignability percent, and does not use total assigned services.
 *
 * Missing either component yields null — absent data is not treated as zero.
 * A fully calculated 0 means every required measure was assigned, or the
 * available KR has no required measures.
 */

export const OUKR_DEVIATION_HINT =
    "Количество обязательных мероприятий клинических рекомендаций, которые не были назначены";

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}

/**
 * @param {number | null | undefined} oukr
 * @param {number | null | undefined} matchedRequired
 * @returns {number | null}
 */
export function computeOukrDeviation(oukr, matchedRequired) {
    if (!isFiniteNumber(oukr) || !isFiniteNumber(matchedRequired)) {
        return null;
    }
    return oukr - matchedRequired;
}

/**
 * Individual deviation for a processed visit×MKB or visit-level unit,
 * including compact aggregate stubs that keep oukr / matchedRequired.
 *
 * @param {unknown} unit
 * @param {string} [metricId]
 * @returns {number | null}
 */
export function computeOukrDeviationIndividual(unit, metricId = "oukrDeviation") {
    if (!unit || typeof unit !== "object") return null;
    const record = /** @type {Record<string, unknown>} */ (unit);

    const metrics = record.metrics;
    if (metrics && typeof metrics === "object" && metricId in metrics) {
        const stored = /** @type {Record<string, unknown>} */ (metrics)[metricId];
        return isFiniteNumber(stored) ? stored : null;
    }

    const hasStoredComponents =
        "oukr" in record ||
        "matchedRequired" in record ||
        (metrics &&
            typeof metrics === "object" &&
            ("oukr" in metrics || "matchedRequired" in metrics));
    if (hasStoredComponents) {
        return computeOukrDeviation(
            readComponent(record, "oukr"),
            readComponent(record, "matchedRequired")
        );
    }

    if (!Array.isArray(record.measures) || record.measures.length === 0) return null;

    let required = 0;
    let matched = 0;
    for (const measure of record.measures) {
        if (!measure || typeof measure !== "object") continue;
        const row = /** @type {{ section?: string, matchedVisitServiceId?: string | null }} */ (
            measure
        );
        if (row.section !== "required-diagnostics") continue;
        required += 1;
        if (row.matchedVisitServiceId) matched += 1;
    }
    return computeOukrDeviation(required, matched);
}

/**
 * @param {Record<string, unknown>} record
 * @param {"oukr" | "matchedRequired"} field
 * @returns {number | null}
 */
function readComponent(record, field) {
    if (isFiniteNumber(record[field])) return /** @type {number} */ (record[field]);
    const metrics = record.metrics;
    if (metrics && typeof metrics === "object") {
        const stored = /** @type {Record<string, unknown>} */ (metrics)[field];
        if (isFiniteNumber(stored)) return stored;
    }
    return null;
}
