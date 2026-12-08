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
};

export type AnalyticalDisplayResult = {
    text: string;
    title?: string;
    pending?: boolean;
};

export function normalizeAnalyticalDisplayStatus(
    status: AnalyticalDisplayStatus
): "ok" | "pending" | "partial" | "missing-kr" | "error" | null;

export function formatAnalyticalMetricDisplay(input: {
    value: number | null | undefined;
    status?: AnalyticalDisplayStatus;
    coverage?: AnalyticalDisplayCoverage | null;
    kind: "count" | "percent";
    pendingLabel?: string;
}): AnalyticalDisplayResult;
