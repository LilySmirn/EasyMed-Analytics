import { toDisplaySection } from "../../clinicalRecommendations/classifyMeasure.js";

const MISSING_DATA_LABEL = "—";
const MISSING_DATA_HINT = "Нет данных в текущей выгрузке";

/** Medications UI is a stub until Excel medication matching is connected. */
const HIDDEN_DISPLAY_SECTIONS = new Set(["medications"]);

const SECTION_RANK = {
    "required-diagnostics": 0,
    "indicated-diagnostics": 1,
    treatment: 2,
    medications: 3,
    vaccination: 4,
    other: 5,
    "beyond-kr": 6,
    "factual-unmatched": 7,
};

/**
 * Project domain evaluation result into appointment detail table rows.
 * UI consumes this projection; metrics must not depend on it.
 *
 * One analytical measure may become several display rows when its variants
 * belong to different table sections. Dedup inside a section stays on the
 * analytical key. Price of a factual service is attached to the priority
 * visible section only.
 *
 * Visibility (UI projection only):
 * - required-diagnostics: always keep rows (Да / Нет / прочерк);
 * - medications: stub — omit;
 * - every other section: keep only assigned === true.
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
        const sectionGroups = groupVariantsByDisplaySection(measure);

        for (const [section, variants] of sectionGroups) {
            const lead = variants[0];
            clinicalRows.push({
                id: `kr:${measure.key}:${section}`,
                serviceId: measure.matchedVisitServiceId ?? lead?.measureId ?? measure.key,
                code: lead?.sCode || measure.sCode || "",
                name: lead?.title || measure.title,
                assigned: measure.matchedVisitServiceId ? true : null,
                reasonNotAssigned: MISSING_DATA_LABEL,
                price: measure.price,
                priceAccountedInSection: null,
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

    const pricedVisitServiceIds = new Set(
        (input.measures ?? [])
            .filter((measure) => measure.matchedVisitServiceId && measure.price != null)
            .map((measure) => measure.matchedVisitServiceId)
    );

    /** @type {import("../../clinicalRecommendations/types.ts").AppointmentTableRow[]} */
    const beyondKrRows = [];

    for (const service of input.unmatchedVisitServices ?? []) {
        beyondKrRows.push({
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
            section: "beyond-kr",
            matchedVisitServiceId: service.id,
            variants: [],
            provenance: [],
        });
    }

    const visibleClinical = clinicalRows.filter(isVisibleDisplayRow);
    const rows = [...visibleClinical, ...beyondKrRows];
    assignPricesToVisibleRows(rows);
    rows.sort(compareDisplayRows);

    return {
        rows,
        unresolvedMkb: input.unresolvedMkb ?? [],
        failedMkb: [],
    };
}

/**
 * Fallback table from visit services only (API failure / no KR).
 * Not «Сверх КР» — matching against KR was not possible.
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
        section: "factual-unmatched",
        matchedVisitServiceId: service.id,
        variants: [],
        provenance: [],
    }));
}

/**
 * @param {import("../../clinicalRecommendations/types.ts").AppointmentTableRow} row
 */
function isVisibleDisplayRow(row) {
    if (HIDDEN_DISPLAY_SECTIONS.has(row.section)) return false;
    if (row.section === "required-diagnostics") return true;
    return row.assigned === true;
}

/**
 * Among visible rows that share a factual visit service, show price once
 * on the highest-priority section. Hidden/filtered rows never keep the price.
 *
 * @param {import("../../clinicalRecommendations/types.ts").AppointmentTableRow[]} rows
 */
function assignPricesToVisibleRows(rows) {
    /** @type {Map<string, import("../../clinicalRecommendations/types.ts").AppointmentTableRow[]>} */
    const byVisitService = new Map();

    for (const row of rows) {
        if (!row.matchedVisitServiceId) continue;
        const bucket = byVisitService.get(row.matchedVisitServiceId);
        if (bucket) bucket.push(row);
        else byVisitService.set(row.matchedVisitServiceId, [row]);
    }

    for (const group of byVisitService.values()) {
        const withPrice = group.filter((row) => row.price != null);
        if (withPrice.length === 0) continue;

        withPrice.sort(
            (left, right) =>
                (SECTION_RANK[left.section] ?? 99) - (SECTION_RANK[right.section] ?? 99)
        );
        const owner = withPrice[0];
        for (const row of group) {
            if (row === owner) {
                row.priceAccountedInSection = null;
                continue;
            }
            if (row.price != null) {
                row.price = null;
            }
            row.priceAccountedInSection = owner.section;
        }
    }
}

/**
 * @param {import("./types.ts").ProcessedMeasure} measure
 * @returns {Array<[import("../../clinicalRecommendations/types.ts").ClinicalTableSectionId, import("../../clinicalRecommendations/types.ts").MeasureVariant[]]>}
 */
function groupVariantsByDisplaySection(measure) {
    /** @type {Map<string, import("../../clinicalRecommendations/types.ts").MeasureVariant[]>} */
    const grouped = new Map();
    const variants = measure.variants ?? [];

    if (variants.length === 0) {
        const section = toDisplaySection(measure.sourceCategoryId || measure.categoryId);
        grouped.set(section, []);
    } else {
        for (const variant of variants) {
            const section = toDisplaySection(variant.categoryId);
            const bucket = grouped.get(section);
            if (bucket) bucket.push(variant);
            else grouped.set(section, [variant]);
        }
    }

    return [...grouped.entries()].sort(
        (left, right) =>
            (SECTION_RANK[left[0]] ?? 99) - (SECTION_RANK[right[0]] ?? 99)
    );
}

/**
 * @param {import("../../clinicalRecommendations/types.ts").AppointmentTableRow} left
 * @param {import("../../clinicalRecommendations/types.ts").AppointmentTableRow} right
 */
function compareDisplayRows(left, right) {
    const sectionDiff =
        (SECTION_RANK[left.section] ?? 99) - (SECTION_RANK[right.section] ?? 99);
    if (sectionDiff !== 0) return sectionDiff;
    const titleDiff = left.name.localeCompare(right.name, "ru");
    if (titleDiff !== 0) return titleDiff;
    return left.id.localeCompare(right.id, "ru");
}
