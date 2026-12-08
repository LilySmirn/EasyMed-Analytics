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
