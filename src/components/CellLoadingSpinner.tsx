"use client";

import { RiLoader2Fill } from "@remixicon/react";
import { cx } from "@/lib/utils";

type CellLoadingSpinnerProps = {
    title?: string;
    className?: string;
};

/**
 * Compact in-cell spinner for analytical metrics that are still loading.
 * Sized to match table text so replacing it with a value does not shift layout.
 */
export function CellLoadingSpinner({ title, className }: CellLoadingSpinnerProps) {
    return (
        <span
            className={cx(
                "inline-flex h-[1.25em] w-full items-center justify-center align-middle",
                className
            )}
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label={title ?? "Загрузка показателя"}
            title={title}
        >
            <RiLoader2Fill
                className="size-[15px] shrink-0 animate-spin text-blue-600"
                aria-hidden
            />
        </span>
    );
}
