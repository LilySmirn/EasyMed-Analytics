import { mapAppointmentVisitType } from "./classifyMeasure.js";
import { matchMeasuresToVisitServices } from "./matchServices.js";

/**
 * @typedef {import("./types.ts").ClinicalRecommendationCandidate} ClinicalRecommendationCandidate
 * @typedef {import("./types.ts").CandidateMatchScore} CandidateMatchScore
 * @typedef {import("./types.ts").RecommendationSelectionResult} RecommendationSelectionResult
 * @typedef {import("./types.ts").VisitServiceForMatching} VisitServiceForMatching
 */

/**
 * @param {ClinicalRecommendationCandidate} candidate
 * @param {VisitServiceForMatching[]} visitServices
 * @returns {CandidateMatchScore}
 */
export function scoreCandidate(candidate, visitServices) {
    const match = matchMeasuresToVisitServices(candidate.measures, visitServices);
    // measureCount = unique match-units (not raw source variants).
    const measureCount = match.measureCount;
    const matchRatio = measureCount > 0 ? match.matchCount / measureCount : 0;

    return {
        candidate,
        matchCount: match.matchCount,
        measureCount,
        matchRatio,
        matchedMeasureIds: match.matchedMeasureIds,
        matchedVisitServiceIds: match.matchedVisitServiceIds,
    };
}

/**
 * @param {CandidateMatchScore} left
 * @param {CandidateMatchScore} right
 * @returns {number} negative if left is better
 */
function compareScores(left, right) {
    if (right.matchCount !== left.matchCount) {
        return right.matchCount - left.matchCount;
    }
    if (right.matchRatio !== left.matchRatio) {
        return right.matchRatio - left.matchRatio;
    }
    return 0;
}

/**
 * Select the best clinical recommendation candidate for one MKB.
 * Independent of UI and sessionStorage.
 *
 * @param {{
 *   candidates: ClinicalRecommendationCandidate[],
 *   visitServices: VisitServiceForMatching[],
 *   visitType: string | null | undefined,
 *   allowedRecommendationIds?: string[] | null,
 * }} input
 * @returns {RecommendationSelectionResult}
 */
export function selectBestRecommendation(input) {
    const mappedVisitType = mapAppointmentVisitType(input.visitType);
    const allowedIds =
        Array.isArray(input.allowedRecommendationIds) && input.allowedRecommendationIds.length > 0
            ? new Set(input.allowedRecommendationIds.map(String))
            : null;

    const filtered = (input.candidates ?? []).filter((candidate) => {
        if (allowedIds && !allowedIds.has(String(candidate.id))) {
            return false;
        }
        if (!mappedVisitType) {
            // Without a known ambulatory visit type, only keep non-inpatient candidates.
            return candidate.visitType !== "inpatient";
        }
        return candidate.visitType === mappedVisitType;
    });

    if (filtered.length === 0) {
        return { status: "empty", reason: "no-candidates", scored: [] };
    }

    const scored = filtered
        .map((candidate) => scoreCandidate(candidate, input.visitServices))
        .sort(compareScores);

    const best = scored[0];
    if (!best || best.matchCount <= 0) {
        return {
            status: "ambiguous",
            reason: "no-matches",
            scored,
        };
    }

    const tied = scored.filter(
        (item) =>
            item.matchCount === best.matchCount &&
            Math.abs(item.matchRatio - best.matchRatio) < Number.EPSILON
    );

    if (tied.length > 1) {
        return {
            status: "ambiguous",
            reason: "tie",
            scored,
        };
    }

    return {
        status: "selected",
        selected: best,
        scored,
    };
}
