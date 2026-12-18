"use client";

import { RiLoader2Fill } from "@remixicon/react";
import { TableCell, TableRow } from "@/components/Table";
import { cx } from "@/lib/utils";

interface TableLoadingStateProps {
    className?: string;
    label?: string;
}

/** Compact centered loader for the table body area (headers stay visible). */
export function TableLoadingState({
    className,
    label = "Загрузка данных…",
}: TableLoadingStateProps) {
    return (
        <div
            className={cx(
                "flex min-h-[12rem] flex-col items-center justify-center gap-2 py-10 text-sm text-gray-500",
                className
            )}
            role="status"
            aria-live="polite"
            aria-busy="true"
        >
            <RiLoader2Fill className="size-5 shrink-0 animate-spin text-gray-400" aria-hidden />
            <span>{label}</span>
        </div>
    );
}

interface TableLoadingRowProps {
    colSpan: number;
    label?: string;
}

/** Single table body row that hosts {@link TableLoadingState}. */
export function TableLoadingRow({ colSpan, label }: TableLoadingRowProps) {
    return (
        <TableRow>
            <TableCell colSpan={colSpan} className="p-0">
                <TableLoadingState label={label} />
            </TableCell>
        </TableRow>
    );
}
