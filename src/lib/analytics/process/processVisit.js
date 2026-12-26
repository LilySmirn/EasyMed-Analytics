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
import {
    computeAssignedBeyondKr,
    unmatchedAssignmentsAcrossSelectedKr,
} from "../formulas/countAssignedBeyondKr.js";
import { computeOukrDeviation } from "../formulas/oukrDeviation.js";
import {
    attachLostRevenue,
    emptyLostRevenueCompleteness,
} from "../formulas/lostRevenue.js";
import { evaluateMeasures } from "./evaluateMeasures.js";
import { mergeProcessedMeasures } from "./mergeProcessedMeasures.js";
import { computeRequiredMeasureStats } from "./measureStats.js";
import { processVisitMkb } from "./processVisitMkb.js";

/**
 * @typedef {import("./types.ts").ProcessedVisit} ProcessedVisit
 * @typedef {import("./types.ts").ProcessedVisitMkb} ProcessedVisitMkb
 * @typedef {import("../types.ts").AnalyticalVisit} AnalyticalVisit
 * @typedef {import("../../clinicalRecommendations/types.ts").ClinicalRecommendationCandidate} ClinicalRecommendationCandidate
 */

/**
 * @typedef {{
 *   status: "ok" | "empty" | "error" | "pending",
 *   candidates?: ClinicalRecommendationCandidate[] | null,
 *   error?: string | null,
 * }} KrInput
 */

/**
 * Process a full analytical visit:
 * 1) process each MKB independently;
 * 2) roll up selected KRs with domain deduplication;
 * 3) compute visit-level metrics.
 *
 * KR-independent metrics can later be attached without waiting for KR readiness.
 *
 * @param {{
 *   visit: AnalyticalVisit,
 *   krByMkb?: Record<string, KrInput> | Map<string, KrInput>,
 *   diagnoses?: ProcessedVisitMkb[] | null,
 *   allowedRecommendationIds?: string[] | null,
 * }} input
 * @returns {ProcessedVisit}
 */
export function processVisit(input) {
    const visit = input.visit;
    const visitId = visit.id;
    const visitServices = visit.services ?? [];
    const mkbCodes = uniqueMkbCodes(visit.mkbCodes ?? []);

    /** @type {ProcessedVisitMkb[]} */
    let diagnoses = Array.isArray(input.diagnoses) ? input.diagnoses.slice() : [];

    if (diagnoses.length === 0) {
        for (const mkbCode of mkbCodes) {
            const kr = lookupKr(input.krByMkb ?? {}, mkbCode);
            diagnoses.push(
                processVisitMkb({
                    visitId,
                    mkbCode,
                    visitType: visit.visitType,
                    visitServices,
                    krStatus: kr?.status ?? "pending",
                    candidates: kr?.candidates ?? [],
                    allowedRecommendationIds: input.allowedRecommendationIds ?? null,
                    krError: kr?.error ?? null,
                    organizationKey: visit.organizationKey,
                })
            );
        }
    }

    const coverage = {
        diagnosesTotal: diagnoses.length,
        diagnosesReady: 0,
        diagnosesPending: 0,
        diagnosesMissingKr: 0,
        diagnosesError: 0,
        fallback: 0,
    };

    for (const diagnosis of diagnoses) {
        if (diagnosis.status === "pending") coverage.diagnosesPending += 1;
        else if (diagnosis.status === "missing-kr") {
            coverage.diagnosesMissingKr += 1;
            coverage.diagnosesReady += 1;
        } else if (diagnosis.status === "error") {
            coverage.diagnosesError += 1;
            coverage.diagnosesReady += 1;
        } else if (diagnosis.status === "ok") {
            coverage.diagnosesReady += 1;
            if (diagnosis.selectedViaFallback) coverage.fallback += 1;
        }
    }

    const readyDiagnoses = diagnoses.filter((item) => item.status === "ok");
    const canMergeExistingMeasures = readyDiagnoses.some(
        (item) => Array.isArray(item.measures) && item.measures.length > 0
    );

    const selectedByMkb = readyDiagnoses
        .filter((item) => item.selection?.status === "selected")
        .map((item) => ({
            mkbCode: item.mkbCode,
            selection: item.selection,
        }));

    // Prefer merging already-matched measures (no second matching pass).
    const rolled = canMergeExistingMeasures
        ? mergeProcessedMeasures({ diagnoses: readyDiagnoses, visitServices })
        : selectedByMkb.length > 0
          ? evaluateMeasures({ selectedByMkb, visitServices })
          : {
                measures: [],
                unmatchedVisitServices: visitServices,
                unresolvedMkb: [],
            };

    const status = resolveVisitStatus(coverage, diagnoses.length);
    const stats = computeRequiredMeasureStats(rolled.measures);

    // Incomplete KR coverage must not be exposed as a finished visit-level KR result.
    const visitKrMetricsReady = status === "ok";
    // Collapsed measure rows keep one matchedVisitServiceId; visit-level unmatched
    // must follow visit×MKB matching, otherwise a second line of the same code is
    // counted as beyond KR even though it matched another KR measure.
    const unmatchedVisitServices = visitKrMetricsReady
        ? unmatchedAssignmentsAcrossSelectedKr(visitServices, diagnoses)
        : rolled.unmatchedVisitServices;
    const metrics = {
        [METRIC_OUKR]: visitKrMetricsReady ? stats.oukr : null,
        [METRIC_MATCHED_REQUIRED]: visitKrMetricsReady ? stats.matchedRequired : null,
        [METRIC_OUKR_ASSIGNABILITY]: visitKrMetricsReady
            ? computeAppointmentOukrPercent(stats.matchedRequired, stats.oukr)
            : null,
        [METRIC_ASSIGNED_BEYOND_KR]: visitKrMetricsReady
            ? computeAssignedBeyondKr({
                  status: "ok",
                  unmatchedVisitServices,
                  measures: rolled.measures,
                  diagnoses,
                  source: { services: visitServices },
              })
            : null,
        [METRIC_OUKR_DEVIATION]: visitKrMetricsReady
            ? computeOukrDeviation(stats.oukr, stats.matchedRequired)
            : null,
        [METRIC_LOST_REVENUE]: null,
        [METRIC_POTENTIAL_REVENUE]: null,
        [METRIC_ACTUAL_REVENUE]: null,
    };

    const processed = {
        visitId,
        visitType: visit.visitType,
        source: {
            dateIso: visit.dateIso,
            employeeId: visit.employeeId,
            organizationKey: visit.organizationKey,
            specialty: visit.specialty ?? null,
            services: visitServices,
            mkbCodes: visit.mkbCodes ?? [],
        },
        diagnoses,
        measures: rolled.measures,
        unmatchedVisitServices,
        status,
        coverage,
        metrics,
        oukr: metrics[METRIC_OUKR],
        matchedRequired: metrics[METRIC_MATCHED_REQUIRED],
        appointmentOukrPercent: metrics[METRIC_OUKR_ASSIGNABILITY],
        lostRevenueCompleteness: emptyLostRevenueCompleteness(status),
        potentialRevenueCompleteness: emptyLostRevenueCompleteness(status),
        actualRevenueCompleteness: emptyLostRevenueCompleteness(status),
        availability: buildVisitAvailability(status, coverage),
    };

    if (status === "ok" || (status === "partial" && coverage.diagnosesPending === 0)) {
        attachLostRevenue(processed, visit.organizationKey, {
            krPartial: status === "partial",
        });
    }

    return processed;
}

