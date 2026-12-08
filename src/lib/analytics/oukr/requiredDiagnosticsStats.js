import { evaluateMeasures } from "../process/evaluateMeasures.js";
import { computeRequiredMeasureStats } from "../process/measureStats.js";

/**
 * Count unique required-diagnostics measures and how many of them matched visit services.
 * Uses the shared domain evaluation path (not UI table rows).
 *
 * @param {string} mkbCode
 * @param {import("../../clinicalRecommendations/types.ts").RecommendationSelectionResult} selection
 * @param {import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[]} [visitServices]
 * @returns {{ oukr: number, matchedRequired: number } | null}
 */
export function computeRequiredDiagnosticsStats(
    mkbCode,
    selection,
    visitServices = []
) {
    if (!selection || selection.status !== "selected") {
        return null;
    }

    const evaluated = evaluateMeasures({
        selectedByMkb: [{ mkbCode, selection }],
        visitServices,
    });

    return computeRequiredMeasureStats(evaluated.measures);
}
