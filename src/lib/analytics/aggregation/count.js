/**
 * Count finite numeric samples (or all items when predicate omitted).
 *
 * @param {Iterable<unknown>} values
 * @param {(value: unknown) => boolean} [predicate]
 * @returns {number}
 */
export function count(values, predicate) {
    let total = 0;
    for (const value of values) {
        if (predicate) {
            if (predicate(value)) total += 1;
        } else if (value != null) {
            total += 1;
        }
    }
    return total;
}

/**
 * Count unique values produced by keyFn.
 *
 * @template T
 * @param {Iterable<T>} values
 * @param {(value: T) => string | number | null | undefined} keyFn
 * @returns {number}
 */
export function countUnique(values, keyFn) {
    const seen = new Set();
    for (const value of values) {
        const key = keyFn(value);
        if (key == null || key === "") continue;
        seen.add(String(key));
    }
    return seen.size;
}
