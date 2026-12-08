/**
 * Cache / algorithm version stamps for analytics process results.
 * Bump when invalidating all derived process caches is required.
 */

/** Domain processing algorithm (KR selection, matching, dedupe, rollup). */
export const PROCESS_ALGORITHM_VERSION = "process-v1";

/** Registered metric formulas that affect individual / aggregate values. */
export const FORMULA_VERSION = "formulas-v1";

/** On-disk / in-memory cache record shape for processed visits. */
export const CACHE_STRUCTURE_VERSION = "cache-v3";

/** Composite stamp embedded in process-cache keys and meta. */
export const PROCESS_CACHE_VERSION = [
    PROCESS_ALGORITHM_VERSION,
    FORMULA_VERSION,
    CACHE_STRUCTURE_VERSION,
].join("|");
