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
export type SpecialtyOukrStatus = Exclude<
    AnalyticalDisplayStatus,
    null | undefined | "empty"
>;

export interface Specialty {
    id: string;
    name: string;

    appointments: number;
    noServices: number | null;

    requiredKR: number | null;
    /** Lifecycle of connected OUKR cells; omit/undefined in mock mode. */
    oukrStatus?: SpecialtyOukrStatus | null;
    oukrCoverage?: AnalyticalDisplayCoverage | null;
    assignedOUKRAvg: number | null;
    servicesCompletedPercent: number | null;
    deviationOUKRPercent: number | null;

    avgOUKRAssign: number | null;
    avgNosologyAssign: number | null;
    avgServicesPerVisit: number | null;

    totalServices: number | null;
    overKR: number | null;

    revenue: string | number | null;
    revenueStatus?: SpecialtyOukrStatus | null;
    revenueCoverage?: AnalyticalDisplayCoverage | null;
    avgBill: string | null;
    potentialRevenue: string | number | null;
    potentialRevenueStatus?: SpecialtyOukrStatus | null;
    potentialRevenueCoverage?: AnalyticalDisplayCoverage | null;
    lostOUKRRevenue: string | null;
    lostOUKRPercent: number | null;
}

interface Props {
    data: Specialty[];
    useFinance?: boolean;
    loading?: boolean;
}

const PERCENT_KEYS = new Set<keyof Specialty>([
    "servicesCompletedPercent",
    "assignedOUKRAvg",
    "lostOUKRPercent",
]);

export function SpecialtiesTable({ data, useFinance, loading = false }: Props) {
    const { mode } = useMode();
    const isFinance = useFinance ?? (mode === "finance");

    const columns: ColumnConfig[] = (isFinance ? financeColumns : qualityColumns).filter((col) => !col.hidden);
    const { items, requestSort, sortConfig } =
        useSortableData<Specialty>(data, "specialtiesSorting");

    const formatCellValue = (col: ColumnConfig, spec: Specialty) => {
        if (col.key === "requiredKR") {
            return (
                <AnalyticalMetricValue
                    value={spec.requiredKR}
                    status={spec.oukrStatus}
                    coverage={spec.oukrCoverage}
                    kind="count"
                />
            );
        }

        if (col.key === "assignedOUKRAvg") {
            return (
                <AnalyticalMetricValue
                    value={spec.assignedOUKRAvg}
                    status={spec.oukrStatus}
                    coverage={spec.oukrCoverage}
                    kind="percent"
                />
            );
        }

        if (col.key === "overKR") {
            return (
                <AnalyticalMetricValue
                    value={spec.overKR}
                    status={spec.oukrStatus}
                    coverage={spec.oukrCoverage}
                    kind="count"
                    pendingLabel="Расчёт назначений сверх КР…"
                    subject="Назначено сверх КР"
                />
            );
        }

        if (col.key === "deviationOUKRPercent") {
            return (
                <AnalyticalMetricValue
                    value={spec.deviationOUKRPercent}
                    status={spec.oukrStatus}
                    coverage={spec.oukrCoverage}
                    kind="count"
                    pendingLabel="Расчёт отклонения ОУКР…"
                    subject="Отклонение ОУКР"
                />
            );
        }

        if (col.key === "revenue" || col.key === "potentialRevenue") {
            const status =
                col.key === "revenue" ? spec.revenueStatus : spec.potentialRevenueStatus;
            if (status || spec.oukrStatus) {
                return (
                    <AnalyticalMetricValue
                        value={
                            typeof (col.key === "revenue"
                                ? spec.revenue
                                : spec.potentialRevenue) === "number"
                                ? ((col.key === "revenue"
                                      ? spec.revenue
                                      : spec.potentialRevenue) as number)
                                : null
                        }
                        status={status ?? spec.oukrStatus}
                        coverage={
                            col.key === "revenue"
                                ? spec.revenueCoverage ?? spec.oukrCoverage
                                : spec.potentialRevenueCoverage ?? spec.oukrCoverage
                        }
                        kind="money"
                        pendingLabel={
                            col.key === "revenue"
                                ? "Расчёт выручки…"
                                : "Расчёт потенциальной выручки…"
                        }
                        subject={col.key === "revenue" ? "Выручка" : "Потенциальная выручка"}
                    />
                );
            }
        }

        const value = spec[col.key];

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

    return (
        <TableRoot stickyHeader>
            <Table columns={columns}>
                <TableHead>
                    <TableRow>
                        {columns.map((col) => (
                            <TableCell key={col.key} className={tableColumnAlignClass(col.align)}>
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
                        items.map((spec, index) => (
                            <TableRow key={spec.id} className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                                {columns.map((col) => {
                                    const rawValue = spec[col.key];
                                    const percentValue = typeof rawValue === "number" ? rawValue : null;
                                    const colorClass =
                                        col.key === "assignedOUKRAvg"
                                            ? col.color
                                                ? getAnalyticalPercentColor(spec.assignedOUKRAvg, {
                                                      status: spec.oukrStatus,
                                                      coverage: spec.oukrCoverage,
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
                                            key={col.key}
                                            className={cx(tableColumnAlignClass(col.align), colorClass)}
                                        >
                                            {col.link ? (
                                                <Link
                                                    href={{
                                                        pathname: "/appointments",
                                                        query: { specialty: spec.name },
                                                    }}
                                                    className="text-blue-600 hover:underline"
                                                >
                                                    {formatCellValue(col, spec)}
                                                </Link>
                                            ) : (
                                                formatCellValue(col, spec)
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
