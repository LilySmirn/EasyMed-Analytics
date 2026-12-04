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
 * Prefer adult when age is unknown in the current export.
 * @param {string} ageCategory
 * @returns {number} lower is better
 */
function agePreferenceRank(ageCategory) {
    return ageCategory === "adult" ? 0 : 1;
}

/**
 * Deterministic order for equal competitive scores within the same age category.
 * @param {CandidateMatchScore} left
 * @param {CandidateMatchScore} right
 * @returns {number} negative if left is better
 */
function compareDeterministic(left, right) {
    const idDiff = String(left.candidate.id).localeCompare(String(right.candidate.id), "en");
    if (idDiff !== 0) return idDiff;

    const titleDiff = String(left.candidate.title).localeCompare(
        String(right.candidate.title),
        "ru"
    );
    if (titleDiff !== 0) return titleDiff;

    const visitDiff = String(left.candidate.visitType).localeCompare(
        String(right.candidate.visitType),
        "en"
    );
    if (visitDiff !== 0) return visitDiff;

    if (left.measureCount !== right.measureCount) {
        // Prefer richer KR when everything else is equal (stable analytics).
        return right.measureCount - left.measureCount;
    }

    return 0;
}

/**
 * Ranking for selection:
 * 1) max matchCount
 * 2) max matchRatio
 * 3) adult over child (patient age unknown in current export)
 * 4) deterministic id/title/visitType/measureCount order
 *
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

    const ageDiff =
        agePreferenceRank(left.candidate.ageCategory) -
        agePreferenceRank(right.candidate.ageCategory);
    if (ageDiff !== 0) return ageDiff;

    return compareDeterministic(left, right);
}

/**
 * Competitive equality ignores age / deterministic tie-breakers.
 * @param {CandidateMatchScore} left
 * @param {CandidateMatchScore} right
 */
function isCompetitiveTie(left, right) {
    return (
        left.matchCount === right.matchCount &&
        Math.abs(left.matchRatio - right.matchRatio) < Number.EPSILON
    );
}

/**
 * Select the best clinical recommendation candidate for one MKB.
 * Independent of UI and sessionStorage.
 *
 * Always returns a selected candidate when any visit-type-compatible KR exists,
 * including when matchCount is 0 (fallback). Visit-type filtering and
 * max-match ranking are preserved.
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
    const competitivelyTied = scored.filter((item) => isCompetitiveTie(item, best));

    /** @type {import("./types.ts").RecommendationFallbackReason | null} */
    let fallbackReason = null;
    if (best.matchCount <= 0) {
        fallbackReason = "no-matches";
    } else if (competitivelyTied.length > 1) {
        fallbackReason = "tie-broken";
    }

    return {
        status: "selected",
        selected: best,
        scored,
        selectedViaFallback: fallbackReason != null,
        fallbackReason,
    };
}
