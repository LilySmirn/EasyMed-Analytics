/**
 * Round a numeric indicator for display: max 1 fraction digit, no trailing zeros.
 * Uses a Russian decimal comma. Examples: 1,4; 12,5; 0; 683.
 *
 * @param {number} value
 * @returns {string}
 */
export function formatDisplayNumber(value) {
    if (!Number.isFinite(value)) {
        return "—";
    }

    const rounded = Math.round(value * 10) / 10;
    if (Number.isInteger(rounded) || Object.is(rounded, -0)) {
        return String(rounded === 0 ? 0 : rounded);
    }

    return rounded.toFixed(1).replace(".", ",");
}

/**
 * Round a percent for display: max 1 fraction digit, no trailing zeros.
 * Uses a Russian decimal comma and a trailing %. Examples: 75%, 56,3%, 1,4%, 0%.
 *
 * @param {number} value
 * @returns {string}
 */
export function formatDisplayPercent(value) {
    if (!Number.isFinite(value)) {
        return "—";
    }

    return `${formatDisplayNumber(value)}%`;
}

/**
 * @param {number} value
 * @returns {number}
 */
export function roundDisplayPercent(value) {
    return Math.round(value * 10) / 10;
}
