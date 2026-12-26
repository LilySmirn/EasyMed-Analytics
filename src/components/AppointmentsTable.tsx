"use client";

import Link from "next/link";
import React from "react";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
    TableRoot,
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
import { useSearchParams } from "next/navigation";
import { SortableHeader } from "@/components/SortableHeader";
import type { SortConfig } from "@/components/useSortableData";
import { TableLoadingRow } from "@/components/TableLoadingState";
export type AppointmentOukrStatus = Exclude<
    AnalyticalDisplayStatus,
    null | undefined | "empty"
>;

export interface Appointment {
    id: string;
    doctorId: string;
    date: string;
    number: string;
    diagnosisType: Array<{
        mkbCode: string;
        cr_id: string;
    }>;
    requiredServices: number | null;
    /** Lifecycle of connected OUKR cells; omit/undefined in mock mode. */
    oukrStatus?: AppointmentOukrStatus | null;
    oukrCoverage?: AnalyticalDisplayCoverage | null;
    assignedRequired: number | null;
    assignedTotal: number | null;
    assignmentPercent: number | null;
    completionPercent: number | null;
    deviationPercent: number | null;
    revenue: string | null;
    revenueValue?: number | null;
    revenueStatus?: AppointmentOukrStatus | null;
    revenueCoverage?: AnalyticalDisplayCoverage | null;
    lostRevenue: string | null;
    lostRevenueValue?: number | null;
    employeePosition?: string | null;
    missingMetricsHint?: string;
}

interface AppointmentsTableProps {
    data: Appointment[];
    total?: number;
    page?: number;
    pageSize?: number;
    onPageChange?: (page: number) => void;
    /** Server-side sort (applied before pagination). */
    sortConfig?: SortConfig | null;
    onSortChange?: (key: string) => void;
    loading?: boolean;
}

type AppointmentColumn = TableColumnSize & {
    key:
        | "date"
        | "mkb"
        | "requiredServices"
        | "assignedRequired"
        | "assignedTotal"
        | "assignmentPercent"
        | "completionPercent"
        | "revenue"
        | "lostRevenue";
    hidden?: boolean;
};

const APPOINTMENT_COLUMNS: AppointmentColumn[] = [
    { key: "date", minWidth: 200 },
    { key: "mkb", width: 84, minWidth: 84 },
    { key: "requiredServices", width: 124, minWidth: 124, hidden: true },
    { key: "assignedRequired", width: 124, minWidth: 124 },
    { key: "assignedTotal", width: 124, minWidth: 124 },
    { key: "assignmentPercent", width: 156, minWidth: 156 },
    { key: "completionPercent", width: 132, minWidth: 132, hidden: true },
    { key: "revenue", width: 120, minWidth: 120 },
    { key: "lostRevenue", width: 150, minWidth: 150 },
];

function CompletionPercentCell({ value }: { value: number | null }) {
    if (value == null) {
        return <MissingDataValue className="text-center" />;
    }

    return (
        <span className={`text-center ${getPercentColor(value)}`}>
            {formatDisplayPercent(value)}
        </span>
    );
}

