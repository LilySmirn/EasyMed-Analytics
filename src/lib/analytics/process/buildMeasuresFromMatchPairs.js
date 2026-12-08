import { toTableSection } from "../../clinicalRecommendations/classifyMeasure.js";
import {
    aggregateRowKey,
    canMergeMedicationIntoGroup,
    isMedicationMeasure,
} from "../../clinicalRecommendations/measureKeys.js";
import { smnnCodesFingerprint } from "../../clinicalRecommendations/normalizeText.js";

/**
 * Rebuild ProcessedMeasure[] from a selected KR candidate and cached match pairs.
 * Does NOT re-run service matching — uses precomputed measureId → visitServiceId map.
 *
 * @param {{
 *   mkbCode: string,
 *   candidate: import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate,
 *   matchPairs: Array<{ measureId: string, visitServiceId: string | null }>,
 *   visitServices: import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[],
 * }} input
 * @returns {import("./types.ts").EvaluateMeasuresResult}
 */
export function buildMeasuresFromMatchPairs(input) {
    const matchByMeasureId = new Map();
    for (const pair of input.matchPairs ?? []) {
        if (!pair?.measureId) continue;
        if (!matchByMeasureId.has(pair.measureId)) {
            matchByMeasureId.set(pair.measureId, pair.visitServiceId ?? null);
        }
    }

    return evaluateSelectedCandidates({
        selectedByMkb: [
            {
                mkbCode: input.mkbCode,
                candidate: input.candidate,
                matchByMeasureId,
            },
        ],
        visitServices: input.visitServices ?? [],
    });
}

/**
 * Multi-MKB rollup from already-selected candidates + cached match pairs.
 * Shared KR measure objects are referenced; variants are created per call.
 *
 * @param {{
 *   selectedByMkb: Array<{
 *     mkbCode: string,
 *     candidate: import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate,
 *     matchPairs: Array<{ measureId: string, visitServiceId: string | null }>,
 *   }>,
 *   visitServices: import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[],
 * }} input
 */
export function rollupMeasuresFromMatchPairs(input) {
    return evaluateSelectedCandidates({
        selectedByMkb: (input.selectedByMkb ?? []).map((entry) => {
            const matchByMeasureId = new Map();
            for (const pair of entry.matchPairs ?? []) {
                if (!pair?.measureId) continue;
                if (!matchByMeasureId.has(pair.measureId)) {
                    matchByMeasureId.set(pair.measureId, pair.visitServiceId ?? null);
                }
            }
            return {
                mkbCode: entry.mkbCode,
                candidate: entry.candidate,
                matchByMeasureId,
            };
        }),
        visitServices: input.visitServices ?? [],
    });
}

/**
 * Extract compact match pairs from ProcessedMeasure variants (after matching).
 * @param {import("./types.ts").ProcessedMeasure[]} measures
 */
export function extractMatchPairsFromMeasures(measures) {
    /** @type {Map<string, string | null>} */
    const byMeasure = new Map();
    for (const measure of measures ?? []) {
        const variants = measure.variants ?? [];
        if (variants.length === 0) continue;
        for (const variant of variants) {
            if (!variant?.measureId) continue;
            if (!byMeasure.has(variant.measureId)) {
                byMeasure.set(variant.measureId, measure.matchedVisitServiceId ?? null);
            }
        }
    }
    return Array.from(byMeasure.entries()).map(([measureId, visitServiceId]) => ({
        measureId,
        visitServiceId,
    }));
}

/**
 * @param {{
 *   selectedByMkb: Array<{
 *     mkbCode: string,
 *     candidate: import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate,
 *     matchByMeasureId: Map<string, string | null>,
 *   }>,
 *   visitServices: import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[],
 * }} input
 */
function evaluateSelectedCandidates(input) {
    /** @type {Map<string, any>} */
    const mergedMeasures = new Map();
    const matchedVisitServiceIds = new Set();
    const serviceById = new Map(
        (input.visitServices ?? []).map((service) => [service.id, service])
    );

    for (const entry of input.selectedByMkb ?? []) {
        const { mkbCode, candidate, matchByMeasureId } = entry;
        if (!candidate?.measures) continue;

        for (const measure of candidate.measures) {
            const key = resolveAggregateKey(measure, mergedMeasures);
            const section = toTableSection(measure.categoryId);
            const visitServiceId = matchByMeasureId.get(measure.id) ?? null;
            if (visitServiceId) matchedVisitServiceIds.add(visitServiceId);

            const variant = toMeasureVariant(measure, {
                mkbCode,
                recommendationId: candidate.id,
                recommendationTitle: candidate.title,
                ageCategory: candidate.ageCategory,
                visitType: candidate.visitType,
            });

            const matchedService = visitServiceId ? serviceById.get(visitServiceId) : null;
            const price = matchedService?.price ?? null;
            const existing = mergedMeasures.get(key);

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
        unresolvedMkb: [],
    };
}

function preferSection(left, right) {
    const rank = {
        "required-diagnostics": 0,
        "indicated-diagnostics": 1,
        other: 2,
    };
    return rank[left] <= rank[right] ? left : right;
}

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
        smnnCodes: Array.isArray(measure.smnnCodes) ? measure.smnnCodes : [],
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

function resolveAggregateKey(measure, mergedMeasures) {
    const baseKey = aggregateRowKey(measure);
    if (!isMedicationMeasure(measure)) return baseKey;
    if (!mergedMeasures.has(baseKey)) return baseKey;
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
