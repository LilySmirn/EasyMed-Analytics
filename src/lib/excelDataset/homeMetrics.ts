import { getDataPeriodFromDataset, getExcelDataset } from "@/lib/excelDataset/cache";
import { toLocalDayTime } from "@/lib/excelDataset/format";
import {
    matchesSpecialty,
    matchesVisitType,
    parseListParam,
    resolveOrganizationKeysFromBranch,
} from "@/lib/excelDataset/filterUtils";
import {
    MISSING_DATA_HINT,
    type ExcelVisit,
    type OrganizationKey,
} from "@/lib/excelDataset/types";
import { isPeriodFullyInsideCoverage } from "@/utils/calendarDate";

export type HomeMetricsQuery = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
};

export type HomeMetricTotals = {
    visits: number;
    primaryVisits: number;
    repeatedVisits: number;
    /** Sum of visit.totalPrice (null treated as 0). */
    revenue: number;
    /** revenue / visits; null when there are no visits. */
    averageCheck: number | null;
};

export type HomeMetricsByOrganization = HomeMetricTotals & {
    organizationKey: OrganizationKey;
};

export type HomeLflUnavailableReason =
    | "missing_current_period"
    | "comparison_outside_coverage"
    | "previous_value_zero_or_missing";

export type HomeLflMetric = {
    available: boolean;
    percent: number | null;
    currentValue: number | null;
    previousValue: number | null;
    absoluteChange: number | null;
    currentPeriod: { from: string; to: string } | null;
    previousPeriod: { from: string; to: string } | null;
    reason: HomeLflUnavailableReason | null;
    reasonText: string | null;
};

export type HomeLflByCard = {
    Приёмы: HomeLflMetric;
    "Ср.чек приема": HomeLflMetric;
    Выручка: HomeLflMetric;
    "Повторные приёмы": HomeLflMetric;
};

export type ExcelHomeMetricsResult = {
    totals: HomeMetricTotals;
    previousTotals: HomeMetricTotals | null;
    currentPeriod: { from: string; to: string } | null;
    previousPeriod: { from: string; to: string } | null;
    lfl: HomeLflByCard;
    byOrganization: HomeMetricsByOrganization[];
    availableCardTitles: string[];
    unavailableCardTitles: string[];
    descriptions: Record<string, string>;
};

export const HOME_AVAILABLE_CARD_TITLES = [
    "Приёмы",
    "Ср.чек приема",
    "Выручка",
    "Повторные приёмы",
] as const;

export const HOME_UNAVAILABLE_CARD_TITLES = [
    "Соблюдение ОУКР",
    "Выполняемость",
    "Ср. назначаемость на прием",
    "Потерянная выручка",
    "Потенциальная выручка",
] as const;

const HOME_DESCRIPTIONS: Record<string, string> = {
    Приёмы: "Количество проведённых приёмов за выбранный период.",
    "Ср.чек приема": "Средний чек приёма за выбранный период.",
    Выручка:
        "Суммарная стоимость посещений из выгрузки (visit.totalPrice), а не подтверждённые платежи.",
    "Повторные приёмы": "Количество повторных приёмов за выбранный период.",
    "Соблюдение ОУКР": MISSING_DATA_HINT,
    Выполняемость: MISSING_DATA_HINT,
    "Ср. назначаемость на прием": MISSING_DATA_HINT,
    "Потерянная выручка": MISSING_DATA_HINT,
    "Потенциальная выручка": MISSING_DATA_HINT,
};

function isRepeatedVisit(type: string): boolean {
    return type === "repeated" || type === "repeat";
}

function visitPrice(visit: ExcelVisit): number {
    return visit.totalPrice != null && Number.isFinite(visit.totalPrice) ? visit.totalPrice : 0;
}

function aggregateVisits(visits: ExcelVisit[]): HomeMetricTotals {
    let primaryVisits = 0;
    let repeatedVisits = 0;
    let revenue = 0;

    for (const visit of visits) {
        revenue += visitPrice(visit);
        if (visit.type === "primary") {
            primaryVisits += 1;
        } else if (isRepeatedVisit(visit.type)) {
            repeatedVisits += 1;
        }
    }

    const visitsCount = visits.length;

    return {
        visits: visitsCount,
        primaryVisits,
        repeatedVisits,
        revenue,
        averageCheck: visitsCount > 0 ? revenue / visitsCount : null,
    };
}

type IsoParts = { year: number; month: number; day: number };

function parseIsoDateParts(value: string | null | undefined): IsoParts | null {
    if (!value) return null;
    const [year, month, day] = value.split("-").map((item) => Number(item));
    if (!year || !month || !day) return null;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { year, month, day };
}

function formatIsoDate(parts: IsoParts): string {
    return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
    return new Date(year, month, 0).getDate();
}

function shiftCalendarMonthBack(parts: IsoParts): IsoParts {
    let year = parts.year;
    let month = parts.month - 1;
    if (month < 1) {
        month = 12;
        year -= 1;
    }
    const day = Math.min(parts.day, daysInMonth(year, month));
    return { year, month, day };
}

