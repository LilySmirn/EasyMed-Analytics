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
}

export function NosologyDoctorsTable({ data, nosologyId }: NosologyDoctorsTableProps) {
    const { items, requestSort, sortConfig } = useSortableData<NosologyDoctor>(
        data,
        "nosologyDoctorsSorting"
    );

    return (
        <TableRoot>
            <Table>
                <TableHead>
                    <TableRow>
                        <TableCell>
                            <SortableHeader
                                label="ФИО врача"
                                columnKey="name"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell>
                            <SortableHeader
                                label="Кол-во диагнозов"
                                columnKey="diagnosesCount"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                                title="Количество уникальных посещений с выбранным диагнозом"
                            />
                        </TableCell>
                        <TableCell>
                            <SortableHeader
                                label="Средняя назначаемость ОУКР"
                                columnKey="assignPercent"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell>
                            <SortableHeader
                                label="Выполнено пациентами"
                                columnKey="completionPercent"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell>
                            <SortableHeader
                                label="Потерянная выручка"
                                columnKey="lostRevenue"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell>
                            <SortableHeader
                                label="Выручка"
                                columnKey="revenue"
                                sortConfig={sortConfig}
                                onSort={requestSort}
                            />
                        </TableCell>
                        <TableCell>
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
                    {items.length === 0 ? (
                        <TableRow>
                            <TableCell colSpan={7} className="text-center text-gray-500 py-8">
                                Нет данных по выбранным фильтрам
                            </TableCell>
                        </TableRow>
                    ) : (
                        items.map((doctor) => (
                            <TableRow key={doctor.id}>
                                <TableCell>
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
                                    title="Количество уникальных посещений с выбранным диагнозом"
                                >
                                    {doctor.diagnosesCount}
                                </TableCell>
                                <TableCell
                                    className={
                                        doctor.assignPercent != null
                                            ? getPercentColor(doctor.assignPercent)
                                            : undefined
                                    }
                                >
                                    <AnalyticalMetricValue
                                        value={doctor.assignPercent}
                                        status={doctor.oukrStatus}
                                        coverage={doctor.oukrCoverage}
                                        kind="percent"
                                    />
                                </TableCell>
                                <TableCell
                                    className={
                                        doctor.completionPercent != null
                                            ? getPercentColor(doctor.completionPercent)
                                            : undefined
                                    }
                                >
                                    <MissingDataValue
                                        value={doctor.completionPercent}
                                        suffix="%"
                                    />
                                </TableCell>
                                <TableCell>
                                    <MissingDataValue value={doctor.revenue} />
                                </TableCell>
                                <TableCell>
                                    <MissingDataValue value={doctor.lostRevenue} />
                                </TableCell>
                                <TableCell>
                                    <MissingDataValue value={doctor.avgAssign} />
                                </TableCell>
                            </TableRow>
                        ))
                    )}
                </TableBody>
            </Table>
        </TableRoot>
    );
}
