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
import { getAnalyticalPercentColor, getPercentColor } from "@/utils/getPercentColor";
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
    revenueValue?: number | null;
    revenueStatus?: NosologyDoctorOukrStatus | null;
    revenueCoverage?: AnalyticalDisplayCoverage | null;
    potentialRevenue?: string | number | null;
    potentialRevenueStatus?: NosologyDoctorOukrStatus | null;
    potentialRevenueCoverage?: AnalyticalDisplayCoverage | null;
    lostRevenue: string | number | null;
    lostRevenueValue?: number | null;
    avgAssign: number | null;
}

interface NosologyDoctorsTableProps {
    data: NosologyDoctor[];
    nosologyId: string;
    loading?: boolean;
}

type NosologyDoctorColumn = TableColumnSize & {
    key: keyof NosologyDoctor | "completionPercent";
    label: string;
    align: "left" | "center";
    hidden?: boolean;
    title?: string;
};

const COLUMNS: NosologyDoctorColumn[] = [
    { key: "name", label: "ФИО врача", minWidth: 280, align: "left" },
    {
        key: "diagnosesCount",
        label: "Кол-во диагнозов",
        width: 128,
        minWidth: 128,
        align: "center",
        title: "Количество уникальных посещений с выбранным диагнозом",
    },
    {
        key: "assignPercent",
        label: "Средняя назначаемость ОУКР",
        width: 152,
        minWidth: 152,
        align: "center",
    },
    {
        key: "completionPercent",
        label: "Выполнено пациентами",
        width: 132,
        minWidth: 132,
        align: "center",
        hidden: true,
    },
    { key: "lostRevenue", label: "Недореализованные ОУКР", width: 168, minWidth: 168, align: "center", title: "Стоимость неназначенных обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены" },
    { key: "potentialRevenue", label: "Потенциальная выручка", width: 148, minWidth: 148, align: "center" },
    { key: "avgAssign", label: "Ср. назначаемость", width: 140, minWidth: 140, align: "center" },
];

export function NosologyDoctorsTable({
    data,
    nosologyId,
    loading = false,
}: NosologyDoctorsTableProps) {
    const columns = COLUMNS.filter((col) => !col.hidden);
    const { items, requestSort, sortConfig } = useSortableData<NosologyDoctor>(
        data,
        "nosologyDoctorsSorting"
    );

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
                            <TableCell colSpan={columns.length} className="text-center text-gray-500 py-8">
                                Нет данных по выбранным фильтрам
                            </TableCell>
                        </TableRow>
                    ) : (
                        items.map((doctor) => (
                            <TableRow key={doctor.id}>
                                {columns.map((col) => {
                                    if (col.key === "name") {
                                        return (
                                            <TableCell
                                                key={col.key}
                                                className={tableColumnAlignClass(col.align)}
                                            >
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
                                        );
                                    }

                                    if (col.key === "diagnosesCount") {
                                        return (
                                            <TableCell
                                                key={col.key}
                                                className={tableColumnAlignClass(col.align)}
                                                title={col.title}
                                            >
                                                {formatDisplayNumber(doctor.diagnosesCount)}
                                            </TableCell>
                                        );
                                    }

                                    if (col.key === "assignPercent") {
                                        return (
                                            <TableCell
                                                key={col.key}
                                                className={cx(
                                                    tableColumnAlignClass(col.align),
                                                    getAnalyticalPercentColor(doctor.assignPercent, {
                                                        status: doctor.oukrStatus,
                                                        coverage: doctor.oukrCoverage,
                                                    })
                                                )}
                                            >
                                                <AnalyticalMetricValue
                                                    value={doctor.assignPercent}
                                                    status={doctor.oukrStatus}
                                                    coverage={doctor.oukrCoverage}
                                                    kind="percent"
                                                />
                                            </TableCell>
                                        );
                                    }

                                    if (col.key === "completionPercent") {
                                        return (
                                            <TableCell
                                                key={col.key}
                                                className={cx(
                                                    tableColumnAlignClass(col.align),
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
                                        );
                                    }

                                    if (col.key === "lostRevenue") {
                                        return (
                                            <TableCell
                                                key={col.key}
                                                className={tableColumnAlignClass(col.align)}
                                            >
                                                {doctor.oukrStatus ? (
                                                    <AnalyticalMetricValue
                                                        value={doctor.lostRevenueValue}
                                                        status={doctor.oukrStatus}
                                                        coverage={doctor.oukrCoverage}
                                                        kind="money"
                                                        pendingLabel="Расчёт недореализованных ОУКР…"
                                                        subject="Недореализованные ОУКР"
                                                    />
                                                ) : (
                                                    <MissingDataValue value={doctor.lostRevenue} />
                                                )}
                                            </TableCell>
                                        );
                                    }

                                    if (col.key === "potentialRevenue") {
                                        return (
                                            <TableCell
                                                key={col.key}
                                                className={tableColumnAlignClass(col.align)}
                                            >
                                                {doctor.oukrStatus || doctor.potentialRevenueStatus ? (
                                                    <AnalyticalMetricValue
                                                        value={
                                                            typeof doctor.potentialRevenue === "number"
                                                                ? doctor.potentialRevenue
                                                                : null
                                                        }
                                                        status={
                                                            doctor.potentialRevenueStatus ??
                                                            doctor.oukrStatus
                                                        }
                                                        coverage={
                                                            doctor.potentialRevenueCoverage ??
                                                            doctor.oukrCoverage
                                                        }
                                                        kind="money"
                                                        pendingLabel="Расчёт потенциальной выручки…"
                                                        subject="Потенциальная выручка"
                                                    />
                                                ) : (
                                                    <MissingDataValue value={doctor.potentialRevenue} />
                                                )}
                                            </TableCell>
                                        );
                                    }

                                    return (
                                        <TableCell
                                            key={col.key}
                                            className={tableColumnAlignClass(col.align)}
                                        >
                                            <MissingDataValue
                                                value={
                                                    doctor.avgAssign == null
                                                        ? null
                                                        : formatDisplayNumber(doctor.avgAssign)
                                                }
                                            />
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
