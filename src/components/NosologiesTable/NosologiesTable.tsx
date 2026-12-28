"use client";

import React from "react";
import Link from "next/link";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TableRoot,
    tableColumnAlignClass,
} from "@/components/Table";
import { cx } from "@/lib/utils";
import { MissingDataValue } from "@/components/MissingDataValue";
import {
    AnalyticalMetricValue,
    type AnalyticalDisplayCoverage,
    type AnalyticalDisplayStatus,
} from "@/components/AnalyticalMetricValue";
import { getAnalyticalPercentColor, getPercentColor } from "@/utils/getPercentColor";
import {
    formatDisplayNumber,
    formatDisplayPercent,
} from "@/lib/analytics/formulas/formatDisplayPercent.js";
import { SortableHeader } from "@/components/SortableHeader";
import { useSortableData } from "@/components/useSortableData";
import { qualityColumns, financeColumns, ColumnConfig } from "./columns";
import { useMode } from "@/context/ModeContext";
import { TableLoadingRow } from "@/components/TableLoadingState";
export type NosologyOukrStatus = Exclude<
    AnalyticalDisplayStatus,
    null | undefined | "empty"
>;

export interface Nosology {
    id: string;
    name: string;

    appointments: number;
    primaryAppointments: number;
    repeatAppointments: number;
    appointmentsWithoutServices: number | null;

    oukr: number | null;
    /** Lifecycle of the OUKR cell; omit/undefined in mock mode. */
    oukrStatus?: NosologyOukrStatus | null;
    oukrCoverage?: AnalyticalDisplayCoverage | null;
    assignedOUKRAvg: number | null;
    servicesCompletedPercent: number | null;
    overKR: number | null;
    totalServicesAssigned: number | null;
    avgServicesPerVisit: number | null;

    revenue: string | number | null;
    revenueStatus?: NosologyOukrStatus | null;
    revenueCoverage?: AnalyticalDisplayCoverage | null;
    avgCheck: string | null;
    potentialRevenue: string | number | null;
    potentialRevenueStatus?: NosologyOukrStatus | null;
    potentialRevenueCoverage?: AnalyticalDisplayCoverage | null;
    lostOUKRRevenue: string | number | null;
    lostRevenueStatus?: NosologyOukrStatus | null;
    lostRevenueCoverage?: AnalyticalDisplayCoverage | null;
    lostOUKRPercent: number | null;
    patientRevenueLoss: string | null;
}

interface NosologiesTableProps {
    data: Nosology[];
    loading?: boolean;
}

const PERCENT_KEYS = new Set<keyof Nosology>([
    "servicesCompletedPercent",
    "assignedOUKRAvg",
    "lostOUKRPercent",
]);

