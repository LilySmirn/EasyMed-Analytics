import { arithmeticMean } from "../aggregation/arithmeticMean.js";
import { normalizeMkbCode } from "../../clinicalRecommendations/normalizeText.js";

/**
 * Aggregate per-visit×MKB contributions into nosology metrics.
 * Uses the same visit set that drives the «Приёмы» column.
 *
 * Aggregation rules (per indicator):
 * - OUKR: sum of contribution.value for status === "ok"
 * - assignedOUKRAvg: arithmetic mean of appointmentOukrPercent
 *   (excludes missing-kr, error, pending, and oukr === 0)
 *
 * @param {Array<{ id: string, mkbCodes?: string[] }>} visits
 * @param {(visitId: string, mkbCode: string) => import("./types.ts").OukrContribution | null | undefined} lookup
 * @returns {import("./types.ts").OukrNosologyMetric[]}
 */
export function aggregateOukrByNosology(visits, lookup) {
    /** @type {Map<string, {
     *   mkbCode: string,
     *   sourceCode: string,
     *   ready: number,
     *   total: number,
     *   missingKr: number,
     *   error: number,
     *   pending: number,
     *   fallback: number,
     *   sum: number,
     *   assignabilityPercents: number[],
     *   seenVisitIds: Set<string>,
     * }>} */
    const buckets = new Map();

    for (const visit of visits) {
        const uniqueCodes = Array.from(
            new Set(
                (visit.mkbCodes ?? [])
                    .map((code) => String(code || "").trim())
                    .filter(Boolean)
            )
        );

        for (const sourceCode of uniqueCodes) {
            const normalized = normalizeMkbCode(sourceCode) || sourceCode;
            let bucket = buckets.get(normalized);
            if (!bucket) {
                bucket = {
                    mkbCode: normalized,
                    sourceCode,
                    ready: 0,
                    total: 0,
                    missingKr: 0,
                    error: 0,
                    pending: 0,
                    fallback: 0,
                    sum: 0,
                    assignabilityPercents: [],
                    seenVisitIds: new Set(),
                };
                buckets.set(normalized, bucket);
            }

            if (bucket.seenVisitIds.has(visit.id)) {
                continue;
            }
            bucket.seenVisitIds.add(visit.id);
            bucket.total += 1;

            const contribution = lookup(visit.id, sourceCode) ?? lookup(visit.id, normalized);

            if (!contribution || contribution.status === "pending") {
                bucket.pending += 1;
                continue;
            }

            if (contribution.status === "missing-kr") {
                bucket.missingKr += 1;
                bucket.ready += 1;
                continue;
            }

            if (contribution.status === "error") {
                bucket.error += 1;
                bucket.ready += 1;
                continue;
            }

            bucket.ready += 1;
            bucket.sum += contribution.value ?? contribution.oukr ?? 0;
            if (contribution.selectedViaFallback) {
                bucket.fallback += 1;
            }

            const percent =
                contribution.appointmentOukrPercent ??
                (contribution.oukr != null &&
                contribution.matchedRequired != null &&
                contribution.oukr > 0
                    ? (Math.min(contribution.matchedRequired, contribution.oukr) /
                          contribution.oukr) *
                      100
                    : null);

            if (percent != null && Number.isFinite(percent)) {
                bucket.assignabilityPercents.push(percent);
            }
        }
    }

    return Array.from(buckets.values()).map((bucket) => {
        const coverage = {
            ready: bucket.ready,
            total: bucket.total,
            missingKr: bucket.missingKr,
            error: bucket.error,
            pending: bucket.pending,
            fallback: bucket.fallback,
        };

        const assignedOUKRAvg = arithmeticMean(bucket.assignabilityPercents);

        if (bucket.total === 0 || bucket.pending === bucket.total) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: null,
                oukrStatus: "pending",
                oukrCoverage: coverage,
                assignedOUKRAvg: null,
            };
        }

        if (bucket.pending === 0 && bucket.ready === bucket.missingKr && bucket.error === 0) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: null,
                oukrStatus: "missing-kr",
                oukrCoverage: coverage,
                assignedOUKRAvg: null,
            };
        }

        if (
            bucket.pending === 0 &&
            bucket.error === bucket.ready &&
            bucket.missingKr === 0 &&
            bucket.sum === 0
        ) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: null,
                oukrStatus: "error",
                oukrCoverage: coverage,
                assignedOUKRAvg: null,
            };
        }

        const okCount = bucket.ready - bucket.missingKr - bucket.error;
        const hasNumeric = okCount > 0;

        if (bucket.pending > 0) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: hasNumeric ? bucket.sum : null,
                oukrStatus: "partial",
                oukrCoverage: coverage,
                assignedOUKRAvg: hasNumeric ? assignedOUKRAvg : null,
            };
        }

        if (hasNumeric) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: bucket.sum,
                oukrStatus: "ok",
                oukrCoverage: coverage,
                assignedOUKRAvg,
            };
        }

        if (bucket.missingKr > 0 && bucket.error > 0) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: null,
                oukrStatus: "error",
                oukrCoverage: coverage,
                assignedOUKRAvg: null,
            };
        }

        if (bucket.missingKr > 0) {
            return {
                mkbCode: bucket.sourceCode,
                oukr: null,
                oukrStatus: "missing-kr",
                oukrCoverage: coverage,
                assignedOUKRAvg: null,
            };
        }

        return {
            mkbCode: bucket.sourceCode,
            oukr: null,
            oukrStatus: "error",
            oukrCoverage: coverage,
            assignedOUKRAvg: null,
        };
    });
}
