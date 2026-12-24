import {
    computeLostRevenueIndividual,
    METRIC_LOST_REVENUE,
} from "../../formulas/lostRevenue.js";
import { metricRegistry } from "../registry.js";

export { METRIC_LOST_REVENUE };

/**
 * Register «Потерянная выручка».
 * Safe to call multiple times (idempotent overwrite).
 *
 * Individual value uses already processed required measures and the organization
 * price list. Aggregation sums available known-price amounts; units without a
 * calculated value are excluded. An empty group stays null, not 0.
 */
export function registerLostRevenueMetric(registry = metricRegistry) {
    registry.register({
        id: METRIC_LOST_REVENUE,
        label: "Потерянная выручка",
        level: "visit-mkb",
        requires: [
            "visit",
            "diagnoses",
            "assignments",
            "clinicalRecommendations",
            "matching",
            "finance",
        ],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: {
            requiredDependencies: ["clinicalRecommendations", "matching", "finance"],
            allowPartialDiagnosisCoverage: true,
        },
        computeIndividual: computeLostRevenueIndividual,
    });
}

registerLostRevenueMetric();