/**
 * @param {ProcessedVisit["coverage"]} coverage
 * @param {number} total
 * @returns {import("./types.ts").ProcessedVisitStatus}
 */
function resolveVisitStatus(coverage, total) {
    if (total === 0) return "empty";
    if (coverage.diagnosesPending === total) return "pending";
    if (coverage.diagnosesPending > 0) return "partial";
    if (coverage.diagnosesReady === coverage.diagnosesMissingKr && coverage.diagnosesError === 0) {
        return "missing-kr";
    }
    if (
        coverage.diagnosesError === coverage.diagnosesReady &&
        coverage.diagnosesMissingKr === 0 &&
        coverage.diagnosesError > 0
    ) {
        return "error";
    }
    if (coverage.diagnosesMissingKr > 0 || coverage.diagnosesError > 0) {
        return "partial";
    }
    return "ok";
}

/**
 * @param {import("./types.ts").ProcessedVisitStatus} status
 * @param {ProcessedVisit["coverage"]} coverage
 */
function buildVisitAvailability(status, coverage) {
    const krStatus =
        status === "ok"
            ? "ready"
            : status === "pending"
              ? "pending"
              : status === "partial"
                ? "partial"
                : status === "missing-kr"
                  ? "missing"
                  : status === "error"
                    ? "error"
                    : "not-required";

    return [
        { kind: "visit", status: "ready" },
        { kind: "diagnoses", status: coverage.diagnosesTotal > 0 ? "ready" : "missing" },
        { kind: "assignments", status: "ready" },
        { kind: "clinicalRecommendations", status: krStatus },
        {
            kind: "matching",
            status: krStatus === "ready" || krStatus === "partial" ? krStatus : "not-required",
        },
        {
            kind: "finance",
            status: krStatus === "ready" || krStatus === "partial" ? "ready" : "not-required",
        },
    ];
}

/**
 * @param {string[]} codes
 */
function uniqueMkbCodes(codes) {
    const seen = new Set();
    const result = [];
    for (const raw of codes) {
        const code = String(raw || "").trim();
        if (!code) continue;
        const normalized = normalizeMkbCode(code) || code;
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        result.push(code);
    }
    return result;
}

/**
 * @param {Record<string, KrInput> | Map<string, KrInput>} krByMkb
 * @param {string} mkbCode
 * @returns {KrInput | null}
 */
function lookupKr(krByMkb, mkbCode) {
    const normalized = normalizeMkbCode(mkbCode) || mkbCode;
    if (krByMkb instanceof Map) {
        return krByMkb.get(normalized) ?? krByMkb.get(mkbCode) ?? null;
    }
    return krByMkb?.[normalized] ?? krByMkb?.[mkbCode] ?? null;
}
