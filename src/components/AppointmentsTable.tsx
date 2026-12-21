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
import { getPercentColor } from "@/utils/getPercentColor";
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
    lostRevenue: string | null;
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

const APPOINTMENT_COLUMNS: TableColumnSize[] = [
    { minWidth: 200 },
    { width: 84, minWidth: 84 },
    { width: 124, minWidth: 124 },
    { width: 124, minWidth: 124 },
    { width: 124, minWidth: 124 },
    { width: 156, minWidth: 156 },
    { width: 132, minWidth: 132 },
    { width: 120, minWidth: 120 },
    { width: 150, minWidth: 150 },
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
                <Table columns={APPOINTMENT_COLUMNS}>
                    <TableHead>
                        <TableRow>
                            <TableHeaderCell>
                                <SortableHeader
                                    label="Дата / № приёма"
                                    columnKey="date"
                                    sortConfig={sortConfig}
                                    onSort={requestSort}
                                />
                            </TableHeaderCell>
                            <TableHeaderCell className="text-center">МКБ</TableHeaderCell>
                            <TableHeaderCell className="text-center">Кол-во обяз. услуг</TableHeaderCell>
                            <TableHeaderCell className="text-center">Назначено обяз.</TableHeaderCell>
                            <TableHeaderCell className="text-center">Назначено всего</TableHeaderCell>
                            <TableHeaderCell className="text-center">Процент назначений ОУКР</TableHeaderCell>
                            <TableHeaderCell className="text-center">
                                Выполнено
                                <br />
                                пациентами
                            </TableHeaderCell>
                            <TableHeaderCell className="text-center">Выручка</TableHeaderCell>
                            <TableHeaderCell className="text-center">Потерянная выручка</TableHeaderCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {loading ? (
                            <TableLoadingRow colSpan={9} />
                        ) : items.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={9} className="text-center text-gray-500">
                                    Нет приёмов для выбранных фильтров
                                </TableCell>
                            </TableRow>
                        ) : (
                            items.map((a, index) => (
                                <TableRow
                                    key={a.id}
                                    className={index % 2 === 0 ? "bg-white" : "bg-gray-50"}
                                >
                                    <TableCell>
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
                                    <TableCell className="text-center">
                                        <MissingDataValue value={a.diagnosisType?.[0]?.mkbCode} />
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <AnalyticalMetricValue
                                            value={a.requiredServices}
                                            status={a.oukrStatus}
                                            coverage={a.oukrCoverage}
                                            kind="count"
                                            className="text-center"
                                        />
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <AnalyticalMetricValue
                                            value={a.assignedRequired}
                                            status={a.oukrStatus}
                                            coverage={a.oukrCoverage}
                                            kind="count"
                                            pendingLabel="Расчёт назначенных ОУКР…"
                                            className="text-center"
                                        />
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <MissingDataValue
                                            value={
                                                a.assignedTotal == null
                                                    ? null
                                                    : formatDisplayNumber(a.assignedTotal)
                                            }
                                        />
                                    </TableCell>
                                    <TableCell
                                        className={`text-center ${
                                            a.assignmentPercent != null
                                                ? getPercentColor(a.assignmentPercent)
                                                : ""
                                        }`}
                                    >
                                        <AnalyticalMetricValue
                                            value={a.assignmentPercent}
                                            status={a.oukrStatus}
                                            coverage={a.oukrCoverage}
                                            kind="percent"
                                            className="text-center"
                                        />
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <CompletionPercentCell value={a.completionPercent} />
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <MissingDataValue value={a.revenue} />
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <MissingDataValue value={a.lostRevenue} />
                                    </TableCell>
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
