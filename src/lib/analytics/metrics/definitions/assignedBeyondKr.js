import { computeAssignedBeyondKr } from "../../formulas/countAssignedBeyondKr.js";
import { metricRegistry } from "../registry.js";

export const METRIC_ASSIGNED_BEYOND_KR = "assignedBeyondKr";

/**
 * Register «Назначено сверх КР».
 * Safe to call multiple times (idempotent overwrite).
 *
 * visit×MKB: unmatched assignments against the selected KR of that diagnosis.
 * visit: unmatched assignments against any selected KR of the visit.
 */
export function registerAssignedBeyondKrMetric(registry = metricRegistry) {
    registry.register({
        id: METRIC_ASSIGNED_BEYOND_KR,
        label: "Назначено сверх КР",
        level: "visit-mkb",
        requires: ["visit", "diagnoses", "assignments", "clinicalRecommendations", "matching"],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: {
            requiredDependencies: ["clinicalRecommendations", "matching"],
        },
        computeIndividual: (unit) => computeAssignedBeyondKr(unit, METRIC_ASSIGNED_BEYOND_KR),
    });
}

registerAssignedBeyondKrMetric();
