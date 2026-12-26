import assert from "node:assert/strict";
import test from "node:test";
import {
    aggregateMetricValues,
    createMetricRegistry,
    metricRegistry,
} from "./registry.js";
import {
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
    registerOukrMetrics,
} from "./definitions/oukr.js";
import {
    METRIC_ASSIGNED_TOTAL,
    METRIC_AVG_ASSIGNMENTS_PER_VISIT,
    METRIC_VISITS_WITHOUT_ASSIGNMENTS,
    registerAssignmentMetrics,
} from "./definitions/assignments.js";
import {
    METRIC_ASSIGNED_BEYOND_KR,
    registerAssignedBeyondKrMetric,
} from "./definitions/assignedBeyondKr.js";
import {
    METRIC_OUKR_DEVIATION,
    registerOukrDeviationMetric,
} from "./definitions/oukrDeviation.js";
import {
    METRIC_ACTUAL_REVENUE,
    METRIC_LOST_REVENUE,
    METRIC_POTENTIAL_REVENUE,
    registerLostRevenueMetric,
} from "./definitions/lostRevenue.js";

test("default registry contains OUKR metrics", () => {
    registerOukrMetrics();
    assert.equal(metricRegistry.has(METRIC_OUKR), true);
    assert.equal(metricRegistry.has(METRIC_OUKR_ASSIGNABILITY), true);
    assert.equal(metricRegistry.get(METRIC_OUKR).aggregation, "sum");
    assert.equal(metricRegistry.get(METRIC_OUKR_ASSIGNABILITY).aggregation, "arithmeticMean");
});

test("custom non-KR metric can be registered without clinicalRecommendations", () => {
    const registry = createMetricRegistry();
    registry.register({
        id: "visitCount",
        label: "Количество приёмов",
        level: "aggregate",
        requires: ["visit"],
        aggregation: "count",
        computeIndividual: () => 1,
    });

    assert.equal(registry.has("visitCount"), true);
    assert.deepEqual(registry.get("visitCount").requires, ["visit"]);
    assert.equal(registry.get("visitCount").requires.includes("clinicalRecommendations"), false);
});

test("assignment metrics register without clinicalRecommendations", () => {
    registerAssignmentMetrics();
    assert.equal(metricRegistry.has(METRIC_ASSIGNED_TOTAL), true);
    assert.equal(metricRegistry.has(METRIC_AVG_ASSIGNMENTS_PER_VISIT), true);
    assert.equal(metricRegistry.has(METRIC_VISITS_WITHOUT_ASSIGNMENTS), true);
    assert.equal(
        metricRegistry.get(METRIC_ASSIGNED_TOTAL).requires.includes("clinicalRecommendations"),
        false
    );
    assert.equal(metricRegistry.get(METRIC_AVG_ASSIGNMENTS_PER_VISIT).aggregation, "arithmeticMean");
    assert.equal(
        aggregateMetricValues(METRIC_AVG_ASSIGNMENTS_PER_VISIT, [2, 0, 3, 1]),
        1.5
    );
});

test("assigned beyond KR registers as a KR-dependent sum metric", () => {
    registerAssignedBeyondKrMetric();
    assert.equal(metricRegistry.has(METRIC_ASSIGNED_BEYOND_KR), true);
    assert.equal(metricRegistry.get(METRIC_ASSIGNED_BEYOND_KR).aggregation, "sum");
    assert.equal(
        metricRegistry.get(METRIC_ASSIGNED_BEYOND_KR).requires.includes("clinicalRecommendations"),
        true
    );
    assert.equal(aggregateMetricValues(METRIC_ASSIGNED_BEYOND_KR, [2, 0, null, 1]), 3);
});

test("OUKR deviation registers as a KR-dependent sum metric", () => {
    registerOukrDeviationMetric();
    assert.equal(metricRegistry.has(METRIC_OUKR_DEVIATION), true);
    assert.equal(metricRegistry.get(METRIC_OUKR_DEVIATION).aggregation, "sum");
    assert.equal(
        metricRegistry.get(METRIC_OUKR_DEVIATION).requires.includes("clinicalRecommendations"),
        true
    );
    assert.equal(aggregateMetricValues(METRIC_OUKR_DEVIATION, [4, 0, null, 2]), 6);
});

test("lost revenue registers as a finance-dependent sum metric", () => {
    registerLostRevenueMetric();
    assert.equal(metricRegistry.has(METRIC_LOST_REVENUE), true);
    assert.equal(metricRegistry.get(METRIC_LOST_REVENUE).aggregation, "sum");
    assert.equal(metricRegistry.get(METRIC_LOST_REVENUE).requires.includes("finance"), true);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [1300, 0, null, 800]), 2100);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [null, null]), null);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [0, 0]), 0);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [0, null]), null);
    assert.equal(metricRegistry.has(METRIC_POTENTIAL_REVENUE), true);
    assert.equal(metricRegistry.has(METRIC_ACTUAL_REVENUE), true);
    assert.equal(metricRegistry.get(METRIC_POTENTIAL_REVENUE).aggregation, "sum");
    assert.equal(metricRegistry.get(METRIC_ACTUAL_REVENUE).requires.includes("finance"), true);
    assert.equal(aggregateMetricValues(METRIC_POTENTIAL_REVENUE, [2100, 0, null, 800]), 2900);
    assert.equal(aggregateMetricValues(METRIC_ACTUAL_REVENUE, [1300, 0, null, 800]), 2100);
    assert.equal(aggregateMetricValues(METRIC_POTENTIAL_REVENUE, [0, null]), null);
    assert.equal(aggregateMetricValues(METRIC_ACTUAL_REVENUE, [0, 0]), 0);
});

test("aggregateMetricValues uses mean for assignability and sum for oukr", () => {
    registerOukrMetrics();

    assert.equal(
        aggregateMetricValues(METRIC_OUKR, [2, 4, null, 1]),
        7
    );
    assert.equal(
        aggregateMetricValues(METRIC_OUKR_ASSIGNABILITY, [75, 100, 50, 0, null]),
        56.25
    );
});
