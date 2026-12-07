/**
 * Round a percent for display: max 2 fraction digits, no trailing zeros.
 * Uses a Russian decimal comma. Examples: 75%, 56,25%, 0%, 100%.
 *
 * @param {number} value
 * @returns {string}
 */
export function formatDisplayPercent(value) {
    if (!Number.isFinite(value)) {
        return "—";
    }

    const rounded = Math.round(value * 100) / 100;
    const absolute = rounded
        .toFixed(2)
        .replace(/\.?0+$/, "")
        .replace(".", ",");

    return `${absolute}%`;
}

/**
 * @param {number} value
 * @returns {number}
 */
export function roundDisplayPercent(value) {
    return Math.round(value * 100) / 100;
}
