import { toTableSection } from "../../clinicalRecommendations/classifyMeasure.js";

const MISSING_DATA_LABEL = "—";
const MISSING_DATA_HINT = "Нет данных в текущей выгрузке";

const SECTION_RANK = {
    "required-diagnostics": 0,
    "indicated-diagnostics": 1,
    other: 2,
};

/**
 * Project domain evaluation result into appointment detail table rows.
 * UI consumes this projection; metrics must not depend on it.
 *
 * One analytical measure may become several display rows when its variants
 * belong to different table sections. Dedup inside a section stays on the
 * analytical key. Price of a factual service is attached to the priority
 * section only.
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
    const clinicalRows = [];

    for (const measure of input.measures ?? []) {
        const sectionGroups = groupVariantsBySection(measure);
        const prioritySection = sectionGroups[0]?.[0] ?? measure.section ?? "other";
        const priceOwnedByPriority = measure.price != null;

        for (const [section, variants] of sectionGroups) {
            const lead = variants[0];
            const isPriority = section === prioritySection;
            clinicalRows.push({
                id: `kr:${measure.key}:${section}`,
                serviceId: measure.matchedVisitServiceId ?? lead?.measureId ?? measure.key,
                code: lead?.sCode || measure.sCode || "",
                name: lead?.title || measure.title,
                assigned: measure.matchedVisitServiceId ? true : null,
                reasonNotAssigned: MISSING_DATA_LABEL,
                price: isPriority ? measure.price : null,
                priceAccountedInSection:
                    !isPriority && priceOwnedByPriority ? prioritySection : null,
                completed: null,
                isClinicalRecommendation: true,
                isRequiredByClinicalRecommendation: section === "required-diagnostics",
                missingMetricsHint: MISSING_DATA_HINT,
                section,
                matchedVisitServiceId: measure.matchedVisitServiceId,
                variants,
                provenance: variants,
            });
        }
    }

    clinicalRows.sort(compareDisplayRows);

    const pricedVisitServiceIds = new Set(
        (input.measures ?? [])
            .filter((measure) => measure.matchedVisitServiceId && measure.price != null)
            .map((measure) => measure.matchedVisitServiceId)
    );

    /** @type {import("../../clinicalRecommendations/types.ts").AppointmentTableRow[]} */
    const rows = clinicalRows.slice();

    for (const service of input.unmatchedVisitServices ?? []) {
        rows.push({
            id: `visit:${service.id}`,
            serviceId: service.serviceId,
            code: service.code,
            name: service.newName || service.normalizedName || service.name || service.originalName,
            assigned: true,
            reasonNotAssigned: MISSING_DATA_LABEL,
            price: pricedVisitServiceIds.has(service.id) ? null : service.price,
            priceAccountedInSection: null,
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
        priceAccountedInSection: null,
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

/**
 * @param {import("./types.ts").ProcessedMeasure} measure
 * @returns {Array<[import("../../clinicalRecommendations/types.ts").ClinicalTableSectionId, import("../../clinicalRecommendations/types.ts").MeasureVariant[]]>}
 */
function groupVariantsBySection(measure) {
    /** @type {Map<string, import("../../clinicalRecommendations/types.ts").MeasureVariant[]>} */
    const grouped = new Map();
    const variants = measure.variants ?? [];

    if (variants.length === 0) {
        grouped.set(measure.section || "other", []);
    } else {
        for (const variant of variants) {
            const section = toTableSection(variant.categoryId);
            const bucket = grouped.get(section);
            if (bucket) bucket.push(variant);
            else grouped.set(section, [variant]);
        }
    }

    return [...grouped.entries()].sort(
        (left, right) => SECTION_RANK[left[0]] - SECTION_RANK[right[0]]
    );
}

/**
 * @param {import("../../clinicalRecommendations/types.ts").AppointmentTableRow} left
 * @param {import("../../clinicalRecommendations/types.ts").AppointmentTableRow} right
 */
function compareDisplayRows(left, right) {
    const sectionDiff = SECTION_RANK[left.section] - SECTION_RANK[right.section];
    if (sectionDiff !== 0) return sectionDiff;
    const titleDiff = left.name.localeCompare(right.name, "ru");
    if (titleDiff !== 0) return titleDiff;
    return left.id.localeCompare(right.id, "ru");
}
