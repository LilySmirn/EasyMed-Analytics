/**
 * Inclusive local-day timestamp from YYYY-MM-DD.
 * Shared by selection — independent of Excel helpers.
 *
 * @param {string | null | undefined} value
 * @returns {number | undefined}
 */
export function toLocalDayTime(value) {
    if (!value) return undefined;

    const [year, month, day] = String(value)
        .split("-")
        .map((item) => Number(item));
    if (!year || !month || !day) return undefined;

    return new Date(year, month - 1, day).getTime();
}

/**
 * @param {string | null | undefined} dateIso
 * @param {string | null | undefined} dateFrom
 * @param {string | null | undefined} dateTo
 * @returns {boolean}
 */
export function matchesInclusiveDateRange(dateIso, dateFrom, dateTo) {
    const fromTime = toLocalDayTime(dateFrom);
    const toTime = toLocalDayTime(dateTo);
    if (fromTime === undefined && toTime === undefined) {
        return true;
    }

    const visitTime = toLocalDayTime(dateIso);
    if (visitTime === undefined) return false;
    if (fromTime !== undefined && visitTime < fromTime) return false;
    if (toTime !== undefined && visitTime > toTime) return false;
    return true;
}
