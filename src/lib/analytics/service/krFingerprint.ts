import type { CachedKrRecord } from "@/lib/analytics/clinicalRecommendations/krCache";
import { normalizeMkbCode } from "@/lib/clinicalRecommendations/normalizeText";
import type { ClinicalRecommendationCandidate } from "@/lib/clinicalRecommendations/types";

/**
 * Content fingerprint for a KR cache record.
 * Used to invalidate derived process caches when recommendations change.
 * Does not log or expose medical payload beyond stable ids / counts.
 */
export function fingerprintKrRecord(record: CachedKrRecord | null | undefined): string {
    if (!record) return "pending";
    if (record.status === "error") {
        return `error:${record.mkbCode}:${record.httpStatus ?? ""}:${String(record.error || "").slice(0, 80)}`;
    }
    if (record.status === "empty") {
        return `empty:${normalizeMkbCode(record.mkbCode) || record.mkbCode}`;
    }
    return `ok:${fingerprintCandidates(record.recommendations)}`;
}

export function fingerprintCandidates(
    candidates: ClinicalRecommendationCandidate[] | null | undefined
): string {
    if (!candidates || candidates.length === 0) return "none";
    const parts = candidates
        .map((candidate) => {
            const measureCount = candidate.measures?.length ?? 0;
            return `${candidate.id}:${candidate.visitType}:${candidate.ageCategory}:m${measureCount}`;
        })
        .sort();
    return parts.join("|");
}

export function combineKrFingerprints(parts: string[]): string {
    return parts.slice().sort().join("||") || "none";
}
