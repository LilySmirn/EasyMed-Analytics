import {
    computeOukrDeviationIndividual,
} from "../../formulas/oukrDeviation.js";
import { metricRegistry } from "../registry.js";

export const METRIC_OUKR_DEVIATION = "oukrDeviation";

/**
 * Register «Отклонение ОУКР».
 * Safe to call multiple times (idempotent overwrite).
 *
 * Individual value is oukr − matchedRequired on visit×MKB or visit-level units.
 * Aggregation sums only units where both components are available.
 */
export function registerOukrDeviationMetric(registry = metricRegistry) {
    registry.register({
        id: METRIC_OUKR_DEVIATION,
        label: "Отклонение ОУКР",
        level: "visit-mkb",
        requires: ["visit", "diagnoses", "assignments", "clinicalRecommendations", "matching"],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: {
            requiredDependencies: ["clinicalRecommendations", "matching"],
        },
        computeIndividual: (unit) => computeOukrDeviationIndividual(unit, METRIC_OUKR_DEVIATION),
    });
}

registerOukrDeviationMetric();
