import { matchesInclusiveDateRange } from "./dates.js";
import {
    matchesMkbCodes,
    matchesSpecialty,
    matchesVisitType,
} from "./primitives.js";
import { normalizeAnalyticalFilter } from "./normalize.js";

/**
 * Select visits for analytics using a normalized (or raw) filter.
 *
 * - Independent of KR / matching readiness.
 * - Does not mutate visit models (full mkbCodes preserved).
 * - Does not sort or paginate — callers do that after aggregation.
 *
 * @template {import("./types.ts").FilterableVisit} T
 * @param {T[]} visits
 * @param {import("./types.ts").NormalizedAnalyticalFilter | import("./types.ts").AnalyticalFilterInput | null | undefined} filter
 * @param {{ analysisLevel?: import("./types.ts").AnalyticalLevel }} [options]
 * @returns {import("./types.ts").AnalyticalSelectionResult<T>}
 */
export function selectAnalyticalVisits(visits, filter = {}, options = {}) {
    const normalized = isNormalized(filter)
        ? filter
        : normalizeAnalyticalFilter(filter ?? {});

    const analysisLevel = options.analysisLevel ?? "visit";

    if (normalized.emptySelection) {
        return {
            visits: [],
            visitIds: [],
            filter: normalized,
            analysisLevel,
        };
    }

    const organizationAllow =
        normalized.organizationKeys && normalized.organizationKeys.length > 0
            ? new Set(normalized.organizationKeys)
            : null;
    const doctorAllow =
        normalized.doctorIds.length > 0 ? new Set(normalized.doctorIds) : null;

    /** @type {T[]} */
    const selected = [];

    for (const visit of visits ?? []) {
        if (organizationAllow) {
            if (!visit.organizationKey || !organizationAllow.has(visit.organizationKey)) {
                continue;
            }
        }

        if (doctorAllow) {
            if (!visit.employeeId || !doctorAllow.has(visit.employeeId)) {
                continue;
            }
        }

        const visitType = visit.visitType ?? visit.type ?? "";
        if (!matchesVisitType(visitType, normalized.visitTypes)) {
            continue;
        }

        if (!matchesInclusiveDateRange(visit.dateIso, normalized.dateFrom, normalized.dateTo)) {
            continue;
        }

        if (!matchesSpecialty(visit.specialty, normalized.specialties)) {
            continue;
        }

        if (!matchesMkbCodes(visit.mkbCodes, normalized.mkbCodes)) {
            continue;
        }

        selected.push(visit);
    }

    return {
        visits: selected,
        visitIds: selected.map((visit) => visit.id),
        filter: normalized,
        analysisLevel,
    };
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
