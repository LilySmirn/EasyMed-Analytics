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
    type TableColumnSize,
} from "@/components/Table";
import { MissingDataValue } from "@/components/MissingDataValue";
import {
    AnalyticalMetricValue,
    type AnalyticalDisplayCoverage,
    type AnalyticalDisplayStatus,
} from "@/components/AnalyticalMetricValue";
import { getPercentColor } from "@/utils/getPercentColor";
import {
    formatDisplayNumber,
    formatDisplayPercent,
} from "@/lib/analytics/formulas/formatDisplayPercent.js";
import { SortableHeader } from "@/components/SortableHeader";
import { useSortableData } from "@/components/useSortableData";
import { cx } from "@/lib/utils";
import { TableLoadingRow } from "@/components/TableLoadingState";
export type NosologyDoctorOukrStatus = Exclude<
    AnalyticalDisplayStatus,
    null | undefined | "empty"
>;

export interface NosologyDoctor {
    id: string;
    name: string;
    diagnosesCount: number;
    requiredServices: number | null;
    /** Lifecycle of connected OUKR cells; omit/undefined in mock mode. */
    oukrStatus?: NosologyDoctorOukrStatus | null;
    oukrCoverage?: AnalyticalDisplayCoverage | null;
    assignPercent: number | null;
    completionPercent: number | null;
    deviationPercent: number | null;
    revenue: string | null;
    lostRevenue: string | null;
    avgAssign: number | null;
}

interface NosologyDoctorsTableProps {
    data: NosologyDoctor[];
    nosologyId: string;
    loading?: boolean;
}

const COLUMNS: Array<TableColumnSize & { align: "left" | "center" }> = [
    { minWidth: 280, align: "left" },
    { width: 128, minWidth: 128, align: "center" },
    { width: 152, minWidth: 152, align: "center" },
    { width: 132, minWidth: 132, align: "center" },
    { width: 150, minWidth: 150, align: "center" },
    { width: 120, minWidth: 120, align: "center" },
    { width: 140, minWidth: 140, align: "center" },
];

export function NosologyDoctorsTable({
    data,
    nosologyId,
    loading = false,
}: NosologyDoctorsTableProps) {
    const { items, requestSort, sortConfig } = useSortableData<NosologyDoctor>(
        data,
        "nosologyDoctorsSorting"
    );

    return (
        <TableRoot stickyHeader>
            <Table columns={COLUMNS}>
                <TableHead>
                    <TableRow>
                        <TableCell className={tableColumnAlignClass(COLUMNS[0].align)}>
                            <SortableHeader
                                label="ФИО врача"
                                columnKey="name"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell className={tableColumnAlignClass(COLUMNS[1].align)}>
                            <SortableHeader
                                label="Кол-во диагнозов"
                                columnKey="diagnosesCount"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                                title="Количество уникальных посещений с выбранным диагнозом"
                            />
                        </TableCell>
                        <TableCell className={tableColumnAlignClass(COLUMNS[2].align)}>
                            <SortableHeader
                                label="Средняя назначаемость ОУКР"
                                columnKey="assignPercent"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell className={tableColumnAlignClass(COLUMNS[3].align)}>
                            <SortableHeader
                                label="Выполнено пациентами"
                                columnKey="completionPercent"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell className={tableColumnAlignClass(COLUMNS[4].align)}>
                            <SortableHeader
                                label="Потерянная выручка"
                                columnKey="lostRevenue"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell className={tableColumnAlignClass(COLUMNS[5].align)}>
                            <SortableHeader
                                label="Выручка"
                                columnKey="revenue"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell className={tableColumnAlignClass(COLUMNS[6].align)}>
                            <SortableHeader
                                label="Ср. назначаемость"
                                columnKey="avgAssign"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {loading ? (
                        <TableLoadingRow colSpan={7} />
                    ) : items.length === 0 ? (
                        <TableRow>
                            <TableCell colSpan={7} className="text-center text-gray-500 py-8">
                                Нет данных по выбранным фильтрам
                            </TableCell>
                        </TableRow>
                    ) : (
                        items.map((doctor) => (
                            <TableRow key={doctor.id}>
                                <TableCell className={tableColumnAlignClass(COLUMNS[0].align)}>
                                    <Link
                                        href={{
                                            pathname: "/appointments",
                                            query: {
                                                id: doctor.id,
                                                nosology: nosologyId,
                                            },
                                        }}
                                        className="text-blue-600 hover:underline"
                                    >
                                        {doctor.name}
                                    </Link>
                                </TableCell>
                                <TableCell
                                    className={tableColumnAlignClass(COLUMNS[1].align)}
                                    title="Количество уникальных посещений с выбранным диагнозом"
                                >
                                    {formatDisplayNumber(doctor.diagnosesCount)}
                                </TableCell>
                                <TableCell
                                    className={cx(
                                        tableColumnAlignClass(COLUMNS[2].align),
                                        doctor.assignPercent != null
                                            ? getPercentColor(doctor.assignPercent)
                                            : undefined
                                    )}
                                >
                                    <AnalyticalMetricValue
                                        value={doctor.assignPercent}
                                        status={doctor.oukrStatus}
                                        coverage={doctor.oukrCoverage}
                                        kind="percent"
                                    />
                                </TableCell>
                                <TableCell
                                    className={cx(
                                        tableColumnAlignClass(COLUMNS[3].align),
                                        doctor.completionPercent != null
                                            ? getPercentColor(doctor.completionPercent)
                                            : undefined
                                    )}
                                >
                                    <MissingDataValue
                                        value={
                                            doctor.completionPercent == null
                                                ? null
                                                : formatDisplayPercent(doctor.completionPercent)
                                        }
                                    />
                                </TableCell>
                                <TableCell className={tableColumnAlignClass(COLUMNS[4].align)}>
                                    <MissingDataValue value={doctor.revenue} />
                                </TableCell>
                                <TableCell className={tableColumnAlignClass(COLUMNS[5].align)}>
                                    <MissingDataValue value={doctor.lostRevenue} />
                                </TableCell>
                                <TableCell className={tableColumnAlignClass(COLUMNS[6].align)}>
                                    <MissingDataValue
                                        value={
                                            doctor.avgAssign == null
                                                ? null
                                                : formatDisplayNumber(doctor.avgAssign)
                                        }
                                    />
                                </TableCell>
                            </TableRow>
                        ))
                    )}
                </TableBody>
            </Table>
        </TableRoot>
    );
}
