/** Local calendar-date helpers (YYYY-MM-DD). Avoid UTC / toISOString shifts. */

export type CalendarDay = { year: number; month: number; day: number };

export type CalendarPeriod = { from: string; to: string };

const DAY_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})/;

export function daysInMonth(year: number, month: number): number {
    return new Date(year, month, 0).getDate();
}

export function parseCalendarDay(value: string | null | undefined): CalendarDay | null {
    if (!value) return null;
    const match = value.trim().match(DAY_PREFIX_RE);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
    if (day > daysInMonth(year, month)) return null;

    return { year, month, day };
}

export function formatCalendarDay(parts: CalendarDay): string {
    return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** Local midnight Date for a calendar YYYY-MM-DD (or YYYY-MM-DD… prefix). */
export function calendarDayToLocalDate(value: string | null | undefined): Date | undefined {
    const parts = parseCalendarDay(value);
    if (!parts) return undefined;
    return new Date(parts.year, parts.month - 1, parts.day);
}

export function localDateToCalendarDay(date: Date | undefined): string | null {
    if (!date || Number.isNaN(date.getTime())) return null;
    return formatCalendarDay({
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
    });
}

function compareCalendarDays(left: CalendarDay, right: CalendarDay): number {
    if (left.year !== right.year) return left.year - right.year;
    if (left.month !== right.month) return left.month - right.month;
    return left.day - right.day;
}

function shiftMonth(parts: CalendarDay, delta: number): CalendarDay {
    const index = parts.year * 12 + (parts.month - 1) + delta;
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    const day = Math.min(parts.day, daysInMonth(year, month));
    return { year, month, day };
}

/**
 * Last full calendar month fully inside [coverageFrom, coverageTo].
 * If coverage ends on the last day of a month, that month is preferred.
 */
export function getLastFullCalendarMonthInCoverage(
    coverageFrom: string,
    coverageTo: string
): CalendarPeriod | null {
    const from = parseCalendarDay(coverageFrom);
    const to = parseCalendarDay(coverageTo);
    if (!from || !to) return null;
    if (compareCalendarDays(from, to) > 0) return null;

    let year = to.year;
    let month = to.month;
    if (to.day < daysInMonth(to.year, to.month)) {
        const previous = shiftMonth({ year, month, day: 1 }, -1);
        year = previous.year;
        month = previous.month;
    }

    for (let guard = 0; guard < 24; guard += 1) {
        const monthStart: CalendarDay = { year, month, day: 1 };
        const monthEnd: CalendarDay = { year, month, day: daysInMonth(year, month) };

        if (
            compareCalendarDays(monthStart, from) >= 0 &&
            compareCalendarDays(monthEnd, to) <= 0
        ) {
            return {
                from: formatCalendarDay(monthStart),
                to: formatCalendarDay(monthEnd),
            };
        }

        const previous = shiftMonth(monthStart, -1);
        year = previous.year;
        month = previous.month;
    }

    return null;
}

/** True when [from, to] has no overlap with coverage (inclusive days). */
export function isPeriodFullyOutsideCoverage(
    period: CalendarPeriod,
    coverage: CalendarPeriod
): boolean {
    const periodFrom = parseCalendarDay(period.from);
    const periodTo = parseCalendarDay(period.to);
    const coverageFrom = parseCalendarDay(coverage.from);
    const coverageTo = parseCalendarDay(coverage.to);
    if (!periodFrom || !periodTo || !coverageFrom || !coverageTo) return false;

    return (
        compareCalendarDays(periodTo, coverageFrom) < 0 ||
        compareCalendarDays(periodFrom, coverageTo) > 0
    );
}

export function isPeriodFullyInsideCoverage(
    period: CalendarPeriod,
    coverage: CalendarPeriod
): boolean {
    const periodFrom = parseCalendarDay(period.from);
    const periodTo = parseCalendarDay(period.to);
    const coverageFrom = parseCalendarDay(coverage.from);
    const coverageTo = parseCalendarDay(coverage.to);
    if (!periodFrom || !periodTo || !coverageFrom || !coverageTo) return false;

    return (
        compareCalendarDays(periodFrom, coverageFrom) >= 0 &&
        compareCalendarDays(periodTo, coverageTo) <= 0
    );
}
