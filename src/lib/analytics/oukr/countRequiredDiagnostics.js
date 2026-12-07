import { computeRequiredDiagnosticsStats } from "./requiredDiagnosticsStats.js";

/**
 * Count unique required-diagnostics rows for one selected KR.
 * Uses the same aggregation as the appointment details table for a single MKB
 * (does not merge measures across multiple diagnoses).
 *
 * @param {string} mkbCode
 * @param {import("../../clinicalRecommendations/types.ts").RecommendationSelectionResult} selection
 * @param {import("../../clinicalRecommendations/types.ts").VisitServiceForMatching[]} [visitServices]
 * @returns {number | null} null when selection is not "selected"
 */
export function countRequiredDiagnosticsForSelection(
    mkbCode,
    selection,
    visitServices = []
) {
    const stats = computeRequiredDiagnosticsStats(mkbCode, selection, visitServices);
    return stats ? stats.oukr : null;
}
