/**
 * Arithmetic mean of numeric samples.
 * Each sample has equal weight — do not use sum(numerator)/sum(denominator).
 *
 * @param {Iterable<number>} values
 * @returns {number | null} null when there are no finite values
 */
export function arithmeticMean(values) {
    let sum = 0;
    let count = 0;

    for (const value of values) {
        if (!Number.isFinite(value)) continue;
        sum += value;
        count += 1;
    }

    if (count === 0) {
        return null;
    }

    return sum / count;
}
