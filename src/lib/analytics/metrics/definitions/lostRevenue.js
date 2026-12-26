import {
    aggregateLostRevenueValues,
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
 * price list. Aggregation sums known amounts and keeps a positive total even
 * when coverage is incomplete. A zero total is shown only when every unit is
 * a complete calculation; unknown cost, unavailable KR, or an incomplete
 * numeric 0 yields null. An empty group stays null, not 0.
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
        aggregate: aggregateLostRevenueValues,
    });
}

registerLostRevenueMetric();
