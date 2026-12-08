import type { AnalyticalDiagnosticsSnapshot } from "@/lib/analytics/service/types";

type DiagnosticsState = {
    krUpstreamFetches: number;
    matchingRuns: number;
    visitsProcessed: number;
    visitMkbProcessed: number;
    processCacheHits: number;
    processCacheMisses: number;
    krCacheHits: number;
    krCacheMisses: number;
    processMs: number;
    estimatedProcessCacheBytes: number;
};

const GLOBAL_KEY = "__easymedAnalyticsDiagnostics__";

type GlobalWithDiagnostics = typeof globalThis & {
    [GLOBAL_KEY]?: DiagnosticsState;
};

function emptyState(): DiagnosticsState {
    return {
        krUpstreamFetches: 0,
        matchingRuns: 0,
        visitsProcessed: 0,
        visitMkbProcessed: 0,
        processCacheHits: 0,
        processCacheMisses: 0,
        krCacheHits: 0,
        krCacheMisses: 0,
        processMs: 0,
        estimatedProcessCacheBytes: 0,
    };
}

function getState(): DiagnosticsState {
    const globalStore = globalThis as GlobalWithDiagnostics;
    if (!globalStore[GLOBAL_KEY]) {
        globalStore[GLOBAL_KEY] = emptyState();
    }
    return globalStore[GLOBAL_KEY]!;
}

/** Process-wide diagnostic counters (no PHI / credentials). */
export const analyticsDiagnostics = {
    reset() {
        const state = getState();
        Object.assign(state, emptyState());
    },

    incr(field: keyof DiagnosticsState, by = 1) {
        const state = getState();
        state[field] = (state[field] ?? 0) + by;
    },

    set(field: keyof DiagnosticsState, value: number) {
        getState()[field] = value;
    },

    snapshot(): AnalyticalDiagnosticsSnapshot {
        const state = getState();
        return { ...state };
    },

    /**
     * Rough UTF-16 byte estimate for a JSON-serializable value.
     * Used only for memory diagnostics — not a precise heap measurement.
     */
    estimateJsonBytes(value: unknown): number {
        try {
            return JSON.stringify(value)?.length * 2 || 0;
        } catch {
            return 0;
        }
    },
};
