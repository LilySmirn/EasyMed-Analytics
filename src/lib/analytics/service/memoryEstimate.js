/**
 * Rough memory estimate helpers for process-cache sizing (no PHI logged).
 */

/**
 * Estimate bytes for N visit×MKB cache entries.
 * Empirically calibrated from slim ProcessedVisitMkb JSON (UTF-16 approx).
 *
 * @param {{
 *   visitMkbEntries?: number,
 *   visitEntries?: number,
 *   avgMeasuresPerMkb?: number,
 *   avgBytesPerMeasure?: number,
 *   baseBytesPerVisitMkb?: number,
 *   baseBytesPerVisit?: number,
 * }} input
 */
export function estimateProcessCacheMemory(input = {}) {
    const visitMkbEntries = input.visitMkbEntries ?? 30_000;
    const visitEntries = input.visitEntries ?? 20_378;
    const avgMeasures = input.avgMeasuresPerMkb ?? 12;
    const avgBytesPerMeasure = input.avgBytesPerMeasure ?? 450;
    const baseVisitMkb = input.baseBytesPerVisitMkb ?? 1_200;
    const baseVisit = input.baseBytesPerVisit ?? 2_000;

    const visitMkbBytes =
        visitMkbEntries * (baseVisitMkb + avgMeasures * avgBytesPerMeasure);
    // Visit entries store rolled measures + diagnosis list refs (measures duplicated).
    const visitBytes =
        visitEntries * (baseVisit + avgMeasures * 1.4 * avgBytesPerMeasure);

    return {
        visitMkbEntries,
        visitEntries,
        visitMkbBytes,
        visitBytes,
        totalBytes: visitMkbBytes + visitBytes,
        totalMiB: Number(((visitMkbBytes + visitBytes) / (1024 * 1024)).toFixed(1)),
        notes: [
            "Estimate assumes candidate.measures retained for rollup; scored[] stripped.",
            "Actual heap differs (V8 object overhead, shared strings).",
            "Soft caps: 40k visit×MKB / 25k visit entries with oldest eviction.",
        ],
    };
}
