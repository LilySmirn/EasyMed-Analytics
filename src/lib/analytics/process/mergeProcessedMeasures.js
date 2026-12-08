/**
 * Merge already-evaluated per-MKB ProcessedMeasure lists into a visit-level rollup.
 * Does not re-run KR selection or service matching.
 *
 * @param {{
 *   diagnoses: Array<{ status?: string, measures?: import("./types.ts").ProcessedMeasure[] }>,
 *   visitServices: import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[],
 * }} input
 * @returns {import("./types.ts").EvaluateMeasuresResult}
 */
export function mergeProcessedMeasures(input) {
    /** @type {Map<string, import("./types.ts").ProcessedMeasure>} */
    const merged = new Map();
    const matchedVisitServiceIds = new Set();

    for (const diagnosis of input.diagnoses ?? []) {
        if (diagnosis.status && diagnosis.status !== "ok" && diagnosis.status !== "partial") {
            continue;
        }
        for (const measure of diagnosis.measures ?? []) {
            if (measure.matchedVisitServiceId) {
                matchedVisitServiceIds.add(measure.matchedVisitServiceId);
            }
            const existing = merged.get(measure.key);
            if (!existing) {
                merged.set(measure.key, {
                    ...measure,
                    variants: [...(measure.variants ?? [])],
                    sourceMkbCodes: [...(measure.sourceMkbCodes ?? [])],
                    sourceRecommendationIds: [...(measure.sourceRecommendationIds ?? [])],
                });
                continue;
            }

            existing.isRequired = existing.isRequired || measure.isRequired;
            existing.section = preferSection(existing.section, measure.section);
            if (existing.section === "required-diagnostics") {
                existing.categoryId = "required-diagnostics";
                existing.sourceCategoryId = "required-diagnostics";
            }
            existing.variants.push(...(measure.variants ?? []));
            for (const code of measure.sourceMkbCodes ?? []) {
                if (!existing.sourceMkbCodes.includes(code)) {
                    existing.sourceMkbCodes.push(code);
                }
            }
            for (const id of measure.sourceRecommendationIds ?? []) {
                if (!existing.sourceRecommendationIds.includes(id)) {
                    existing.sourceRecommendationIds.push(id);
                }
            }
            if (!existing.matchedVisitServiceId && measure.matchedVisitServiceId) {
                existing.matchedVisitServiceId = measure.matchedVisitServiceId;
                existing.price = measure.price;
            }
        }
    }

    const sectionOrder = {
        "required-diagnostics": 0,
        "indicated-diagnostics": 1,
        other: 2,
    };

    const measures = Array.from(merged.values()).sort((left, right) => {
        const sectionDiff = sectionOrder[left.section] - sectionOrder[right.section];
        if (sectionDiff !== 0) return sectionDiff;
        return left.title.localeCompare(right.title, "ru");
    });

    // Ensure a visit service price appears on at most one rolled row.
    const priced = new Set();
    for (const measure of measures) {
        if (!measure.matchedVisitServiceId || measure.price == null) continue;
        if (priced.has(measure.matchedVisitServiceId)) {
            measure.price = null;
        } else {
            priced.add(measure.matchedVisitServiceId);
        }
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
