import { resolveOrganizationKeysFromBranch, selectAnalyticalVisits } from "@/lib/analytics/filters";
import {
    computeVisitCountGroups,
    readSelectionVisitCount,
} from "@/lib/analytics/service/visitCountEnrichment";
import { getDataPeriodFromDataset, getExcelDataset } from "@/lib/excelDataset/cache";
import { mapExcelVisitsToFilterable } from "@/lib/excelDataset/mapFilterableVisits";
import {
    MISSING_DATA_HINT,
    ORGANIZATION_META,
    type ExcelDataset,
    type ExcelVisit,
    type OrganizationKey,
} from "@/lib/excelDataset/types";
import { isPeriodFullyInsideCoverage } from "@/utils/calendarDate";
import { LOST_REVENUE_HINT } from "@/lib/analytics/formulas/lostRevenue.js";
import {
    computeAssignmentMetricGroups,
    readAssignmentFields,
} from "@/lib/analytics/service/assignmentEnrichment";

export type HomeMetricsQuery = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
    nosology?: string | null;
    mkb?: string | null;
    mkbCode?: string | null;
};

function visitCountFilter(query: HomeMetricsQuery) {
    return {
        branch: query.branch,
        specialty: query.specialty,
        type: query.type,
        doctor: query.doctor,
        dateFrom: query.dateFrom ?? query.from,
        dateTo: query.dateTo ?? query.to,
        from: query.from,
        to: query.to,
        nosology: query.nosology,
        mkb: query.mkb,
        mkbCode: query.mkbCode,
    };
}

async function queryHomeVisitCount(query: HomeMetricsQuery): Promise<number> {
    const groups = await computeVisitCountGroups({
        filter: visitCountFilter(query),
        groupBy: "none",
        grain: "visit",
    });
    return readSelectionVisitCount(groups);
}

async function queryHomeAvgAssignmentsPerVisit(
    query: HomeMetricsQuery
): Promise<number | null> {
    const groups = await computeAssignmentMetricGroups({
        filter: visitCountFilter(query),
        groupBy: "none",
        grain: "visit",
    });
    return readAssignmentFields(groups[0] ?? null).avgAssignmentsPerVisit;
}

function applyVisitCount(totals: HomeMetricTotals, visitCount: number): HomeMetricTotals {
    return {
        ...totals,
        visits: visitCount,
        averageCheck: visitCount > 0 ? totals.revenue / visitCount : null,
    };
}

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
    "Потерянная выручка"?: HomeLflMetric;
    "Ср. назначаемость на прием"?: HomeLflMetric;
};

export type ExcelHomeMetricsResult = {
    totals: HomeMetricTotals;
    previousTotals: HomeMetricTotals | null;
    avgAssignmentsPerVisit: number | null;
    previousAvgAssignmentsPerVisit: number | null;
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
    /**
     * Progressive: fact value is filled by the shared analytics chunk
     * (sum of visit-level actual KR revenue from known catalog prices).
     */
    "Выручка",
    "Повторные приёмы",
    /**
     * Progressive: base /api/metrics marks the card available; fact value is filled
     * by shared analytics chunk (mean of individual visit assignability).
     */
    "Соблюдение ОУКР",
    /**
     * Progressive: fact value is filled by the shared analytics chunk
     * (sum of visit-level lost revenue from known catalog prices).
     */
    "Потерянная выручка",
    /**
     * Progressive: fact value is filled by the shared analytics chunk
     * (sum of visit-level potential KR revenue from known catalog prices).
     */
    "Потенциальная выручка",
    /**
     * Existing visit-level assignment metric: arithmetic mean of registered
     * assignment counts per visit (visits without assignments contribute 0).
     */
    "Ср. назначаемость на прием",
] as const;

export const HOME_UNAVAILABLE_CARD_TITLES = ["Выполняемость"] as const;

