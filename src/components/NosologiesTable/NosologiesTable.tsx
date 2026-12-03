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

export interface Nosology {
    id: string;
    name: string;

    appointments: number;
    primaryAppointments: number;
    repeatAppointments: number;
    appointmentsWithoutServices: number | null;

    oukr: number | null;
    assignedOUKRAvg: number | null;
    servicesCompletedPercent: number | null;
    overKR: number | null;
    totalServicesAssigned: number | null;
    avgServicesPerVisit: number | null;

    revenue: string | null;
    avgCheck: string | null;
    potentialRevenue: string | null;
    lostOUKRRevenue: string | null;
    lostOUKRPercent: number | null;
    patientRevenueLoss: string | null;
}

interface NosologiesTableProps {
    data: Nosology[];
}

const PERCENT_KEYS = new Set<keyof Nosology>([
    "servicesCompletedPercent",
    "assignedOUKRAvg",
    "lostOUKRPercent",
]);

export function NosologiesTable({ data }: NosologiesTableProps) {
    const { mode } = useMode();
    const useFinance = mode === "finance";

    const columns: ColumnConfig[] = (useFinance ? financeColumns : qualityColumns).filter(
        (col) => !col.hidden
    );

    const { items, requestSort, sortConfig } = useSortableData<Nosology>(
        data,
        "nosologiesSorting"
    );

    const getCellPercentValue = (col: ColumnConfig, item: Nosology): number | null => {
        const value = item[col.key];
        return typeof value === "number" ? value : null;
    };

    const formatCellValue = (col: ColumnConfig, item: Nosology) => {
        const value = item[col.key];

        if (value == null || value === "") {
            return <MissingDataValue />;
        }

        if (PERCENT_KEYS.has(col.key) && typeof value === "number") {
            return `${value} %`;
        }

        return value;
    };

    const formatThousands = (value: number) =>
        value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

    return (
        <TableRoot>
            <Table>
                <TableHead>
                    <TableRow>
                        {columns.map((col) => (
                            <TableCell key={col.key as string}>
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
                        items.map((item, index) => (
                            <TableRow
                                key={item.id}
                                className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}
                            >
                                {columns.map((col) => {
                                    const percentValue = getCellPercentValue(col, item);
                                    const colorClass =
                                        col.color && percentValue != null
                                            ? getPercentColor(
                                                  percentValue,
                                                  col.color === "reverse" ? "reverse" : undefined
                                              )
                                            : undefined;

                                    return (
                                        <TableCell key={col.key as string} className={colorClass}>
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
