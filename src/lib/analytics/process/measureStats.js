/**
 * Derive required-diagnostics counts from domain measures.
 * Shared by visit×MKB and visit-level rollups.
 *
 * @param {import("./types.ts").ProcessedMeasure[]} measures
 * @returns {{ oukr: number, matchedRequired: number }}
 */
export function computeRequiredMeasureStats(measures) {
    const required = (measures ?? []).filter(
        (measure) => measure.section === "required-diagnostics"
    );

    let matchedRequired = 0;
    for (const measure of required) {
        if (measure.matchedVisitServiceId) {
            matchedRequired += 1;
        }
    }

    return {
        oukr: required.length,
        matchedRequired,
    };
}
