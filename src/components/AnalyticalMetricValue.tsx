"use client";

import {
    formatAnalyticalMetricDisplay,
    type AnalyticalDisplayCoverage,
    type AnalyticalDisplayStatus,
} from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

export type AnalyticalMetricValueProps = {
    value: number | null | undefined;
    status?: AnalyticalDisplayStatus;
    coverage?: AnalyticalDisplayCoverage | null;
    kind: "count" | "percent";
    pendingLabel?: string;
    className?: string;
};

export type {
    AnalyticalDisplayCoverage,
    AnalyticalDisplayStatus,
};

/**
 * Shared renderer for connected OUKR / assignability cells across pages.
 */
export function AnalyticalMetricValue({
    value,
    status,
    coverage,
    kind,
    pendingLabel,
    className,
}: AnalyticalMetricValueProps) {
    const display = formatAnalyticalMetricDisplay({
        value,
        status,
        coverage,
        kind,
        pendingLabel,
    });

    return (
        <span
            className={[display.pending ? "text-gray-400" : "", className]
                .filter(Boolean)
                .join(" ") || undefined}
            title={display.title}
        >
            {display.text}
        </span>
    );
}