/** True when [from, to] is exactly one full calendar month. */
export function isFullCalendarMonth(fromIso: string, toIso: string): boolean {
    const from = parseIsoDateParts(fromIso);
    const to = parseIsoDateParts(toIso);
    if (!from || !to) return false;
    if (from.year !== to.year || from.month !== to.month) return false;
    if (from.day !== 1) return false;
    return to.day === daysInMonth(to.year, to.month);
}

/**
 * Previous comparable period:
 * - full calendar month → full previous calendar month;
 * - otherwise → shift both bounds back one calendar month (clamp day to month length).
 */
export function getPreviousComparablePeriod(
    fromIso: string,
    toIso: string
): { from: string; to: string } {
    if (isFullCalendarMonth(fromIso, toIso)) {
        const from = parseIsoDateParts(fromIso)!;
        const previousMonth = shiftCalendarMonthBack({ ...from, day: 1 });
        const lastDay = daysInMonth(previousMonth.year, previousMonth.month);
        return {
            from: formatIsoDate(previousMonth),
            to: formatIsoDate({ ...previousMonth, day: lastDay }),
        };
    }

    const from = parseIsoDateParts(fromIso)!;
    const to = parseIsoDateParts(toIso)!;
    return {
        from: formatIsoDate(shiftCalendarMonthBack(from)),
        to: formatIsoDate(shiftCalendarMonthBack(to)),
    };
}

function resolveQueryPeriod(
    query: HomeMetricsQuery
): { from: string; to: string } | null {
    const from = query.dateFrom || query.from;
    const to = query.dateTo || query.to;
    if (!from || !to) return null;
    if (!parseIsoDateParts(from) || !parseIsoDateParts(to)) return null;
    return { from, to };
}

function calcLflPercent(currentValue: number, previousValue: number): number | null {
    if (!Number.isFinite(currentValue) || !Number.isFinite(previousValue)) {
        return null;
    }
    if (previousValue === 0) {
        return null;
    }
    const percent = ((currentValue - previousValue) / previousValue) * 100;
    if (!Number.isFinite(percent)) {
        return null;
    }
    return percent;
}

function buildUnavailableLfl(
    reason: HomeLflUnavailableReason,
    reasonText: string,
    currentPeriod: { from: string; to: string } | null = null,
    previousPeriod: { from: string; to: string } | null = null,
    currentValue: number | null = null,
    previousValue: number | null = null
): HomeLflMetric {
    return {
        available: false,
        percent: null,
        currentValue,
        previousValue,
        absoluteChange: null,
        currentPeriod,
        previousPeriod,
        reason,
        reasonText,
    };
}

function buildLflMetric(
    currentValue: number | null,
    previousValue: number | null,
    currentPeriod: { from: string; to: string },
    previousPeriod: { from: string; to: string }
): HomeLflMetric {
    if (currentValue == null || !Number.isFinite(currentValue)) {
        return buildUnavailableLfl(
            "previous_value_zero_or_missing",
            "Текущее значение показателя отсутствует.",
            currentPeriod,
            previousPeriod,
            currentValue,
            previousValue
        );
    }

    if (previousValue == null || !Number.isFinite(previousValue) || previousValue === 0) {
        return buildUnavailableLfl(
            "previous_value_zero_or_missing",
            previousValue === 0
                ? "Предыдущее значение равно нулю — процент LFL не рассчитывается."
                : "Предыдущее значение показателя отсутствует — процент LFL не рассчитывается.",
            currentPeriod,
            previousPeriod,
            currentValue,
            previousValue
        );
    }

    const percent = calcLflPercent(currentValue, previousValue);
    if (percent == null) {
        return buildUnavailableLfl(
            "previous_value_zero_or_missing",
            "Не удалось рассчитать LFL по доступным значениям.",
            currentPeriod,
            previousPeriod,
            currentValue,
            previousValue
        );
    }

    return {
        available: true,
        percent,
        currentValue,
        previousValue,
        absoluteChange: currentValue - previousValue,
        currentPeriod,
        previousPeriod,
        reason: null,
        reasonText: null,
    };
}

function buildLflByCard(
    current: HomeMetricTotals,
    previous: HomeMetricTotals | null,
    currentPeriod: { from: string; to: string } | null,
    previousPeriod: { from: string; to: string } | null,
    unavailable: HomeLflMetric
): HomeLflByCard {
    if (!currentPeriod || !previousPeriod || !previous) {
        return {
            Приёмы: unavailable,
            "Ср.чек приема": unavailable,
            Выручка: unavailable,
            "Повторные приёмы": unavailable,
        };
    }

    return {
        Приёмы: buildLflMetric(current.visits, previous.visits, currentPeriod, previousPeriod),
        "Ср.чек приема": buildLflMetric(
            current.averageCheck,
            previous.averageCheck,
            currentPeriod,
            previousPeriod
        ),
        Выручка: buildLflMetric(current.revenue, previous.revenue, currentPeriod, previousPeriod),
        "Повторные приёмы": buildLflMetric(
            current.repeatedVisits,
            previous.repeatedVisits,
            currentPeriod,
            previousPeriod
        ),
    };
}

