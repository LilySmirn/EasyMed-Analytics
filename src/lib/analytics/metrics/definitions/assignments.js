import {
    computeVisitAssignedTotal,
    computeVisitWithoutAssignments,
} from "../../formulas/countRegisteredAssignments.js";
import { metricRegistry } from "../registry.js";

export const METRIC_ASSIGNED_TOTAL = "assignedTotal";
export const METRIC_AVG_ASSIGNMENTS_PER_VISIT = "avgAssignmentsPerVisit";
export const METRIC_VISITS_WITHOUT_ASSIGNMENTS = "visitsWithoutAssignments";

export const ASSIGNMENT_METRIC_IDS = [
    METRIC_ASSIGNED_TOTAL,
    METRIC_AVG_ASSIGNMENTS_PER_VISIT,
    METRIC_VISITS_WITHOUT_ASSIGNMENTS,
];

/**
 * Register KR-independent assignment metrics.
 * Safe to call multiple times (idempotent overwrite).
 *
 * Individual grain is the visit: nosology / doctor-within-nosology aggregation
 * still uses full visit assignments for every unique visit with that ICD code.
 */
export function registerAssignmentMetrics(registry = metricRegistry) {
    registry.register({
        id: METRIC_ASSIGNED_TOTAL,
        label: "Назначено всего",
        level: "visit",
        requires: ["visit", "assignments"],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: { requiredDependencies: ["assignments"] },
        computeIndividual: computeVisitAssignedTotal,
    });

    registry.register({
        id: METRIC_AVG_ASSIGNMENTS_PER_VISIT,
        label: "Ср. назначаемость на приём",
        level: "visit",
        requires: ["visit", "assignments"],
        aggregation: "arithmeticMean",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: { requiredDependencies: ["assignments"] },
        // Per-visit sample is the assignment count; visits without assignments contribute 0.
        computeIndividual: computeVisitAssignedTotal,
    });

    registry.register({
        id: METRIC_VISITS_WITHOUT_ASSIGNMENTS,
        label: "Приёмы без назначений",
        level: "visit",
        requires: ["visit", "assignments"],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: { requiredDependencies: ["assignments"] },
        computeIndividual: computeVisitWithoutAssignments,
    });
}

registerAssignmentMetrics();
