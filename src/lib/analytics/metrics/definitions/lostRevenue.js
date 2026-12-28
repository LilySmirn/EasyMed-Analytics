import {
    aggregateActualRevenueValues,
    aggregateLostRevenueValues,
    aggregatePotentialRevenueValues,
    computeActualRevenueIndividual,
    computeLostRevenueIndividual,
    computePotentialRevenueIndividual,
    METRIC_ACTUAL_REVENUE,
    METRIC_LOST_REVENUE,
    METRIC_POTENTIAL_REVENUE,
} from "../../formulas/lostRevenue.js";
import { metricRegistry } from "../registry.js";

export { METRIC_ACTUAL_REVENUE, METRIC_LOST_REVENUE, METRIC_POTENTIAL_REVENUE };

const KR_REVENUE_REQUIRES = [
    "visit",
    "diagnoses",
    "assignments",
    "clinicalRecommendations",
    "matching",
    "finance",
];

const KR_REVENUE_COMPLETENESS = {
    requiredDependencies: ["clinicalRecommendations", "matching", "finance"],
    allowPartialDiagnosisCoverage: true,
};

const KR_REVENUE_NULL_POLICY = { excludeNullFromAggregate: true, includeZero: true };

/**
 * Register «Потерянная выручка» and the sibling required-KR revenue metrics.
 * Safe to call multiple times (idempotent overwrite).
 *
 * Individual value uses already processed required measures and the organization
 * price list. Aggregation sums known amounts and keeps a positive total even
 * when coverage is incomplete. A zero total is shown only when every unit is
 * a complete calculation; unknown cost, unavailable KR, or an incomplete
 * numeric 0 yields null. Units without catalog services are excluded.
 * An empty group stays null, not 0.
 */
export function registerLostRevenueMetric(registry = metricRegistry) {
    registry.register({
        id: METRIC_LOST_REVENUE,
        label: "Потерянная выручка",
        level: "visit-mkb",
        requires: KR_REVENUE_REQUIRES,
        aggregation: "sum",
        nullPolicy: KR_REVENUE_NULL_POLICY,
        completeness: KR_REVENUE_COMPLETENESS,
        computeIndividual: computeLostRevenueIndividual,
        aggregate: aggregateLostRevenueValues,
    });
    registry.register({
        id: METRIC_POTENTIAL_REVENUE,
        label: "Потенциальная выручка",
        level: "visit-mkb",
        requires: KR_REVENUE_REQUIRES,
        aggregation: "sum",
        nullPolicy: KR_REVENUE_NULL_POLICY,
        completeness: KR_REVENUE_COMPLETENESS,
        computeIndividual: computePotentialRevenueIndividual,
        aggregate: aggregatePotentialRevenueValues,
    });
    registry.register({
        id: METRIC_ACTUAL_REVENUE,
        label: "Фактическая выручка ОУКР",
        level: "visit-mkb",
        requires: KR_REVENUE_REQUIRES,
        aggregation: "sum",
        nullPolicy: KR_REVENUE_NULL_POLICY,
        completeness: KR_REVENUE_COMPLETENESS,
        computeIndividual: computeActualRevenueIndividual,
        aggregate: aggregateActualRevenueValues,
    });
}

registerLostRevenueMetric();
