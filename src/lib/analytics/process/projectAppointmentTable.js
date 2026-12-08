const MISSING_DATA_LABEL = "—";
const MISSING_DATA_HINT = "Нет данных в текущей выгрузке";

/**
 * Project domain evaluation result into appointment detail table rows.
 * UI consumes this projection; metrics must not depend on it.
 *
 * @param {{
 *   measures: import("./types.ts").ProcessedMeasure[],
 *   unmatchedVisitServices: import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[],
 *   unresolvedMkb?: import("./types.ts").EvaluateMeasuresResult["unresolvedMkb"],
 * }} input
 * @returns {{
 *   rows: import("../../clinicalRecommendations/types.ts").AppointmentTableRow[],
 *   unresolvedMkb: import("./types.ts").EvaluateMeasuresResult["unresolvedMkb"],
 *   failedMkb: string[],
 * }}
 */
export function projectAppointmentTable(input) {
    /** @type {import("../../clinicalRecommendations/types.ts").AppointmentTableRow[]} */
    const rows = [];

    for (const measure of input.measures ?? []) {
        const variants = measure.variants ?? [];
        rows.push({
            id: `kr:${measure.key}`,
            serviceId: measure.matchedVisitServiceId ?? variants[0]?.measureId ?? measure.key,
            code: measure.sCode || "",
            name: measure.title,
            assigned: measure.matchedVisitServiceId ? true : null,
            reasonNotAssigned: MISSING_DATA_LABEL,
            price: measure.price,
            completed: null,
            isClinicalRecommendation: true,
            isRequiredByClinicalRecommendation: measure.isRequired,
            missingMetricsHint: MISSING_DATA_HINT,
            section: measure.section,
            matchedVisitServiceId: measure.matchedVisitServiceId,
            variants,
            provenance: variants,
        });
    }

    const pricedVisitServiceIds = new Set(
        (input.measures ?? [])
            .filter((measure) => measure.matchedVisitServiceId && measure.price != null)
            .map((measure) => measure.matchedVisitServiceId)
    );

    for (const service of input.unmatchedVisitServices ?? []) {
        rows.push({
            id: `visit:${service.id}`,
            serviceId: service.serviceId,
            code: service.code,
            name: service.newName || service.normalizedName || service.name || service.originalName,
            assigned: true,
            reasonNotAssigned: MISSING_DATA_LABEL,
            price: pricedVisitServiceIds.has(service.id) ? null : service.price,
            completed: null,
            isClinicalRecommendation: false,
            isRequiredByClinicalRecommendation: false,
            missingMetricsHint: MISSING_DATA_HINT,
            section: "other",
            matchedVisitServiceId: service.id,
            variants: [],
            provenance: [],
        });
    }

    return {
        rows,
        unresolvedMkb: input.unresolvedMkb ?? [],
        failedMkb: [],
    };
}

/**
 * Fallback table from visit services only (API failure / no KR).
 * @param {import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[]} visitServices
 * @returns {import("../../clinicalRecommendations/types.ts").AppointmentTableRow[]}
 */
export function projectServicesOnlyTable(visitServices) {
    return (visitServices ?? []).map((service) => ({
        id: `visit:${service.id}`,
        serviceId: service.serviceId,
        code: service.code,
        name: service.newName || service.normalizedName || service.name || service.originalName,
        assigned: true,
        reasonNotAssigned: MISSING_DATA_LABEL,
        price: service.price,
        completed: null,
        isClinicalRecommendation: false,
        isRequiredByClinicalRecommendation: false,
        missingMetricsHint: MISSING_DATA_HINT,
        section: "other",
        matchedVisitServiceId: service.id,
        variants: [],
        provenance: [],
    }));
}
