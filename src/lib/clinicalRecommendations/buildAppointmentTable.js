import { toTableSection } from "./classifyMeasure.js";
import {
    aggregateRowKey,
    canMergeMedicationIntoGroup,
    isMedicationMeasure,
    measureIdentityKey,
} from "./measureKeys.js";
import { matchMeasuresToVisitServices } from "./matchServices.js";
import { smnnCodesFingerprint } from "./normalizeText.js";

export { aggregateRowKey, measureIdentityKey };

const MISSING_DATA_LABEL = "—";
const MISSING_DATA_HINT = "Нет данных в текущей выгрузке";

/**
 * @param {"required-diagnostics" | "indicated-diagnostics" | "other"} left
 * @param {"required-diagnostics" | "indicated-diagnostics" | "other"} right
 */
function preferSection(left, right) {
    const rank = {
        "required-diagnostics": 0,
        "indicated-diagnostics": 1,
        other: 2,
    };
    return rank[left] <= rank[right] ? left : right;
}

/**
 * @param {import("./types.ts").ClinicalRecommendationMeasure} measure
 * @param {{
 *   mkbCode: string,
 *   recommendationId: string,
 *   recommendationTitle: string,
 *   ageCategory: import("./types.ts").ClinicalAgeCategory,
 *   visitType: import("./types.ts").ClinicalVisitType,
 * }} context
 * @returns {import("./types.ts").MeasureVariant}
 */
function toMeasureVariant(measure, context) {
    return {
        measureId: measure.id,
        recommendationId: context.recommendationId,
        recommendationTitle: context.recommendationTitle,
        mkbCode: context.mkbCode,
        ageCategory: context.ageCategory,
        visitType: context.visitType,
        title: measure.title,
        sCode: measure.sCode,
        smnnCodes: Array.isArray(measure.smnnCodes) ? [...measure.smnnCodes] : [],
        categoryId: measure.categoryId,
        categoryTitle: measure.categoryTitle,
        isRequired: measure.isRequired,
        comment: measure.comment ?? "",
        plan: measure.plan ?? "",
        duration: measure.duration ?? "",
        stage: measure.stage,
        source: measure.source,
        crDbId: measure.crDbId,
        evidenceCode: measure.evidenceCode ?? "",
        categoryName: measure.categoryName ?? null,
        appointmentType: measure.appointmentType ?? null,
        ageLabel: measure.ageLabel ?? null,
        groupId: measure.groupId ?? null,
        isOfflabel: Boolean(measure.isOfflabel),
        isStationary: Boolean(measure.isStationary),
    };
}

/**
 * Resolve map key for a measure, creating a distinct medication bucket when SMNN sets conflict.
 *
 * @param {import("./types.ts").ClinicalRecommendationMeasure} measure
 * @param {Map<string, { variants: import("./types.ts").MeasureVariant[] }>} mergedMeasures
 */
function resolveAggregateKey(measure, mergedMeasures) {
    const baseKey = aggregateRowKey(measure);

    if (!isMedicationMeasure(measure)) {
        return baseKey;
    }

    if (!mergedMeasures.has(baseKey)) {
        return baseKey;
    }

    const existing = mergedMeasures.get(baseKey);
    if (existing && canMergeMedicationIntoGroup(existing.variants, measure)) {
        return baseKey;
    }

    // Incompatible non-empty SMNN sets → separate aggregated rows for the same MNN.
    const fingerprint = smnnCodesFingerprint(measure.smnnCodes) || `row:${measure.id}`;
    let suffix = 1;
    let key = `${baseKey}:smnn:${fingerprint}`;
    while (mergedMeasures.has(key)) {
        const bucket = mergedMeasures.get(key);
        if (bucket && canMergeMedicationIntoGroup(bucket.variants, measure)) {
            return key;
        }
        suffix += 1;
        key = `${baseKey}:smnn:${fingerprint}:${suffix}`;
    }
    return key;
}

/**
 * Build final appointment detail rows from selected recommendations + visit services.
 *
 * Source measures are preserved as variants under aggregated display rows.
 *
 * @param {{
 *   selectedByMkb: Array<{
 *     mkbCode: string,
 *     selection: import("./types.ts").RecommendationSelectionResult
 *   }>,
 *   visitServices: import("./types.ts").VisitServiceForMatching[],
 * }} input
 * @returns {{
 *   rows: import("./types.ts").AppointmentTableRow[],
 *   unresolvedMkb: Array<{
 *     mkbCode: string,
 *     reason: string,
 *     candidates: Array<{ id: string, title: string, ageCategory: string, matchCount: number, matchRatio: number }>
 *   }>,
 *   failedMkb: string[],
 * }}
 */
