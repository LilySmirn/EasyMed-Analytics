export type AnalyticalDisplayStatus =
    | "ok"
    | "pending"
    | "partial"
    | "missing-kr"
    | "error"
    | "empty"
    | null
    | undefined;

export type AnalyticalDisplayCoverage = {
    ready: number;
    total: number;
    missingKr?: number;
    error?: number;
    pending?: number;
    fallback?: number;
    calculated?: number;
    incomplete?: number;
    grain?: "visit" | "visit-mkb";
};

export type AnalyticalDisplayResult = {
    text: string;
    title?: string;
    pending?: boolean;
};

export function normalizeAnalyticalDisplayStatus(
    status: AnalyticalDisplayStatus
): "ok" | "pending" | "partial" | "missing-kr" | "error" | null;

export function calculatedCoverageCount(
    coverage: AnalyticalDisplayCoverage | null | undefined
): number | null;

export function isCoverageIncomplete(
    coverage: AnalyticalDisplayCoverage | null | undefined
): boolean;

export function formatAnalyticalMetricDisplay(input: {
    value: number | null | undefined;
    status?: AnalyticalDisplayStatus;
    coverage?: AnalyticalDisplayCoverage | null;
    kind: "count" | "percent" | "money";
    pendingLabel?: string;
    subject?: string;
}): AnalyticalDisplayResult;
