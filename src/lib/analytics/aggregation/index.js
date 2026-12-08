export { arithmeticMean } from "./arithmeticMean.js";
export { sum } from "./sum.js";
export { count, countUnique } from "./count.js";

/**
 * Ratio of two aggregated totals: numeratorSum / denominatorSum.
 * Returns null when denominator is missing / non-positive.
 *
 * @param {number | null | undefined} numerator
 * @param {number | null | undefined} denominator
 * @returns {number | null}
 */
export function ratioOfSums(numerator, denominator) {
    const den = Number(denominator);
    if (!Number.isFinite(den) || den <= 0) return null;
    const num = Number(numerator);
    if (!Number.isFinite(num)) return null;
    return num / den;
}

/**
 * Convert a ratio (0..1) or already-percent value to percent.
 * @param {number | null | undefined} value
 * @param {{ alreadyPercent?: boolean }} [options]
 * @returns {number | null}
 */
export function asPercent(value, options = {}) {
    if (!Number.isFinite(value)) return null;
    return options.alreadyPercent ? value : value * 100;
}