export function AppointmentsTable({
    data,
    total,
    page = 1,
    pageSize = 50,
    onPageChange,
    sortConfig = null,
    onSortChange,
    loading = false,
}: AppointmentsTableProps) {
    const searchParams = useSearchParams();
    const doctorId = searchParams.get("id");
    const nosologyId = searchParams.get("nosology");
    const specialty = searchParams.get("specialty");
    const columns = APPOINTMENT_COLUMNS.filter((col) => !col.hidden);

    const items = data;
    const requestSort = (key: string) => {
        onSortChange?.(key);
    };

    const totalCount = total ?? data.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const showPagination = Boolean(onPageChange) && totalCount > pageSize;

    return (
        <div className="space-y-4">
            <TableRoot stickyHeader>
                <Table columns={columns}>
                    <TableHead>
                        <TableRow>
                            {columns.map((col) => {
                                if (col.key === "date") {
                                    return (
                                        <TableHeaderCell key={col.key}>
                                            <SortableHeader
                                                label="Дата / № приёма"
                                                columnKey="date"
                                                sortConfig={sortConfig}
                                                onSort={requestSort}
                                            />
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "mkb") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            МКБ
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "requiredServices") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            Кол-во обяз. услуг
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "assignedRequired") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            Назначено обяз.
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "assignedTotal") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            Назначено всего
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "assignmentPercent") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            Процент назначений ОУКР
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "completionPercent") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            Выполнено
                                            <br />
                                            пациентами
                                        </TableHeaderCell>
                                    );
                                }

                                if (col.key === "revenue") {
                                    return (
                                        <TableHeaderCell key={col.key} className="text-center">
                                            Выручка
                                        </TableHeaderCell>
                                    );
                                }

                                return (
                                    <TableHeaderCell
                                        key={col.key}
                                        className="text-center"
                                        title="Стоимость неназначенных обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены"
                                    >
                                        Потерянная выручка
                                    </TableHeaderCell>
                                );
                            })}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {loading ? (
                            <TableLoadingRow colSpan={columns.length} />
                        ) : items.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={columns.length} className="text-center text-gray-500">
                                    Нет приёмов для выбранных фильтров
                                </TableCell>
                            </TableRow>
                        ) : (
                            items.map((a, index) => (
                                <TableRow
                                    key={a.id}
                                    className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}
                                >
                                    {columns.map((col) => {
                                        if (col.key === "date") {
                                            return (
                                                <TableCell key={col.key}>
                                                    <Link
                                                        href={{
                                                            pathname: `/appointments/${a.id}`,
                                                            query: {
                                                                ...(doctorId ? { id: doctorId } : {}),
                                                                ...(nosologyId ? { nosology: nosologyId } : {}),
                                                                ...(specialty ? { specialty } : {}),
                                                            },
                                                        }}
                                                        className="text-blue-600 hover:underline"
                                                    >
                                                        {a.date} / {a.number}
                                                    </Link>
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "mkb") {
                                            return (
                                                <TableCell key={col.key} className="text-center">
                                                    <MissingDataValue value={a.diagnosisType?.[0]?.mkbCode} />
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "requiredServices") {
                                            return (
                                                <TableCell key={col.key} className="text-center">
                                                    <AnalyticalMetricValue
                                                        value={a.requiredServices}
                                                        status={a.oukrStatus}
                                                        coverage={a.oukrCoverage}
                                                        kind="count"
                                                        className="text-center"
                                                    />
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "assignedRequired") {
                                            return (
                                                <TableCell key={col.key} className="text-center">
                                                    <AnalyticalMetricValue
                                                        value={a.assignedRequired}
                                                        status={a.oukrStatus}
                                                        coverage={a.oukrCoverage}
                                                        kind="count"
                                                        pendingLabel="Расчёт назначенных ОУКР…"
                                                        className="text-center"
                                                    />
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "assignedTotal") {
                                            return (
                                                <TableCell key={col.key} className="text-center">
                                                    <MissingDataValue
                                                        value={
                                                            a.assignedTotal == null
                                                                ? null
                                                                : formatDisplayNumber(a.assignedTotal)
                                                        }
                                                    />
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "assignmentPercent") {
                                            return (
                                                <TableCell
                                                    key={col.key}
                                                    className={`text-center ${getAnalyticalPercentColor(
                                                        a.assignmentPercent,
                                                        {
                                                            status: a.oukrStatus,
                                                            coverage: a.oukrCoverage,
                                                        }
                                                    )}`}
                                                >
                                                    <AnalyticalMetricValue
                                                        value={a.assignmentPercent}
                                                        status={a.oukrStatus}
                                                        coverage={a.oukrCoverage}
                                                        kind="percent"
                                                        className="text-center"
                                                    />
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "completionPercent") {
                                            return (
                                                <TableCell key={col.key} className="text-center">
                                                    <CompletionPercentCell value={a.completionPercent} />
                                                </TableCell>
                                            );
                                        }

                                        if (col.key === "revenue") {
                                            return (
                                                <TableCell key={col.key} className="text-center">
                                                    {a.oukrStatus || a.revenueStatus ? (
                                                        <AnalyticalMetricValue
                                                            value={a.revenueValue}
                                                            status={a.revenueStatus ?? a.oukrStatus}
                                                            coverage={a.revenueCoverage ?? a.oukrCoverage}
                                                            kind="money"
                                                            pendingLabel="Расчёт выручки…"
                                                            subject="Выручка"
                                                            className="text-center"
                                                        />
                                                    ) : (
                                                        <MissingDataValue value={a.revenue} />
                                                    )}
                                                </TableCell>
                                            );
                                        }

                                        return (
                                            <TableCell key={col.key} className="text-center">
                                                {a.oukrStatus ? (
                                                    <AnalyticalMetricValue
                                                        value={a.lostRevenueValue}
                                                        status={a.oukrStatus}
                                                        coverage={a.oukrCoverage}
                                                        kind="money"
                                                        pendingLabel="Расчёт потерянной выручки…"
                                                        subject="Потерянная выручка"
                                                        className="text-center"
                                                    />
                                                ) : (
                                                    <MissingDataValue value={a.lostRevenue} />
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

            {showPagination && onPageChange ? (
                <div className="flex items-center justify-between gap-3 text-sm text-gray-600">
                    <div>
                        Показано {(page - 1) * pageSize + (items.length > 0 ? 1 : 0)}–
                        {Math.min(page * pageSize, totalCount)} из {totalCount}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            className="rounded border px-3 py-1 disabled:opacity-40"
                            disabled={page <= 1}
                            onClick={() => onPageChange(page - 1)}
                        >
                            Назад
                        </button>
                        <span>
                            {page} / {totalPages}
                        </span>
                        <button
                            type="button"
                            className="rounded border px-3 py-1 disabled:opacity-40"
                            disabled={page >= totalPages}
                            onClick={() => onPageChange(page + 1)}
                        >
                            Вперёд
                        </button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
