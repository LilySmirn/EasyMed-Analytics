// src/app/types/MetricTypes.ts
import type { MetricPolarity } from "@/utils/metricPolarity";
import type { ProgressBarVariant } from "@/components/ProgressBar";

export type Metric = {
    label: string;
    value: number;
    displayValue?: string;
    variant?: "default" | "error" | "success" | "warning" | "neutral";
    polarity?: MetricPolarity;
    /** Tooltip / hint text (e.g. LFL comparison details). */
    hint?: string;
    /** True while this metric is still being calculated. */
    pending?: boolean;
};

// Для фильтров
export type MetricFilterData = {
    label: string;
    value: number;
    count?: number;
    countDisplay?: string;
    variant?: ProgressBarVariant;
    /** When true, render a dash instead of a percentage. */
    missing?: boolean;
    /** True while this filter value is still being calculated. */
    pending?: boolean;
};

export type MetricCardData = {
    title: string;
    metrics: Metric[];
    total?: number;
    rightFilterTitle?: string;
    centralValueOnly?: boolean;
    unit?: string;
    filters?: {
        left?: MetricFilterData;
        right?: MetricFilterData;
    };
    description?: string;
    /**
     * Absolute fact label above the progress bar (excel mode without plan %).
     * When set together with planDisplay, replaces the fact%/plan number row.
     */
    factDisplay?: string;
    /** True while the fact value of this card is still being calculated. */
    factPending?: boolean;
    /** Tooltip for the fact value (incomplete OUKR coverage, etc.). */
    factHint?: string;
    /** Plan-side label; use "—" when plan is unavailable. */
    planDisplay?: string;
    /** Card has no source data in the current export. */
    dataUnavailable?: boolean;
};
