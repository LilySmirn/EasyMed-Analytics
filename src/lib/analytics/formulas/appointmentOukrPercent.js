/**
 * Individual visit×MKB OUKR assignability percent.
 * Pure formula — no I/O, no aggregation.
 *
 * @param {number} matchedRequired
 * @param {number} oukr
 * @returns {number | null} null when oukr === 0 (visit excluded from average)
 */
export function computeAppointmentOukrPercent(matchedRequired, oukr) {
    const required = Number(oukr);
    if (!Number.isFinite(required) || required <= 0) {
        return null;
    }

    const matched = Number(matchedRequired);
    const safeMatched = Number.isFinite(matched) && matched > 0 ? matched : 0;
    const capped = Math.min(safeMatched, required);
    return (capped / required) * 100;
}
