import assert from "node:assert/strict";
import test from "node:test";
import { aggregateOukrByNosology } from "./aggregate.js";

test("sums ok contributions and keeps missing-kr as null when all missing", () => {
    const visits = [
        { id: "v1", mkbCodes: ["K07"] },
        { id: "v2", mkbCodes: ["K07"] },
        { id: "v3", mkbCodes: ["K00.0"] },
    ];

    const table = {
        "v1||K07": {
            status: "ok",
            value: 10,
            selectedViaFallback: false,
            fallbackReason: null,
            recommendationId: "a",
            recommendationTitle: "A",
        },
        "v2||K07": {
            status: "ok",
            value: 0,
            selectedViaFallback: true,
            fallbackReason: "no-matches",
            recommendationId: "b",
            recommendationTitle: "B",
        },
        "v3||K00.0": {
            status: "missing-kr",
            value: null,
            selectedViaFallback: false,
            fallbackReason: null,
            recommendationId: null,
            recommendationTitle: null,
        },
    };

    const metrics = aggregateOukrByNosology(
        visits,
        (visitId, mkbCode) => table[`${visitId}||${mkbCode}`]
    );

    const k07 = metrics.find((item) => item.mkbCode === "K07");
    const k00 = metrics.find((item) => item.mkbCode === "K00.0");

    assert.equal(k07?.oukr, 10);
    assert.equal(k07?.oukrStatus, "ok");
    assert.equal(k07?.oukrCoverage.fallback, 1);
    // oukr=0 contribution has no assignability percent; only the 10-oukr visit is averaged
    // but without matchedRequired/percent fields the legacy shape yields null average.
    assert.equal(k00?.oukr, null);
    assert.equal(k00?.oukrStatus, "missing-kr");
    assert.equal(k00?.assignedOUKRAvg, null);
});

test("partial status when some contributions are still pending", () => {
    const visits = [
        { id: "v1", mkbCodes: ["A01"] },
        { id: "v2", mkbCodes: ["A01"] },
    ];

    const metrics = aggregateOukrByNosology(visits, (visitId) => {
        if (visitId === "v1") {
            return {
                status: "ok",
                value: 5,
                selectedViaFallback: false,
                fallbackReason: null,
                recommendationId: "x",
                recommendationTitle: "X",
            };
        }
        return null;
    });

    assert.equal(metrics[0]?.oukr, 5);
    assert.equal(metrics[0]?.oukrStatus, "partial");
    assert.equal(metrics[0]?.oukrCoverage.pending, 1);
});

test("does not double-count the same visit for one MKB", () => {
    const visits = [{ id: "v1", mkbCodes: ["B01", "B01"] }];
    const metrics = aggregateOukrByNosology(visits, () => ({
        status: "ok",
        value: 3,
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: "x",
        recommendationTitle: "X",
    }));

    assert.equal(metrics[0]?.oukr, 3);
    assert.equal(metrics[0]?.oukrCoverage.total, 1);
});