/**
 * Filters analytical visits with the same TopFilters rules as appointments/employees.
 * Aggregation is visit-scoped (one row per visit) — diagnoses/services cannot double-count.
 */
export function filterVisitsForHomeMetrics(
    visits: ExcelVisit[],
    employeesById: Map<string, { position: string }>,
    query: HomeMetricsQuery
): ExcelVisit[] {
    const from = query.dateFrom || query.from;
    const to = query.dateTo || query.to;
    const fromTime = toLocalDayTime(from);
    const toTime = toLocalDayTime(to);
    const doctorIds = new Set(parseListParam(query.doctor));
    const organizationKeys = resolveOrganizationKeysFromBranch(query.branch);
    const allowedOrgs = organizationKeys ? new Set(organizationKeys) : null;

    return visits.filter((visit) => {
        if (allowedOrgs && !allowedOrgs.has(visit.organizationKey)) {
            return false;
        }

        if (doctorIds.size > 0 && !doctorIds.has(visit.employeeId)) {
            return false;
        }

        if (!matchesVisitType(visit.type, query.type)) {
            return false;
        }

        if (fromTime !== undefined || toTime !== undefined) {
            const visitTime = toLocalDayTime(visit.dateIso);
            if (visitTime === undefined) return false;
            if (fromTime !== undefined && visitTime < fromTime) return false;
            if (toTime !== undefined && visitTime > toTime) return false;
        }

        const employee = employeesById.get(visit.employeeId);
        if (!matchesSpecialty(employee?.position, query.specialty)) {
            return false;
        }

        return true;
    });
}

export async function queryExcelHomeMetrics(
    query: HomeMetricsQuery = {}
): Promise<ExcelHomeMetricsResult> {
    const dataset = await getExcelDataset();
    const dataPeriod = getDataPeriodFromDataset(dataset);
    const coverage =
        dataPeriod.from && dataPeriod.to
            ? { from: dataPeriod.from, to: dataPeriod.to }
            : null;

    const byOrganization: HomeMetricsByOrganization[] = dataset.organizations.map((org) => {
        const filtered = filterVisitsForHomeMetrics(org.visits, dataset.employeesById, query);
        return {
            organizationKey: org.organizationKey,
            ...aggregateVisits(filtered),
        };
    });

    const allFiltered = filterVisitsForHomeMetrics(
        dataset.organizations.flatMap((org) => org.visits),
        dataset.employeesById,
        query
    );
    const totals = aggregateVisits(allFiltered);

    const currentPeriod = resolveQueryPeriod(query);
    let previousPeriod: { from: string; to: string } | null = null;
    let previousTotals: HomeMetricTotals | null = null;
    let lflUnavailable: HomeLflMetric = buildUnavailableLfl(
        "missing_current_period",
        "Не задан текущий период для расчёта LFL."
    );

    if (currentPeriod) {
        previousPeriod = getPreviousComparablePeriod(currentPeriod.from, currentPeriod.to);

        if (!coverage || !isPeriodFullyInsideCoverage(previousPeriod, coverage)) {
            const coverageLabel = coverage
                ? `${coverage.from}–${coverage.to}`
                : "не определён";
            lflUnavailable = buildUnavailableLfl(
                "comparison_outside_coverage",
                `Период сравнения ${previousPeriod.from}–${previousPeriod.to} выходит за границы доступных данных (${coverageLabel}).`,
                currentPeriod,
                previousPeriod
            );
        } else {
            const previousFiltered = filterVisitsForHomeMetrics(
                dataset.organizations.flatMap((org) => org.visits),
                dataset.employeesById,
                {
                    ...query,
                    dateFrom: previousPeriod.from,
                    dateTo: previousPeriod.to,
                    from: previousPeriod.from,
                    to: previousPeriod.to,
                }
            );
            previousTotals = aggregateVisits(previousFiltered);
            lflUnavailable = buildUnavailableLfl(
                "previous_value_zero_or_missing",
                "Предыдущее значение показателя отсутствует или равно нулю.",
                currentPeriod,
                previousPeriod
            );
        }
    }

    const lfl =
        previousTotals && currentPeriod && previousPeriod
            ? buildLflByCard(totals, previousTotals, currentPeriod, previousPeriod, lflUnavailable)
            : buildLflByCard(totals, null, currentPeriod, previousPeriod, lflUnavailable);

    return {
        totals,
        previousTotals,
        currentPeriod,
        previousPeriod,
        lfl,
        byOrganization,
        availableCardTitles: [...HOME_AVAILABLE_CARD_TITLES],
        unavailableCardTitles: [...HOME_UNAVAILABLE_CARD_TITLES],
        descriptions: HOME_DESCRIPTIONS,
    };
}
