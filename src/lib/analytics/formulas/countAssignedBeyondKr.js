/**
 * Count registered assignments that were not matched to any measure of the
 * selected clinical recommendation(s).
 *
 * Rules:
 * - one unmatched visit-service line = one assignment beyond KR;
 * - qty is not a multiplier;
 * - repeated records of the same service are counted separately;
 * - zero-price services are counted;
 * - technical lines with serviceID = 0 and qty = 0 are excluded;
 * - matching against every KR measure category is used, not only required diagnostics;
 * - the metric is defined only when KR matching is complete (status === "ok").
 */

import { countRegisteredAssignments } from "./countRegisteredAssignments.js";

/**
 * A visit-service line is unmatched for one diagnosis when it is present in that
 * diagnosis unmatched list / compact unmatched ids.
 *
 * @param {{
 *   unmatchedVisitServices?: Array<{ id?: string }>,
 *   unmatchedVisitServiceIds?: string[],
 * }} diagnosis
 * @param {string} serviceId
 * @returns {boolean}
 */
function isUnmatchedInDiagnosis(diagnosis, serviceId) {
    if (Array.isArray(diagnosis?.unmatchedVisitServiceIds)) {
        return diagnosis.unmatchedVisitServiceIds.includes(serviceId);
    }
    if (Array.isArray(diagnosis?.unmatchedVisitServices)) {
        return diagnosis.unmatchedVisitServices.some((item) => item?.id === serviceId);
    }
    return true;
}

/**
 * Visit-level unmatched assignments: a line is beyond KR only when it was not
 * matched to any selected KR of the visit.
 *
 * Uses already computed visit×MKB matching results. Does not rematch and does
 * not depend on collapsed measure rows, which keep only one matchedVisitServiceId.
 *
 * @template {{ id?: string }} T
 * @param {T[] | null | undefined} visitServices
 * @param {Array<{
 *   status?: string,
 *   unmatchedVisitServices?: Array<{ id?: string }>,
 *   unmatchedVisitServiceIds?: string[],
 * }> | null | undefined} diagnoses
 * @returns {T[]}
 */
export function unmatchedAssignmentsAcrossSelectedKr(visitServices, diagnoses) {
    const services = Array.isArray(visitServices) ? visitServices : [];
    const ready = (diagnoses ?? []).filter((diagnosis) => diagnosis?.status === "ok");
    if (ready.length === 0) return services.slice();

    return services.filter((service) =>
        ready.every((diagnosis) => isUnmatchedInDiagnosis(diagnosis, service?.id))
    );
}

export const ASSIGNED_BEYOND_KR_HINT =
    "Количество зарегистрированных назначений, не сопоставленных с мероприятиями выбранных клинических рекомендаций. Отсутствие сопоставления может быть связано с особенностями кодирования услуг в исходной выгрузке и не является само по себе доказательством клинически необоснованного назначения.";

/**
 * Reliable individual values exist only after complete KR matching.
 *
 * @param {unknown} status
 * @returns {boolean}
 */
export function isAssignedBeyondKrReadyStatus(status) {
    return status === "ok";
}

/**
 * Full processed units keep measures / diagnoses after matching.
 * Compact aggregate stubs strip those lists and must not be counted as zero.
 *
 * @param {Record<string, unknown>} unit
 * @returns {boolean}
 */
function hasFullMatchingView(unit) {
    if (Array.isArray(unit.measures) && unit.measures.length > 0) return true;
    if (Array.isArray(unit.diagnoses) && unit.diagnoses.length > 0) return true;
    return false;
}

/**
 * Individual «Назначено сверх КР» for a visit×MKB or visit-level unit.
 *
 * @param {unknown} unit
 * @param {string} [metricId]
 * @returns {number | null}
 */
export function computeAssignedBeyondKr(unit, metricId = "assignedBeyondKr") {
    if (!unit || typeof unit !== "object") return null;
    const record = /** @type {Record<string, unknown>} */ (unit);

    if (!isAssignedBeyondKrReadyStatus(record.status)) {
        return null;
    }

    const unmatched = record.unmatchedVisitServices;
    if (Array.isArray(unmatched) && unmatched.length > 0) {
        return countRegisteredAssignments(unmatched);
    }

    const metrics = record.metrics;
    if (metrics && typeof metrics === "object" && metricId in metrics) {
        const stored = /** @type {Record<string, unknown>} */ (metrics)[metricId];
        return stored != null && Number.isFinite(stored) ? /** @type {number} */ (stored) : null;
    }

    if (Array.isArray(unmatched) && hasFullMatchingView(record)) {
        return countRegisteredAssignments(unmatched);
    }

    return null;
}
