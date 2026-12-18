/**
 * Category classification aligned with klinrec normalizePrescriptionSections.
 */

/** @typedef {"examination" | "treatment"} MeasureSource */

const prescriptionCategories = {
    requiredDiagnostics: {
        categoryId: "required-diagnostics",
        categoryTitle: "Диагностика обязательная",
    },
    indicatedDiagnostics: {
        categoryId: "indicated-diagnostics",
        categoryTitle: "Диагностика по показаниям",
    },
    treatment: { categoryId: "treatment", categoryTitle: "Лечение" },
    medications: { categoryId: "medications", categoryTitle: "Препараты" },
    scales: { categoryId: "scales", categoryTitle: "Шкалы и опросники" },
    lifestyle: { categoryId: "lifestyle", categoryTitle: "Образ жизни" },
    vaccination: { categoryId: "vaccination", categoryTitle: "Вакцинация" },
};

const examinationCategoryByTitle = new Map([
    ["шкалы и опросники", prescriptionCategories.scales],
    ["образ жизни", prescriptionCategories.lifestyle],
    ["физическая активность", prescriptionCategories.lifestyle],
    ["диета", prescriptionCategories.lifestyle],
    ["вакцинация", prescriptionCategories.vaccination],
]);

/**
 * @param {unknown} value
 * @returns {number}
 */
function toNumber(value) {
    return Number(value ?? 0);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function getStringOrEmpty(value) {
    return typeof value === "string" && value.trim() ? value.trim() : "";
}

/**
 * @param {string} value
 * @returns {string}
 */
function normalizeCategoryTitle(value) {
    return value
        .trim()
        .toLocaleLowerCase("ru")
        .replace(/ё/g, "е")
        .replace(/\s+/g, " ");
}

/**
 * @param {{ category_name?: unknown, is_required?: unknown }} appointment
 */
function getExaminationCategoryMeta(appointment) {
    const categoryName = getStringOrEmpty(appointment.category_name);
    const knownCategory = categoryName
        ? examinationCategoryByTitle.get(normalizeCategoryTitle(categoryName))
        : undefined;

    if (knownCategory) return knownCategory;

    return toNumber(appointment.is_required) === 1
        ? prescriptionCategories.requiredDiagnostics
        : prescriptionCategories.indicatedDiagnostics;
}

/**
 * @param {Record<string, unknown>} appointment
 * @param {MeasureSource} source
 * @returns {{ categoryId: string, categoryTitle: string, isRequired: boolean }}
 */
export function classifyUpstreamAppointment(appointment, source) {
    if (source === "examination") {
        const meta = getExaminationCategoryMeta(appointment);
        return {
            categoryId: meta.categoryId,
            categoryTitle: meta.categoryTitle,
            isRequired: meta.categoryId === "required-diagnostics",
        };
    }

    const isDrug = getStringOrEmpty(appointment.type) === "drug";
    if (isDrug) {
        return {
            categoryId: prescriptionCategories.medications.categoryId,
            categoryTitle: prescriptionCategories.medications.categoryTitle,
            isRequired: false,
        };
    }

    return {
        categoryId: prescriptionCategories.treatment.categoryId,
        categoryTitle: prescriptionCategories.treatment.categoryTitle,
        isRequired: false,
    };
}

/**
 * Coarse analytical section for OUKR / measure stats (unchanged contract).
 * @param {string} categoryId
 * @returns {"required-diagnostics" | "indicated-diagnostics" | "other"}
 */
export function toTableSection(categoryId) {
    if (categoryId === "required-diagnostics") return "required-diagnostics";
    if (categoryId === "indicated-diagnostics") return "indicated-diagnostics";
    return "other";
}

/**
 * UI display section from analytical categoryId.
 * Does not change categoryId or analytical toTableSection mapping.
 *
 * @param {string | null | undefined} categoryId
 * @returns {import("./types.ts").ClinicalTableSectionId}
 */
export function toDisplaySection(categoryId) {
    switch (categoryId) {
        case "required-diagnostics":
            return "required-diagnostics";
        case "indicated-diagnostics":
            return "indicated-diagnostics";
        case "treatment":
            return "treatment";
        case "medications":
            return "medications";
        case "vaccination":
            return "vaccination";
        case "scales":
        case "lifestyle":
        case "other":
            return "other";
        default:
            return "other";
    }
}

/**
 * Visit-stage filter aligned with klinrec appointmentMatchesVisit.
 * @param {Record<string, unknown>} appointment
 * @param {"primary" | "repeat" | "inpatient"} visit
 * @param {MeasureSource} source
 */
export function appointmentMatchesVisit(appointment, visit, source = "examination") {
    const isStationary = toNumber(appointment.is_stationary) === 1;

    if (visit === "inpatient") return isStationary;
    if (isStationary) return false;

    const stage = toNumber(appointment.stage);

    if (stage === 1 || stage === 2) {
        return stage === (visit === "primary" ? 1 : 2);
    }

    return source === "treatment";
}

/**
 * Map Analytics visit type to KR visit type.
 * @param {string | null | undefined} visitType
 * @returns {"primary" | "repeat" | null}
 */
export function mapAppointmentVisitType(visitType) {
    const value = typeof visitType === "string" ? visitType.trim().toLowerCase() : "";
    if (value === "primary") return "primary";
    if (value === "repeated" || value === "repeat") return "repeat";
    return null;
}
