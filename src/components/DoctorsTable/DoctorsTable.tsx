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
} from "@/components/Table";
import { MissingDataValue } from "@/components/MissingDataValue";
import {
    AnalyticalMetricValue,
    type AnalyticalDisplayCoverage,
    type AnalyticalDisplayStatus,
} from "@/components/AnalyticalMetricValue";
import { getPercentColor } from "@/utils/getPercentColor";
import { SortableHeader } from "@/components/SortableHeader";
import { useSortableData } from "@/components/useSortableData";
import { qualityColumns, financeColumns, ColumnConfig } from "./columns";
import { useMode } from "@/context/ModeContext";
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
    noServices: string | null;
    avgBill: string | null;
    revenue: string | null;
    repeatAppointments: number;
    assignedOUKRAvg: number | null;
    servicesCompletedPercent: number | null;
    overKR: number | null;
    potentialRevenue: string | null;
    lostOUKRRevenue: string | null;
    lostOUKRPercent: number | null;
}

interface DoctorsTableProps {
    data: Doctor[];
}

const PERCENT_KEYS = new Set<keyof Doctor>([
    "servicesCompletedPercent",
    "assignedOUKRAvg",
    "lostOUKRPercent",
]);

export function DoctorsTable({ data }: DoctorsTableProps) {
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

        const value = row[col.key];

        if (value == null || value === "") {
            return <MissingDataValue />;
        }

        if (typeof value === "object") {
            return <MissingDataValue />;
        }

        if (PERCENT_KEYS.has(col.key) && typeof value === "number") {
            // assignedOUKRAvg is handled above; keep legacy formatting for other percents.
            return `${value} %`;
        }

        return value;
    };

    return (
        <TableRoot>
            <Table>
                <TableHead>
                    <TableRow>
                        {columns.map((col) => (
                            <TableCell
                                key={String(col.key)}
                                className={`${col.minWidth ?? ""} ${col.maxWidth ?? ""} whitespace-normal break-words ${col.key === "fullName" ? "min-w-0 overflow-hidden" : ""}`}
                            >
                                <SortableHeader
                                    label={col.label}
                                    columnKey={col.key}
                                    sortConfig={sortConfig}
                                    onSort={requestSort}
                                />
                            </TableCell>
                        ))}
                    </TableRow>
                </TableHead>

                <TableBody>
                    {items.length === 0 ? (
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
                                        col.color && percentValue != null
                                            ? getPercentColor(
                                                  percentValue,
                                                  col.color === "reverse" ? "reverse" : undefined
                                              )
                                            : "";

                                    if (col.key === "fullName") {
                                        return (
                                            <TableCell
                                                key={String(col.key)}
                                                className={`
                                                    ${col.minWidth ?? ""} ${col.maxWidth ?? ""}
                                                    min-w-0 overflow-hidden align-middle py-2
                                                    ${colorClass}
                                                `}
                                            >
                                                <Link
                                                    href={{
                                                        pathname: "/appointments",
                                                        query: { id: doc.id },
                                                    }}
                                                    title={doc.fullName}
                                                    className="min-w-0 max-w-full text-blue-600 hover:underline line-clamp-2 leading-[1.15]"
                                                >
                                                    {doc.fullName}
                                                </Link>
                                            </TableCell>
                                        );
                                    }

                                    return (
                                        <TableCell
                                            key={String(col.key)}
                                            className={`
                                        ${col.minWidth ?? ""} ${col.maxWidth ?? ""}
                                        whitespace-normal break-words
                                        ${colorClass}
                                    `}
                                        >
                                            {col.link ? (
                                                <Link
                                                    href={{
                                                        pathname: "/appointments",
                                                        query: { id: doc.id },
                                                    }}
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
