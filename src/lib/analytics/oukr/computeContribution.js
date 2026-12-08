import { processVisitMkb } from "../process/processVisitMkb.js";
import { normalizeMkbCode } from "../../clinicalRecommendations/normalizeText.js";

/**
 * @typedef {import("./types.ts").OukrContribution} OukrContribution
 * @typedef {import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate} ClinicalRecommendationCandidate
 * @typedef {import("../../clinicalRecommendations/types.ts").VisitServiceForMatching} VisitServiceForMatching
 */

/**
 * Thin OUKR-shaped adapter over processVisitMkb.
 * Kept for parity tests and diagnostic scripts; production uses the shared service.
 *
 * @param {{
 *   mkbCode: string,
 *   visitType: string | null | undefined,
 *   visitServices: VisitServiceForMatching[],
 *   krStatus: "ok" | "empty" | "error" | "pending",
 *   candidates?: ClinicalRecommendationCandidate[] | null,
 *   allowedRecommendationIds?: string[] | null,
 *   krError?: string | null,
 *   visitId?: string,
 * }} input
 * @returns {OukrContribution}
 */
export function computeOukrContribution(input) {
    const processed = processVisitMkb({
        visitId: input.visitId ?? "",
        mkbCode: input.mkbCode,
        visitType: input.visitType,
        visitServices: input.visitServices ?? [],
        krStatus: input.krStatus,
        candidates: input.candidates,
        allowedRecommendationIds: input.allowedRecommendationIds,
        krError: input.krError,
    });

    return {
        status: processed.status === "partial" ? "ok" : processed.status,
        value: processed.oukr,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
        selectedViaFallback: processed.selectedViaFallback,
        fallbackReason: processed.fallbackReason,
        recommendationId: processed.recommendationId,
        recommendationTitle: processed.recommendationTitle,
        error: processed.error ?? null,
    };
}

/**
 * Stable contribution index key.
 * @param {string} visitId
 * @param {string} mkbCode
 */
export function buildOukrContributionKey(visitId, mkbCode) {
    return `${visitId}||${normalizeMkbCode(mkbCode) || String(mkbCode || "").trim()}`;
}
