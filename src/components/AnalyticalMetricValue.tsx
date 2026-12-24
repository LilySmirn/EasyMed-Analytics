"use client";

import {
    formatAnalyticalMetricDisplay,
    type AnalyticalDisplayCoverage,
    type AnalyticalDisplayStatus,
} from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";
import { CellLoadingSpinner } from "@/components/CellLoadingSpinner";

export type AnalyticalMetricValueProps = {
    value: number | null | undefined;
    status?: AnalyticalDisplayStatus;
    coverage?: AnalyticalDisplayCoverage | null;
    kind: "count" | "percent" | "money";
    pendingLabel?: string;
    subject?: string;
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
    subject,
    className,
}: AnalyticalMetricValueProps) {
    const display = formatAnalyticalMetricDisplay({
        value,
        status,
        coverage,
        kind,
        pendingLabel,
        subject,
    });

    if (display.pending) {
        return <CellLoadingSpinner title={display.title} className={className} />;
    }

    return (
        <span className={className} title={display.title}>
            {display.text}
        </span>
    );
}
