/**
 * Sum of finite numeric samples. Null / non-finite values are skipped.
 *
 * @param {Iterable<number | null | undefined>} values
 * @returns {number | null} null when there are no finite values
 */
export function sum(values) {
    let total = 0;
    let count = 0;

    for (const value of values) {
        if (!Number.isFinite(value)) continue;
        total += value;
        count += 1;
    }

    if (count === 0) {
        return null;
    }

    return total;
}
