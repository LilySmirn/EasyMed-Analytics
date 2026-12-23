import { formatAnalyticalMetricDisplay } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";
import type {
    AnalyticalDisplayCoverage,
    AnalyticalDisplayStatus,
} from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

export function getPercentColor(value: number, type: 'normal' | 'reverse' = 'normal'): string {
    if (isNaN(value)) return '';

    if (type === 'normal') {
        if (value >= 80) return 'text-green-600 font-medium';
        if (value >= 60) return 'text-yellow-600 font-medium';
        return 'text-red-600 font-medium';
    }

    // reverse logic (для "процент отклонений")
    if (value <= 10) return 'text-green-600 font-medium';
    if (value <= 30) return 'text-yellow-600 font-medium';
    return 'text-red-600 font-medium';
}

/**
 * Color a displayed OUKR assignability percent with the existing thresholds.
 * Dashes and loading placeholders stay uncolored; partial numeric values keep color.
 */
export function getAnalyticalPercentColor(
    value: number | null | undefined,
    options?: {
        status?: AnalyticalDisplayStatus;
        coverage?: AnalyticalDisplayCoverage | null;
        type?: 'normal' | 'reverse';
    }
): string {
    if (value == null || !Number.isFinite(value)) return '';

    const display = formatAnalyticalMetricDisplay({
        value,
        status: options?.status,
        coverage: options?.coverage,
        kind: "percent",
    });

    if (display.pending || display.text === "—" || display.text === "…") {
        return '';
    }

    return getPercentColor(value, options?.type ?? 'normal');
}
