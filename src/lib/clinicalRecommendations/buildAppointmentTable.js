import {
    evaluateMeasures,
    projectAppointmentTable,
    projectServicesOnlyTable,
} from "../analytics/process/index.js";
import { aggregateRowKey, measureIdentityKey } from "./measureKeys.js";

export { aggregateRowKey, measureIdentityKey };

/**
 * Compatibility adapter for tests and diagnostic scripts.
 * Production appointment details use analyticsService.getAppointmentDetails → projectAppointmentTable.
 *
 * Domain matching/deduplication lives in analytics/process; this function is a thin UI projection.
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
    const evaluated = evaluateMeasures({
        selectedByMkb: input.selectedByMkb ?? [],
        visitServices: input.visitServices ?? [],
    });

    return projectAppointmentTable({
        measures: evaluated.measures,
        unmatchedVisitServices: evaluated.unmatchedVisitServices,
        unresolvedMkb: evaluated.unresolvedMkb,
    });
}

/**
 * Fallback table from visit services only (API failure / no KR).
 * @param {import("./types.ts").VisitServiceForMatching[]} visitServices
 * @returns {import("./types.ts").AppointmentTableRow[]}
 */
export function buildServicesOnlyTable(visitServices) {
    return projectServicesOnlyTable(visitServices);
}
