import { selectBestRecommendation } from "../../clinicalRecommendations/selectRecommendation.js";
import { normalizeMkbCode } from "../../clinicalRecommendations/normalizeText.js";
import { computeAppointmentOukrPercent } from "../formulas/appointmentOukrPercent.js";
import { computeRequiredDiagnosticsStats } from "./requiredDiagnosticsStats.js";

/**
 * @typedef {import("./types.ts").OukrContribution} OukrContribution
 * @typedef {import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate} ClinicalRecommendationCandidate
 * @typedef {import("../../clinicalRecommendations/types.ts").VisitServiceForMatching} VisitServiceForMatching
 */

/**
 * @returns {OukrContribution}
 */
function emptyContribution(status, extra = {}) {
    return {
        status,
        value: null,
        oukr: null,
        matchedRequired: null,
        appointmentOukrPercent: null,
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: null,
        recommendationTitle: null,
        ...extra,
    };
}

/**
 * Compute visit×MKB metric contribution in one pass:
 * KR selection → required-diagnostics stats → OUKR + assignability percent.
 * Does not fetch KR — caller supplies candidates (or a terminal KR status).
 *
 * @param {{
 *   mkbCode: string,
 *   visitType: string | null | undefined,
 *   visitServices: VisitServiceForMatching[],
 *   krStatus: "ok" | "empty" | "error" | "pending",
 *   candidates?: ClinicalRecommendationCandidate[] | null,
 *   allowedRecommendationIds?: string[] | null,
 *   krError?: string | null,
 * }} input
 * @returns {OukrContribution}
 */
export function computeOukrContribution(input) {
    const mkbCode = normalizeMkbCode(input.mkbCode) || String(input.mkbCode || "").trim();

    if (input.krStatus === "pending") {
        return emptyContribution("pending");
    }

    if (input.krStatus === "error") {
        return emptyContribution("error", {
            error: input.krError ?? "Clinical recommendations unavailable",
        });
    }

    if (input.krStatus === "empty" || !input.candidates || input.candidates.length === 0) {
        return emptyContribution("missing-kr");
    }

    const selection = selectBestRecommendation({
        candidates: input.candidates,
        visitServices: input.visitServices ?? [],
        visitType: input.visitType,
        allowedRecommendationIds: input.allowedRecommendationIds ?? null,
    });

    if (selection.status !== "selected") {
        return emptyContribution("missing-kr");
    }

    const stats = computeRequiredDiagnosticsStats(
        mkbCode,
        selection,
        input.visitServices ?? []
    );
    const oukr = stats?.oukr ?? 0;
    const matchedRequired = stats?.matchedRequired ?? 0;
    const appointmentOukrPercent = computeAppointmentOukrPercent(matchedRequired, oukr);

    return {
        status: "ok",
        value: oukr,
        oukr,
        matchedRequired,
        appointmentOukrPercent,
        selectedViaFallback: Boolean(selection.selectedViaFallback),
        fallbackReason: selection.fallbackReason,
        recommendationId: selection.selected.candidate.id,
        recommendationTitle: selection.selected.candidate.title,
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
