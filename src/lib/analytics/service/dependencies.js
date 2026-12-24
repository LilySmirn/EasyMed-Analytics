import { metricRegistry } from "../metrics/registry.js";

/**
 * @typedef {import("../process/types.ts").DataDependencyKind} DataDependencyKind
 */

/**
 * Resolve union of data dependencies for requested metric ids.
 * Unknown metric ids are ignored (caller may still request them later).
 *
 * @param {string[]} metricIds
 * @returns {{
 *   metrics: import("../metrics/types.ts").MetricDefinition[],
 *   requires: Set<DataDependencyKind>,
 *   needsClinicalRecommendations: boolean,
 *   needsMatching: boolean,
 *   needsFinance: boolean,
 * }}
 */
export function resolveMetricDependencies(metricIds) {
    /** @type {import("../metrics/types.ts").MetricDefinition[]} */
    const metrics = [];
    /** @type {Set<DataDependencyKind>} */
    const requires = new Set();

    for (const id of metricIds ?? []) {
        const definition = metricRegistry.get(id);
        if (!definition) continue;
        metrics.push(definition);
        for (const dep of definition.requires ?? []) {
            requires.add(dep);
        }
    }

    return {
        metrics,
        requires,
        needsClinicalRecommendations: requires.has("clinicalRecommendations"),
        needsMatching: requires.has("matching"),
        needsFinance: requires.has("finance"),
    };
}

/**
 * Default grain for a grouping.
 * @param {import("./types.ts").AnalyticalGroupBy | undefined} groupBy
 * @returns {import("./types.ts").AnalyticalGrain}
 */
export function defaultGrainForGroupBy(groupBy) {
    if (groupBy === "nosology" || groupBy === "doctor-within-nosology") {
        return "visit-mkb";
    }
    return "visit";
}