export function NosologiesTable({ data, loading = false }: NosologiesTableProps) {
    const { mode } = useMode();
    const useFinance = mode === "finance";

    const columns: ColumnConfig[] = (useFinance ? financeColumns : qualityColumns).filter(
        (col) => !col.hidden
    );

    // «Не выполнено пациентами» is temporarily shown as a dash, so it must not affect sorting.
    const rows = React.useMemo(
        () =>
            data.some((row) => row.patientRevenueLoss != null)
                ? data.map((row) => ({ ...row, patientRevenueLoss: null }))
                : data,
        [data]
    );

    const { items, requestSort, sortConfig } = useSortableData<Nosology>(
        rows,
        "nosologiesSorting"
    );

    const getCellPercentValue = (col: ColumnConfig, item: Nosology): number | null => {
        const value = item[col.key];
        return typeof value === "number" ? value : null;
    };

    const formatCellValue = (col: ColumnConfig, item: Nosology): React.ReactNode => {
        if (col.key === "oukr") {
            return (
                <AnalyticalMetricValue
                    value={item.oukr}
                    status={item.oukrStatus}
                    coverage={item.oukrCoverage}
                    kind="count"
                />
            );
        }

        if (col.key === "assignedOUKRAvg") {
            return (
                <AnalyticalMetricValue
                    value={item.assignedOUKRAvg}
                    status={item.oukrStatus}
                    coverage={item.oukrCoverage}
                    kind="percent"
                />
            );
        }

        if (col.key === "overKR") {
            return (
                <AnalyticalMetricValue
                    value={item.overKR}
                    status={item.oukrStatus}
                    coverage={item.oukrCoverage}
                    kind="count"
                    pendingLabel="Расчёт назначений сверх КР…"
                    subject="Назначено сверх КР"
                />
            );
        }

        if (col.key === "patientRevenueLoss") {
            return <MissingDataValue />;
        }

        if (col.key === "lostOUKRRevenue" || col.key === "potentialRevenue") {
            const isLost = col.key === "lostOUKRRevenue";
            const status = isLost ? item.lostRevenueStatus : item.potentialRevenueStatus;
            const money = item[col.key];
            if (status || item.oukrStatus) {
                return (
                    <AnalyticalMetricValue
                        value={typeof money === "number" ? money : null}
                        status={status ?? item.oukrStatus}
                        coverage={
                            (isLost ? item.lostRevenueCoverage : item.potentialRevenueCoverage) ??
                            item.oukrCoverage
                        }
                        kind="money"
                        pendingLabel={
                            isLost
                                ? "Расчёт недореализованных ОУКР…"
                                : "Расчёт потенциальной выручки…"
                        }
                        subject={col.label}
                    />
                );
            }
        }

        const value = item[col.key];

        if (value == null || value === "") {
            return <MissingDataValue />;
        }

        if (typeof value === "object") {
            return <MissingDataValue />;
        }

        if (PERCENT_KEYS.has(col.key) && typeof value === "number") {
            return formatDisplayPercent(value);
        }

        if (typeof value === "number") {
            return formatDisplayNumber(value);
        }

        return value;
    };

    const formatThousands = (value: number) =>
        value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

    return (
        <TableRoot stickyHeader>
            <Table columns={columns}>
                <TableHead>
                    <TableRow>
                        {columns.map((col) => (
                            <TableCell key={col.key as string} className={tableColumnAlignClass(col.align)}>
                                <SortableHeader
                                    label={col.label}
                                    columnKey={col.key}
                                    sortConfig={sortConfig}
                                    onSort={requestSort}
                                    title={col.title}
                                />
                            </TableCell>
                        ))}
                    </TableRow>
                </TableHead>

                <TableBody>
                    {loading ? (
                        <TableLoadingRow colSpan={columns.length} />
                    ) : items.length === 0 ? (
                        <TableRow>
                            <TableCell
                                colSpan={columns.length}
                                className="text-center text-gray-500 py-8"
                            >
                                Нет данных по выбранным фильтрам
                            </TableCell>
                        </TableRow>
                    ) : (
                        items.map((item, index) => (
                            <TableRow
                                key={item.id}
                                className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}
                            >
                                {columns.map((col) => {
                                    const percentValue = getCellPercentValue(col, item);
                                    const colorClass =
                                        col.key === "assignedOUKRAvg"
                                            ? col.color
                                                ? getAnalyticalPercentColor(item.assignedOUKRAvg, {
                                                      status: item.oukrStatus,
                                                      coverage: item.oukrCoverage,
                                                  })
                                                : undefined
                                            : col.color && percentValue != null
                                              ? getPercentColor(
                                                    percentValue,
                                                    col.color === "reverse" ? "reverse" : undefined
                                                )
                                              : undefined;

                                    return (
                                        <TableCell
                                            key={col.key as string}
                                            className={cx(tableColumnAlignClass(col.align), colorClass)}
                                        >
                                            {col.link ? (
                                                <Link
                                                    href={{
                                                        pathname: `/nosologies/${encodeURIComponent(item.id)}`,
                                                        query: { name: item.name },
                                                    }}
                                                    className="text-blue-600 hover:underline"
                                                >
                                                    {formatCellValue(col, item)}
                                                </Link>
                                            ) : col.key === "totalServicesAssigned" &&
                                              typeof item.totalServicesAssigned === "number" ? (
                                                formatThousands(item.totalServicesAssigned)
                                            ) : (
                                                formatCellValue(col, item)
                                            )}
                                        </TableCell>
                                    );
                                })}
                            </TableRow>
                        ))
                    )}
                </TableBody>
            </Table>
        </TableRoot>
    );
}
