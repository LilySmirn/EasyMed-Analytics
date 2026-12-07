import { buildAppointmentTable } from "../../clinicalRecommendations/buildAppointmentTable.js";

/**
 * Count unique required-diagnostics rows and how many of them matched visit services.
 * Reuses appointment-table matching + deduplication for a single MKB selection.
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

    const table = buildAppointmentTable({
        selectedByMkb: [{ mkbCode, selection }],
        visitServices,
    });

    const requiredRows = table.rows.filter(
        (row) =>
            row.isClinicalRecommendation === true &&
            row.section === "required-diagnostics"
    );

    let matchedRequired = 0;
    for (const row of requiredRows) {
        if (row.matchedVisitServiceId) {
            matchedRequired += 1;
        }
    }

    return {
        oukr: requiredRows.length,
        matchedRequired,
    };
}
