"use client";

import { useFilters } from "@/context/FiltersContext";
import { dataGateway } from "@/lib/dataGateway";
import { useState } from "react";
import {
    isPeriodFullyInsideCoverage,
    isPeriodFullyOutsideCoverage,
    localDateToCalendarDay,
    parseCalendarDay,
    type CalendarPeriod,
} from "@/utils/calendarDate";

type Props = {
    /** When true, show the empty-list copy used on appointments. */
    empty?: boolean;
    className?: string;
};

function formatPeriodRu(iso: string): string {
    const parts = parseCalendarDay(iso);
    if (!parts) return iso;
    return `${String(parts.day).padStart(2, "0")}.${String(parts.month).padStart(2, "0")}.${parts.year}`;
}

function formatCoverageRu(coverage: CalendarPeriod): string {
    return `${formatPeriodRu(coverage.from)} — ${formatPeriodRu(coverage.to)}`;
}

/**
 * Amber hint about Excel coverage vs the selected calendar range.
 * Hidden when the selected period is fully inside coverage (no empty spacer).
 * Period comes from FiltersContext metadata — does not trigger a separate Excel load.
 */
export function ExcelDataPeriodHint({ empty = false, className }: Props) {
    const { excelDataPeriod, dateRange } = useFilters();
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());

    if (dataSource !== "excel" || !excelDataPeriod?.from || !excelDataPeriod?.to) {
        return null;
    }

    const coverage: CalendarPeriod = {
        from: excelDataPeriod.from,
        to: excelDataPeriod.to,
    };
    const coverageLabel = formatCoverageRu(coverage);

    if (empty) {
        return (
            <div
                className={
                    className ??
                    "mb-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
                }
            >
                В выбранном периоде нет приёмов. Период данных в выгрузке: {coverageLabel}.
            </div>
        );
    }

    const from = localDateToCalendarDay(dateRange?.from);
    const to = localDateToCalendarDay(dateRange?.to);
    if (!from || !to) {
        return null;
    }

    const selected: CalendarPeriod = { from, to };

    if (isPeriodFullyInsideCoverage(selected, coverage)) {
        return null;
    }

    const message = isPeriodFullyOutsideCoverage(selected, coverage)
        ? `Нет данных за выбранный период. Период данных в выгрузке: ${coverageLabel}.`
        : `Выбранный период частично выходит за диапазон выгрузки (${coverageLabel}). Данные за его пределами отсутствуют.`;

    return (
        <div
            className={
                className ??
                "mb-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            }
        >
            {message}
        </div>
    );
}
