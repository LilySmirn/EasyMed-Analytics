import { selectBestRecommendation } from "../../clinicalRecommendations/selectRecommendation.js";
import { normalizeMkbCode } from "../../clinicalRecommendations/normalizeText.js";
import { computeAppointmentOukrPercent } from "../formulas/appointmentOukrPercent.js";
import {
    METRIC_MATCHED_REQUIRED,
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "../metrics/definitions/oukr.js";
import { METRIC_ASSIGNED_BEYOND_KR } from "../metrics/definitions/assignedBeyondKr.js";
import { METRIC_OUKR_DEVIATION } from "../metrics/definitions/oukrDeviation.js";
import {
    METRIC_ACTUAL_REVENUE,
    METRIC_LOST_REVENUE,
    METRIC_POTENTIAL_REVENUE,
} from "../metrics/definitions/lostRevenue.js";
import { computeAssignedBeyondKr } from "../formulas/countAssignedBeyondKr.js";
import { computeOukrDeviation } from "../formulas/oukrDeviation.js";
import {
    attachLostRevenue,
    emptyLostRevenueCompleteness,
} from "../formulas/lostRevenue.js";
import { evaluateMeasures } from "./evaluateMeasures.js";
import { computeRequiredMeasureStats } from "./measureStats.js";

/**
 * @typedef {import("./types.ts").ProcessedVisitMkb} ProcessedVisitMkb
 * @typedef {import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate} ClinicalRecommendationCandidate
 * @typedef {import("../../clinicalRecommendations/types.ts").VisitServiceForMatching} VisitServiceForMatching
 */

/**
 * @returns {ProcessedVisitMkb}
 */
function emptyProcessedMkb(visitId, mkbCode, status, extra = {}) {
    return {
        visitId,
        mkbCode,
        status,
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: null,
        recommendationTitle: null,
        selection: null,
        measures: [],
        unmatchedVisitServices: extra.unmatchedVisitServices ?? [],
        metrics: {
            [METRIC_OUKR]: null,
            [METRIC_MATCHED_REQUIRED]: null,
            [METRIC_OUKR_ASSIGNABILITY]: null,
            [METRIC_ASSIGNED_BEYOND_KR]: null,
            [METRIC_OUKR_DEVIATION]: null,
            [METRIC_LOST_REVENUE]: null,
            [METRIC_POTENTIAL_REVENUE]: null,
            [METRIC_ACTUAL_REVENUE]: null,
        },
        oukr: null,
        matchedRequired: null,
        appointmentOukrPercent: null,
        lostRevenueCompleteness: emptyLostRevenueCompleteness(status),
        potentialRevenueCompleteness: emptyLostRevenueCompleteness(status),
        actualRevenueCompleteness: emptyLostRevenueCompleteness(status),
        availability: [
            {
                kind: "clinicalRecommendations",
                status:
                    status === "pending"
                        ? "pending"
                        : status === "error"
                          ? "error"
                          : status === "missing-kr"
                            ? "missing"
                            : "ready",
                error: extra.error ?? null,
            },
        ],
        error: extra.error ?? null,
    };
}

/**
 * Process one visit in the context of a single MKB code.
 * Does not fetch KR — caller supplies candidates / status.
 *
 * @param {{
 *   visitId: string,
 *   mkbCode: string,
 *   visitType: string | null | undefined,
 *   visitServices: VisitServiceForMatching[],
 *   krStatus: "ok" | "empty" | "error" | "pending",
 *   candidates?: ClinicalRecommendationCandidate[] | null,
 *   allowedRecommendationIds?: string[] | null,
 *   krError?: string | null,
 *   organizationKey?: string | null,
 * }} input
 * @returns {ProcessedVisitMkb}
 */
export function processVisitMkb(input) {
    const visitId = String(input.visitId || "");
    const mkbCode = normalizeMkbCode(input.mkbCode) || String(input.mkbCode || "").trim();
    const visitServices = input.visitServices ?? [];

    if (input.krStatus === "pending") {
        return emptyProcessedMkb(visitId, mkbCode, "pending", {
            unmatchedVisitServices: visitServices,
        });
    }

    if (input.krStatus === "error") {
        return emptyProcessedMkb(visitId, mkbCode, "error", {
            unmatchedVisitServices: visitServices,
            error: input.krError ?? "Clinical recommendations unavailable",
        });
    }

    if (input.krStatus === "empty" || !input.candidates || input.candidates.length === 0) {
        return emptyProcessedMkb(visitId, mkbCode, "missing-kr", {
            unmatchedVisitServices: visitServices,
        });
    }

    const selection = selectBestRecommendation({
        candidates: input.candidates,
        visitServices,
        visitType: input.visitType,
        allowedRecommendationIds: input.allowedRecommendationIds ?? null,
    });

    if (selection.status !== "selected") {
        return emptyProcessedMkb(visitId, mkbCode, "missing-kr", {
            unmatchedVisitServices: visitServices,
            selection,
        });
    }

    const evaluated = evaluateMeasures({
        selectedByMkb: [{ mkbCode, selection }],
        visitServices,
    });

    const stats = computeRequiredMeasureStats(evaluated.measures);
    const appointmentOukrPercent = computeAppointmentOukrPercent(
        stats.matchedRequired,
        stats.oukr
    );

    /** @type {ProcessedVisitMkb} */
    const processed = {
        visitId,
        mkbCode,
        status: "ok",
        selectedViaFallback: Boolean(selection.selectedViaFallback),
        fallbackReason: selection.fallbackReason,
        recommendationId: selection.selected.candidate.id,
        recommendationTitle: selection.selected.candidate.title,
        selection,
        measures: evaluated.measures,
        unmatchedVisitServices: evaluated.unmatchedVisitServices,
        metrics: {
            [METRIC_OUKR]: stats.oukr,
            [METRIC_MATCHED_REQUIRED]: stats.matchedRequired,
            [METRIC_OUKR_ASSIGNABILITY]: appointmentOukrPercent,
            [METRIC_ASSIGNED_BEYOND_KR]: computeAssignedBeyondKr({
                status: "ok",
                unmatchedVisitServices: evaluated.unmatchedVisitServices,
                measures: evaluated.measures,
                recommendationId: selection.selected.candidate.id,
            }),
            [METRIC_OUKR_DEVIATION]: computeOukrDeviation(stats.oukr, stats.matchedRequired),
            [METRIC_LOST_REVENUE]: null,
            [METRIC_POTENTIAL_REVENUE]: null,
            [METRIC_ACTUAL_REVENUE]: null,
        },
        oukr: stats.oukr,
        matchedRequired: stats.matchedRequired,
        appointmentOukrPercent,
        lostRevenueCompleteness: emptyLostRevenueCompleteness("ok"),
        potentialRevenueCompleteness: emptyLostRevenueCompleteness("ok"),
        actualRevenueCompleteness: emptyLostRevenueCompleteness("ok"),
        availability: [
            { kind: "visit", status: "ready" },
            { kind: "diagnoses", status: "ready" },
            { kind: "assignments", status: "ready" },
            { kind: "clinicalRecommendations", status: "ready" },
            { kind: "matching", status: "ready" },
            { kind: "finance", status: "ready" },
        ],
    };

    attachLostRevenue(processed, input.organizationKey ?? null);
    return processed;
}
