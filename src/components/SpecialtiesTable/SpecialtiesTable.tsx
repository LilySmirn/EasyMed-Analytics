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
import { getPercentColor } from "@/utils/getPercentColor";
import { SortableHeader } from "@/components/SortableHeader";
import { useSortableData } from "@/components/useSortableData";
import { qualityColumns, financeColumns, ColumnConfig } from "./columns";
import { useMode } from "@/context/ModeContext";

export interface Specialty {
    id: string;
    name: string;

    appointments: number;
    noServices: number | null;

    requiredKR: number | null;
    assignedOUKRAvg: number | null;
    servicesCompletedPercent: number | null;
    deviationOUKRPercent: number | null;

    avgOUKRAssign: number | null;
    avgNosologyAssign: number | null;
    avgServicesPerVisit: number | null;

    totalServices: number | null;
    overKR: number | null;

    revenue: string | null;
    avgBill: string | null;
    potentialRevenue: string | null;
    lostOUKRRevenue: string | null;
    lostOUKRPercent: number | null;
}

interface Props {
    data: Specialty[];
    useFinance?: boolean;
}

const PERCENT_KEYS = new Set<keyof Specialty>([
    "servicesCompletedPercent",
    "assignedOUKRAvg",
    "lostOUKRPercent",
]);

export function SpecialtiesTable({ data, useFinance }: Props) {
    const { mode } = useMode();
    const isFinance = useFinance ?? (mode === "finance");

    const columns: ColumnConfig[] = (isFinance ? financeColumns : qualityColumns).filter((col) => !col.hidden);
    const { items, requestSort, sortConfig } =
        useSortableData<Specialty>(data, "specialtiesSorting");

    const formatCellValue = (col: ColumnConfig, spec: Specialty) => {
        const value = spec[col.key];

        if (value == null || value === "") {
            return <MissingDataValue />;
        }

        if (PERCENT_KEYS.has(col.key) && typeof value === "number") {
            return `${value}%`;
        }

        return value;
    };

    return (
        <TableRoot>
            <Table>
                <TableHead>
                    <TableRow>
                        {columns.map((col) => (
                            <TableCell key={col.key}>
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
                        items.map((spec, index) => (
                            <TableRow key={spec.id} className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                                {columns.map((col) => {
                                    const rawValue = spec[col.key];
                                    const percentValue = typeof rawValue === "number" ? rawValue : null;
                                    const colorClass =
                                        col.color && percentValue != null
                                            ? getPercentColor(
                                                  percentValue,
                                                  col.color === "reverse" ? "reverse" : undefined
                                              )
                                            : undefined;

                                    return (
                                        <TableCell key={col.key} className={colorClass}>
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