const HOME_DESCRIPTIONS: Record<string, string> = {
    Приёмы: "Количество проведённых приёмов за выбранный период.",
    "Ср.чек приема": "Средний чек приёма за выбранный период.",
    Выручка:
        "Стоимость назначенных обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены",
    "Повторные приёмы": "Количество повторных приёмов за выбранный период.",
    "Соблюдение ОУКР":
        "Средняя назначаемость ОУКР по индивидуальным приёмам целиком (не отношение сумм).",
    Выполняемость: MISSING_DATA_HINT,
    "Ср. назначаемость на прием":
        "Среднее количество зарегистрированных назначений на один приём. Приёмы без назначений учитываются как 0.",
    "Потерянная выручка": LOST_REVENUE_HINT,
    "Потенциальная выручка":
        "Стоимость всех обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены",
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

    return {
        visits: 0,
        primaryVisits,
        repeatedVisits,
        revenue,
        averageCheck: null,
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
        // Card "Выручка" is actual KR revenue, not visit.totalPrice — LFL is filled
        // on the client from the same actualRevenue metric for both periods.
        Выручка: unavailable,
        "Повторные приёмы": buildLflMetric(
            current.repeatedVisits,
            previous.repeatedVisits,
            currentPeriod,
            previousPeriod
        ),
    };
}

/**
 * Filters analytical visits with the shared analytics/filters selector.
 * Includes specialty and MKB codes so home metrics use the same membership as other pages.
 */
export function filterVisitsForHomeMetrics(
    visits: ExcelVisit[],
    dataset: ExcelDataset,
    query: HomeMetricsQuery
): ExcelVisit[] {
    return selectAnalyticalVisits(mapExcelVisitsToFilterable(dataset, visits), query).visits;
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

    const selectedOrganizationKeys = resolveOrganizationKeysFromBranch(query.branch);
    const byOrganization: HomeMetricsByOrganization[] = [];

    for (const org of dataset.organizations) {
        const filtered = filterVisitsForHomeMetrics(org.visits, dataset, query);
        const orgAllowed =
            !selectedOrganizationKeys ||
            selectedOrganizationKeys.includes(org.organizationKey);
        const visitCount = orgAllowed
            ? await queryHomeVisitCount({
                  ...query,
                  branch: ORGANIZATION_META[org.organizationKey].branchValue,
              })
            : 0;
        byOrganization.push({
            organizationKey: org.organizationKey,
            ...applyVisitCount(aggregateVisits(filtered), visitCount),
        });
    }

    const allFiltered = filterVisitsForHomeMetrics(
        dataset.organizations.flatMap((org) => org.visits),
        dataset,
        query
    );
    const totals = applyVisitCount(
        aggregateVisits(allFiltered),
        await queryHomeVisitCount(query)
    );
    const avgAssignmentsPerVisit = await queryHomeAvgAssignmentsPerVisit(query);

    const currentPeriod = resolveQueryPeriod(query);
    let previousPeriod: { from: string; to: string } | null = null;
    let previousTotals: HomeMetricTotals | null = null;
    let previousAvgAssignmentsPerVisit: number | null = null;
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
            const previousQuery = {
                ...query,
                dateFrom: previousPeriod.from,
                dateTo: previousPeriod.to,
                from: previousPeriod.from,
                to: previousPeriod.to,
            };
            const previousFiltered = filterVisitsForHomeMetrics(
                dataset.organizations.flatMap((org) => org.visits),
                dataset,
                previousQuery
            );
            previousTotals = applyVisitCount(
                aggregateVisits(previousFiltered),
                await queryHomeVisitCount(previousQuery)
            );
            previousAvgAssignmentsPerVisit =
                await queryHomeAvgAssignmentsPerVisit(previousQuery);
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

    if (previousTotals && currentPeriod && previousPeriod) {
        lfl["Ср. назначаемость на прием"] = buildLflMetric(
            avgAssignmentsPerVisit,
            previousAvgAssignmentsPerVisit,
            currentPeriod,
            previousPeriod
        );
    } else {
        lfl["Ср. назначаемость на прием"] = lflUnavailable;
    }

    return {
        totals,
        previousTotals,
        avgAssignmentsPerVisit,
        previousAvgAssignmentsPerVisit,
        currentPeriod,
        previousPeriod,
        lfl,
        byOrganization,
        availableCardTitles: [...HOME_AVAILABLE_CARD_TITLES],
        unavailableCardTitles: [...HOME_UNAVAILABLE_CARD_TITLES],
        descriptions: HOME_DESCRIPTIONS,
    };
}
