import { toTableSection } from "../../clinicalRecommendations/classifyMeasure.js";
import {
    aggregateRowKey,
    canMergeMedicationIntoGroup,
    isMedicationMeasure,
} from "../../clinicalRecommendations/measureKeys.js";
import { matchMeasuresToVisitServices } from "../../clinicalRecommendations/matchServices.js";
import { smnnCodesFingerprint } from "../../clinicalRecommendations/normalizeText.js";

/**
 * Domain evaluation of selected clinical recommendations against visit services.
 * Performs matching + logical deduplication without UI row shaping.
 *
 * @param {import("./types.ts").EvaluateMeasuresInput} input
 * @returns {import("./types.ts").EvaluateMeasuresResult}
 */
export function evaluateMeasures(input) {
    /** @type {Map<string, {
     *   key: string,
     *   measure: import("../../clinicalRecommendations/types.ts").ClinicalRecommendationMeasure,
     *   section: import("../../clinicalRecommendations/types.ts").ClinicalTableSectionId,
     *   sourceCategoryId: import("../../clinicalRecommendations/types.ts").ClinicalMeasureCategoryId,
     *   isRequired: boolean,
     *   variants: import("../../clinicalRecommendations/types.ts").MeasureVariant[],
     *   matchedVisitServiceId: string | null,
     *   price: string | null,
     *   sourceMkbCodes: Set<string>,
     *   sourceRecommendationIds: Set<string>,
     * }>} */
    const mergedMeasures = new Map();
    const matchedVisitServiceIds = new Set();
    /** @type {Array<{ mkbCode: string, reason: string, candidates: any[] }>} */
    const unresolvedMkb = [];

    for (const entry of input.selectedByMkb ?? []) {
        const { mkbCode, selection } = entry;

        if (!selection || selection.status !== "selected") {
            unresolvedMkb.push({
                mkbCode,
                reason:
                    selection?.status === "empty"
                        ? selection.reason
                        : selection?.reason ?? "unresolved",
                candidates: (selection?.scored ?? []).map((item) => ({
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
        const match = matchMeasuresToVisitServices(candidate.measures, input.visitServices ?? []);
        const serviceById = new Map(
            (input.visitServices ?? []).map((service) => [service.id, service])
        );
        const pairByMeasureId = new Map(
            match.pairs.map((pair) => [pair.measureId, pair.visitServiceId])
        );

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
                    sourceCategoryId: measure.categoryId,
                    isRequired: measure.isRequired,
                    variants: [variant],
                    matchedVisitServiceId: visitServiceId,
                    price,
                    sourceMkbCodes: new Set([mkbCode]),
                    sourceRecommendationIds: new Set([candidate.id]),
                });
                continue;
            }

            existing.section = preferSection(existing.section, section);
            existing.isRequired = existing.isRequired || measure.isRequired;
            if (existing.section === "required-diagnostics") {
                existing.sourceCategoryId = "required-diagnostics";
            }
            existing.variants.push(variant);
            existing.sourceMkbCodes.add(mkbCode);
            existing.sourceRecommendationIds.add(candidate.id);

            if (!existing.matchedVisitServiceId && visitServiceId) {
                existing.matchedVisitServiceId = visitServiceId;
                existing.price = price;
            }
        }
    }

    const sectionOrder = {
        "required-diagnostics": 0,
        "indicated-diagnostics": 1,
        other: 2,
    };

    const sorted = Array.from(mergedMeasures.values()).sort((left, right) => {
        const sectionDiff = sectionOrder[left.section] - sectionOrder[right.section];
        if (sectionDiff !== 0) return sectionDiff;
        return left.measure.title.localeCompare(right.measure.title, "ru");
    });

    const pricedVisitServiceIds = new Set();
    /** @type {import("./types.ts").ProcessedMeasure[]} */
    const measures = [];

    for (const item of sorted) {
        let price = null;
        if (
            item.matchedVisitServiceId &&
            item.price != null &&
            !pricedVisitServiceIds.has(item.matchedVisitServiceId)
        ) {
            price = item.price;
            pricedVisitServiceIds.add(item.matchedVisitServiceId);
        }

        measures.push({
            key: item.key,
            title: item.measure.title,
            sCode: item.measure.sCode,
            categoryId:
                item.section === "required-diagnostics"
                    ? "required-diagnostics"
                    : item.section === "indicated-diagnostics"
                      ? "indicated-diagnostics"
                      : item.sourceCategoryId,
            sourceCategoryId: item.sourceCategoryId,
            section: item.section,
            isRequired: item.isRequired || item.section === "required-diagnostics",
            matchedVisitServiceId: item.matchedVisitServiceId,
            price,
            variants: item.variants,
            sourceMkbCodes: Array.from(item.sourceMkbCodes),
            sourceRecommendationIds: Array.from(item.sourceRecommendationIds),
        });
    }

    const unmatchedVisitServices = (input.visitServices ?? []).filter(
        (service) => !matchedVisitServiceIds.has(service.id)
    );

    return {
        measures,
        unmatchedVisitServices,
        unresolvedMkb,
    };
}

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
 * @param {import("../../clinicalRecommendations/types.ts").ClinicalRecommendationMeasure} measure
 * @param {{
 *   mkbCode: string,
 *   recommendationId: string,
 *   recommendationTitle: string,
 *   ageCategory: import("../../clinicalRecommendations/types.ts").ClinicalAgeCategory,
 *   visitType: import("../../clinicalRecommendations/types.ts").ClinicalVisitType,
 * }} context
 * @returns {import("../../clinicalRecommendations/types.ts").MeasureVariant}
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
 * @param {import("../../clinicalRecommendations/types.ts").ClinicalRecommendationMeasure} measure
 * @param {Map<string, { variants: import("../../clinicalRecommendations/types.ts").MeasureVariant[] }>} mergedMeasures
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
