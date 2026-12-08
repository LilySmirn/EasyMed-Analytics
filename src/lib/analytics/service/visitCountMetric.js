import { metricRegistry } from "../metrics/registry.js";

/**
 * Test / infrastructure metric: counts visits without KR or matching.
 * Not exposed in product UI — used to verify KR-independent calculation paths.
 */
export const METRIC_VISIT_COUNT = "visitCount";

export function registerVisitCountMetric(registry = metricRegistry) {
    registry.register({
        id: METRIC_VISIT_COUNT,
        label: "Количество приёмов",
        level: "visit",
        requires: ["visit"],
        aggregation: "count",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: { requiredDependencies: [] },
        computeIndividual: () => 1,
        aggregate: (values) => {
            let total = 0;
            for (const value of values ?? []) {
                if (value == null || !Number.isFinite(value)) continue;
                total += 1;
            }
            return total;
        },
    });
}

registerVisitCountMetric();
