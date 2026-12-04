import {
    buildAppointmentTable,
    buildServicesOnlyTable,
} from "./buildAppointmentTable.js";
import { fetchClinicalRecommendationsForMkbs } from "./fetchClinicalRecommendations.js";
import { normalizeMkbCode } from "./normalizeText.js";
import { selectBestRecommendation } from "./selectRecommendation.js";

/**
 * @param {import("./types.ts").AppointmentDetailsPayload} payload
 * @returns {Promise<{
 *   rows: import("./types.ts").AppointmentTableRow[],
 *   unresolvedMkb: Array<{
 *     mkbCode: string,
 *     reason: string,
 *     candidates: Array<{ id: string, title: string, ageCategory: string, matchCount: number, matchRatio: number }>
 *   }>,
 *   failedMkb: string[],
 *   selectedRecommendations: Array<{
 *     mkbCode: string,
 *     recommendationId: string,
 *     title: string,
 *     ageCategory: string,
 *     matchCount: number,
 *     matchRatio: number,
 *     selectedViaFallback: boolean,
 *     fallbackReason: import("./types.ts").RecommendationFallbackReason | null
 *   }>,
 * }>}
 */
export async function enrichAppointmentDetailsWithClinicalRecommendations(payload) {
    const visitServices = payload.services ?? [];
    const mkbCodes = Array.from(
        new Set((payload.mkbCodes ?? []).map((code) => normalizeMkbCode(code)).filter(Boolean))
    );

    if (mkbCodes.length === 0) {
        return {
            rows: buildServicesOnlyTable(visitServices),
            unresolvedMkb: [],
            failedMkb: [],
            selectedRecommendations: [],
        };
    }

    const fetchResults = await fetchClinicalRecommendationsForMkbs(mkbCodes);
    /** @type {string[]} */
    const failedMkb = [];
    /** @type {Array<{ mkbCode: string, selection: any }>} */
    const selectedByMkb = [];
    /** @type {Array<{ mkbCode: string, recommendationId: string, title: string, ageCategory: string, matchCount: number, matchRatio: number, selectedViaFallback: boolean, fallbackReason: import("./types.ts").RecommendationFallbackReason | null }>} */
    const selectedRecommendations = [];

    for (const result of fetchResults) {
        if (result.status === "error") {
            failedMkb.push(result.mkbCode);
            continue;
        }

        const selection = selectBestRecommendation({
            candidates: result.data.recommendations,
            visitServices,
            visitType: payload.visitType,
            allowedRecommendationIds: payload.clinicalRecommendationIds,
        });

        selectedByMkb.push({
            mkbCode: result.data.code,
            selection,
        });

        if (selection.status === "selected") {
            selectedRecommendations.push({
                mkbCode: result.data.code,
                recommendationId: selection.selected.candidate.id,
                title: selection.selected.candidate.title,
                ageCategory: selection.selected.candidate.ageCategory,
                matchCount: selection.selected.matchCount,
                matchRatio: selection.selected.matchRatio,
                selectedViaFallback: selection.selectedViaFallback,
                fallbackReason: selection.fallbackReason,
            });
        }
    }

    const table = buildAppointmentTable({
        selectedByMkb,
        visitServices,
    });

    return {
        rows: table.rows,
        unresolvedMkb: table.unresolvedMkb,
        failedMkb,
        selectedRecommendations,
    };
}
