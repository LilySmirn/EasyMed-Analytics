/**
 * Count registered visit-service assignments for one analytical visit.
 *
 * Rules:
 * - one visit-service line = one registered assignment;
 * - qty is not a multiplier;
 * - repeated assignments of the same service are counted;
 * - zero-price and catalog-missing services are counted when a line exists;
 * - technical lines with serviceID = 0 and qty = 0 are excluded;
 * - clinical recommendation matching does not affect the count.
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
function asTrimmedString(value) {
    if (value == null) return "";
    return String(value).trim();
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function asFiniteNumber(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }
    const parsed = Number(String(value).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Resolve clinic source service id from analytical / Excel line fields.
 *
 * @param {{
 *   serviceSourceId?: unknown,
 *   serviceID?: unknown,
 *   serviceId?: unknown,
 * }} service
 * @returns {string}
 */
export function resolveAssignmentServiceSourceId(service) {
    const direct = asTrimmedString(service?.serviceSourceId ?? service?.serviceID);
    if (direct) return direct;

    const scoped = asTrimmedString(service?.serviceId);
    if (!scoped) return "";
    const separator = scoped.lastIndexOf(":");
    return separator >= 0 ? scoped.slice(separator + 1) : scoped;
}

/**
 * Technical placeholder rows are not registered assignments.
 *
 * @param {{
 *   serviceSourceId?: unknown,
 *   serviceID?: unknown,
 *   serviceId?: unknown,
 *   qty?: unknown,
 * } | null | undefined} service
 * @returns {boolean}
 */
export function isTechnicalAssignmentLine(service) {
    if (!service) return false;
    const sourceId = resolveAssignmentServiceSourceId(service);
    const qty = asFiniteNumber(service.qty);
    return sourceId === "0" && qty === 0;
}

/**
 * @param {unknown} unit
 * @returns {unknown[] | null} null when assignment source data is absent
 */
export function resolveUnitAssignmentLines(unit) {
    if (!unit || typeof unit !== "object") return null;
    const record = /** @type {Record<string, unknown>} */ (unit);

    if (Array.isArray(record.services)) {
        return record.services;
    }

    const source = record.source;
    if (source && typeof source === "object" && Array.isArray(/** @type {{ services?: unknown }} */ (source).services)) {
        return /** @type {{ services: unknown[] }} */ (source).services;
    }

    const visit = record.visit;
    if (visit && typeof visit === "object" && Array.isArray(/** @type {{ services?: unknown }} */ (visit).services)) {
        return /** @type {{ services: unknown[] }} */ (visit).services;
    }

    return null;
}

/**
 * @param {unknown[] | null | undefined} services
 * @returns {number | null}
 */
export function countRegisteredAssignments(services) {
    if (!Array.isArray(services)) return null;

    let total = 0;
    for (const service of services) {
        if (isTechnicalAssignmentLine(service)) continue;
        total += 1;
    }
    return total;
}

/**
 * Individual assignment count for a visit / visit×MKB unit.
 *
 * @param {unknown} unit
 * @returns {number | null}
 */
export function computeVisitAssignedTotal(unit) {
    return countRegisteredAssignments(resolveUnitAssignmentLines(unit));
}

/**
 * 1 when the visit has no registered assignments after technical-line exclusion.
 *
 * @param {unknown} unit
 * @returns {number | null}
 */
export function computeVisitWithoutAssignments(unit) {
    const total = computeVisitAssignedTotal(unit);
    if (total == null) return null;
    return total === 0 ? 1 : 0;
}

export const VISITS_WITHOUT_ASSIGNMENTS_HINT =
    "В текущей демонстрационной выгрузке показатель отражает отсутствие записей о назначениях.";
