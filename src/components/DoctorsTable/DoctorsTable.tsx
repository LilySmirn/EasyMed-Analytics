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
export type DoctorOukrStatus = Exclude<
    AnalyticalDisplayStatus,
    null | undefined | "empty"
>;

export interface Doctor {
    id: string;
    fullName: string;
    profession: string;
    appointments: number;
    primary: number;
    requiredKR: number | null;
    /** Lifecycle of connected OUKR cells; omit/undefined in mock mode. */
    oukrStatus?: DoctorOukrStatus | null;
    oukrCoverage?: AnalyticalDisplayCoverage | null;
    krServicesDone: number | null;
    deviationPercent: number | null;
    totalServices: number | null;
    avgServicesPerVisit: number | null;
    servicesPerVisit: number | null;
    noServices: number | string | null;
    avgBill: string | null;
    revenue: string | number | null;
    /** Per-metric completeness for connected KR revenue cells. */
    revenueStatus?: DoctorOukrStatus | null;
    revenueCoverage?: AnalyticalDisplayCoverage | null;
    repeatAppointments: number;
    assignedOUKRAvg: number | null;
    servicesCompletedPercent: number | null;
    overKR: number | null;
    potentialRevenue: string | number | null;
    potentialRevenueStatus?: DoctorOukrStatus | null;
    potentialRevenueCoverage?: AnalyticalDisplayCoverage | null;
    lostOUKRRevenue: string | null;
    lostOUKRPercent: number | null;
}

interface DoctorsTableProps {
    data: Doctor[];
    loading?: boolean;
}

const PERCENT_KEYS = new Set<keyof Doctor>([
    "servicesCompletedPercent",
    "assignedOUKRAvg",
    "lostOUKRPercent",
]);

export function DoctorsTable({ data, loading = false }: DoctorsTableProps) {
    const { mode } = useMode();

    const columns: ColumnConfig[] =
        (mode === "finance" ? financeColumns : qualityColumns).filter((col) => !col.hidden);

    const { items, requestSort, sortConfig } =
        useSortableData<Doctor>(data, "doctorsSorting");

    const getCellPercentValue = (col: ColumnConfig, row: Doctor): number | null => {
        const value = row[col.key];
        return typeof value === "number" ? value : null;
    };

    const formatCellValue = (col: ColumnConfig, row: Doctor) => {
        if (col.key === "requiredKR") {
            return (
                <AnalyticalMetricValue
                    value={row.requiredKR}
                    status={row.oukrStatus}
                    coverage={row.oukrCoverage}
                    kind="count"
                />
            );
        }

        if (col.key === "assignedOUKRAvg") {
            return (
                <AnalyticalMetricValue
                    value={row.assignedOUKRAvg}
                    status={row.oukrStatus}
                    coverage={row.oukrCoverage}
                    kind="percent"
                />
            );
        }

        if (col.key === "overKR") {
            return (
                <AnalyticalMetricValue
                    value={row.overKR}
                    status={row.oukrStatus}
                    coverage={row.oukrCoverage}
                    kind="count"
                    pendingLabel="Расчёт назначений сверх КР…"
                    subject="Назначено сверх КР"
                />
            );
        }

        if (col.key === "revenue" || col.key === "potentialRevenue") {
            const status =
                col.key === "revenue" ? row.revenueStatus : row.potentialRevenueStatus;
            if (status || row.oukrStatus) {
                return (
                    <AnalyticalMetricValue
                        value={
                            typeof (col.key === "revenue" ? row.revenue : row.potentialRevenue) ===
                            "number"
                                ? ((col.key === "revenue"
                                      ? row.revenue
                                      : row.potentialRevenue) as number)
                                : null
                        }
                        status={status ?? row.oukrStatus}
                        coverage={
                            col.key === "revenue"
                                ? row.revenueCoverage ?? row.oukrCoverage
                                : row.potentialRevenueCoverage ?? row.oukrCoverage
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

        const value = row[col.key];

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
                            <TableCell
                                key={String(col.key)}
                                className={tableColumnAlignClass(col.align)}
                            >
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
                        items.map((doc, index) => (
                            <TableRow key={doc.id} className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                                {columns.map((col) => {
                                    const percentValue = getCellPercentValue(col, doc);
                                    const colorClass =
                                        col.key === "assignedOUKRAvg"
                                            ? col.color
                                                ? getAnalyticalPercentColor(doc.assignedOUKRAvg, {
                                                      status: doc.oukrStatus,
                                                      coverage: doc.oukrCoverage,
                                                  })
                                                : ""
                                            : col.color && percentValue != null
                                              ? getPercentColor(
                                                    percentValue,
                                                    col.color === "reverse" ? "reverse" : undefined
                                                )
                                              : "";

                                    return (
                                        <TableCell
                                            key={String(col.key)}
                                            className={cx(tableColumnAlignClass(col.align), colorClass)}
                                        >
                                            {col.link ? (
                                                <Link
                                                    href={{
                                                        pathname: "/appointments",
                                                        query: { id: doc.id },
                                                    }}
                                                    title={col.key === "fullName" ? doc.fullName : undefined}
                                                    className="text-blue-600 hover:underline"
                                                >
                                                    {formatCellValue(col, doc)}
                                                </Link>
                                            ) : (
                                                formatCellValue(col, doc)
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