export function buildAppointmentTable(input) {
    /** @type {Map<string, {
     *   key: string,
     *   measure: import("./types.ts").ClinicalRecommendationMeasure,
     *   section: "required-diagnostics" | "indicated-diagnostics" | "other",
     *   isRequiredByClinicalRecommendation: boolean,
     *   variants: import("./types.ts").MeasureVariant[],
     *   matchedVisitServiceId: string | null,
     *   price: string | null,
     * }>} */
    const mergedMeasures = new Map();
    const matchedVisitServiceIds = new Set();
    /** @type {Array<{ mkbCode: string, reason: string, candidates: any[] }>} */
    const unresolvedMkb = [];

    for (const entry of input.selectedByMkb) {
        const { mkbCode, selection } = entry;

        if (selection.status !== "selected") {
            unresolvedMkb.push({
                mkbCode,
                reason: selection.status === "empty" ? selection.reason : selection.reason,
                candidates: (selection.scored ?? []).map((item) => ({
                    id: item.candidate.id,
                    title: item.candidate.title,
                    ageCategory: item.candidate.ageCategory,
                    matchCount: item.matchCount,
                    matchRatio: item.matchRatio,
                })),
            });
            continue;
        }

        const candidate = selection.selected.candidate;
        const match = matchMeasuresToVisitServices(candidate.measures, input.visitServices);
        const serviceById = new Map(input.visitServices.map((service) => [service.id, service]));
        const pairByMeasureId = new Map(match.pairs.map((pair) => [pair.measureId, pair.visitServiceId]));

        for (const measure of candidate.measures) {
            const key = resolveAggregateKey(measure, mergedMeasures);
            const section = toTableSection(measure.categoryId);
            const visitServiceId = pairByMeasureId.get(measure.id) ?? null;
            if (visitServiceId) {
                matchedVisitServiceIds.add(visitServiceId);
            }

            const variant = toMeasureVariant(measure, {
                mkbCode,
                recommendationId: candidate.id,
                recommendationTitle: candidate.title,
                ageCategory: candidate.ageCategory,
                visitType: candidate.visitType,
            });

            const existing = mergedMeasures.get(key);
            const matchedService = visitServiceId ? serviceById.get(visitServiceId) : null;
            const price = matchedService?.price ?? null;

            if (!existing) {
                mergedMeasures.set(key, {
                    key,
                    measure,
                    section,
                    isRequiredByClinicalRecommendation: measure.isRequired,
                    variants: [variant],
                    matchedVisitServiceId: visitServiceId,
                    price,
                });
                continue;
            }

            // Keep required-diagnostics over indicated when same measure appears in multiple places.
            existing.section = preferSection(existing.section, section);
            existing.isRequiredByClinicalRecommendation =
                existing.isRequiredByClinicalRecommendation || measure.isRequired;
            existing.variants.push(variant);

            if (!existing.matchedVisitServiceId && visitServiceId) {
                existing.matchedVisitServiceId = visitServiceId;
                existing.price = price;
            }
        }
    }

    /** @type {import("./types.ts").AppointmentTableRow[]} */
    const rows = [];

    const sectionOrder = {
        "required-diagnostics": 0,
        "indicated-diagnostics": 1,
        other: 2,
    };

    const krRows = Array.from(mergedMeasures.values()).sort((left, right) => {
        const sectionDiff = sectionOrder[left.section] - sectionOrder[right.section];
        if (sectionDiff !== 0) return sectionDiff;
        return left.measure.title.localeCompare(right.measure.title, "ru");
    });

    // Ensure a visit service price is attached at most once across KR rows.
    const pricedVisitServiceIds = new Set();

    for (const item of krRows) {
        let price = null;
        if (
            item.matchedVisitServiceId &&
            item.price != null &&
            !pricedVisitServiceIds.has(item.matchedVisitServiceId)
        ) {
            price = item.price;
            pricedVisitServiceIds.add(item.matchedVisitServiceId);
        }

        const assigned = item.matchedVisitServiceId ? true : null;
        const variants = item.variants;

        rows.push({
            id: `kr:${item.key}`,
            serviceId: item.matchedVisitServiceId ?? item.measure.id,
            code: item.measure.sCode || "",
            name: item.measure.title,
            assigned,
            reasonNotAssigned: MISSING_DATA_LABEL,
            price,
            completed: null,
            isClinicalRecommendation: true,
            isRequiredByClinicalRecommendation: item.isRequiredByClinicalRecommendation,
            missingMetricsHint: MISSING_DATA_HINT,
            section: item.section,
            matchedVisitServiceId: item.matchedVisitServiceId,
            variants,
            provenance: variants,
        });
    }

    for (const service of input.visitServices) {
        if (matchedVisitServiceIds.has(service.id)) continue;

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
        unresolvedMkb,
        failedMkb: [],
    };
}

/**
 * Fallback table from visit services only (API failure / no KR).
 * @param {import("./types.ts").VisitServiceForMatching[]} visitServices
 * @returns {import("./types.ts").AppointmentTableRow[]}
 */
export function buildServicesOnlyTable(visitServices) {
    return visitServices.map((service) => ({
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
