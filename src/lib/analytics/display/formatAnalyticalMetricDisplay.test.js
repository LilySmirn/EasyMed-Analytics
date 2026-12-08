import assert from "node:assert/strict";
import test from "node:test";
import {
    formatAnalyticalMetricDisplay,
    normalizeAnalyticalDisplayStatus,
} from "./formatAnalyticalMetricDisplay.js";

test("normalizeAnalyticalDisplayStatus maps empty → missing-kr", () => {
    assert.equal(normalizeAnalyticalDisplayStatus("empty"), "missing-kr");
    assert.equal(normalizeAnalyticalDisplayStatus("ok"), "ok");
    assert.equal(normalizeAnalyticalDisplayStatus(undefined), null);
});

test("pending always renders ellipsis, never a dash", () => {
    const pending = formatAnalyticalMetricDisplay({
        value: null,
        status: "pending",
        kind: "percent",
    });
    assert.equal(pending.text, "…");
    assert.equal(pending.pending, true);

    const inferred = formatAnalyticalMetricDisplay({
        value: null,
        status: null,
        kind: "count",
    });
    assert.equal(inferred.text, "…");
});

test("ready percent uses shared formatter without space before %", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 1.7937,
            status: "ok",
            kind: "percent",
        }).text,
        "1,79%"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 5.7209,
            status: "ok",
            kind: "percent",
        }).text,
        "5,72%"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 0,
            status: "ok",
            kind: "percent",
        }).text,
        "0%"
    );
});

test("ready count keeps numeric zero", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 0,
            status: "ok",
            kind: "count",
        }).text,
        "0"
    );
});

test("partial with value adds asterisk and coverage hint", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 50,
        status: "partial",
        kind: "percent",
        coverage: { ready: 3, total: 10 },
    });
    assert.equal(result.text, "50%*");
    assert.match(result.title ?? "", /3 из 10/);
});

test("partial without value uses dash with designation", () => {
    const result = formatAnalyticalMetricDisplay({
        value: null,
        status: "partial",
        kind: "count",
        coverage: { ready: 1, total: 4 },
    });
    assert.equal(result.text, "—*");
    assert.match(result.title ?? "", /1 из 4/);
});

test("missing-kr and error use dash with explanation", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "missing-kr",
            kind: "count",
        }).text,
        "—"
    );
    assert.match(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "missing-kr",
            kind: "count",
        }).title ?? "",
        /отсутствуют/i
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "error",
            kind: "percent",
        }).text,
        "—"
    );
});

test("undefined percent (ready + null) is a dash", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "ok",
            kind: "percent",
        }).text,
        "—"
    );
});
