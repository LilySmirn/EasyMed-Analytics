import { arithmeticMean, sum } from "../aggregation/index.js";

/**
 * @typedef {import("./types.ts").MetricDefinition} MetricDefinition
 * @typedef {import("./types.ts").MetricRegistry} MetricRegistry
 */

/** @type {Map<string, MetricDefinition>} */
const definitions = new Map();

/**
 * @returns {MetricRegistry}
 */
export function createMetricRegistry() {
    /** @type {Map<string, MetricDefinition>} */
    const local = new Map();

    return {
        register(definition) {
            if (!definition?.id) {
                throw new Error("MetricDefinition.id is required");
            }
            local.set(definition.id, definition);
        },
        get(id) {
            return local.get(id);
        },
        list() {
            return Array.from(local.values());
        },
        has(id) {
            return local.has(id);
        },
    };
}

/** Process-wide default registry used by the analytics core. */
export const metricRegistry = {
    /**
     * @param {MetricDefinition} definition
     */
    register(definition) {
        if (!definition?.id) {
            throw new Error("MetricDefinition.id is required");
        }
        definitions.set(definition.id, definition);
    },
    /**
     * @param {string} id
     */
    get(id) {
        return definitions.get(id);
    },
    list() {
        return Array.from(definitions.values());
    },
    /**
     * @param {string} id
     */
    has(id) {
        return definitions.has(id);
    },
};

/**
 * Aggregate individual metric values according to the definition.
 *
 * @param {string | MetricDefinition} metricOrId
 * @param {Array<number | null | undefined>} values
 * @param {unknown[]} [units]
 * @returns {number | null}
 */
export function aggregateMetricValues(metricOrId, values, units) {
    const definition =
        typeof metricOrId === "string" ? metricRegistry.get(metricOrId) : metricOrId;
    if (!definition) {
        throw new Error(
            `Unknown metric: ${typeof metricOrId === "string" ? metricOrId : "<anonymous>"}`
        );
    }

    if (typeof definition.aggregate === "function") {
        return definition.aggregate(values, units);
    }

    const includeZero = definition.nullPolicy?.includeZero !== false;
    const excludeNull = definition.nullPolicy?.excludeNullFromAggregate !== false;

    /** @type {number[]} */
    const samples = [];
    for (const value of values) {
        if (value == null || !Number.isFinite(value)) {
            if (!excludeNull) {
                // reserved for future null→0 policies
            }
            continue;
        }
        if (value === 0 && !includeZero) continue;
        samples.push(value);
    }

    switch (definition.aggregation) {
        case "sum":
            return sum(samples);
        case "count":
            return samples.length;
        case "arithmeticMean":
            return arithmeticMean(samples);
        case "percent":
            return arithmeticMean(samples);
        case "ratioOfSums":
        case "weightedMean":
        case "periodComparison":
        case "countUnique":
        case "countWhere":
        case "custom":
            throw new Error(
                `Metric "${definition.id}" uses aggregation "${definition.aggregation}" and must provide a custom aggregate()`
            );
        default:
            throw new Error(`Unsupported aggregation: ${definition.aggregation}`);
    }
}

/**
 * Compute individual metric values for a unit into a plain map.
 *
 * @param {unknown} unit
 * @param {string[]} [metricIds]
 * @returns {Record<string, number | null>}
 */
export function computeUnitMetrics(unit, metricIds) {
    const ids =
        metricIds ??
        metricRegistry
            .list()
            .filter((metric) => metric.level === "visit-mkb" || metric.level === "visit")
            .map((metric) => metric.id);

    /** @type {Record<string, number | null>} */
    const result = {};
    for (const id of ids) {
        const definition = metricRegistry.get(id);
        if (!definition) continue;
        result[id] = definition.computeIndividual(unit);
    }
    return result;
}
