import assert from "node:assert/strict";
import test from "node:test";
import { aggregateOukrByNosology } from "./aggregate.js";

function okContribution({
    oukr,
    matchedRequired,
    appointmentOukrPercent,
    selectedViaFallback = false,
}) {
    return {
        status: "ok",
        value: oukr,
        oukr,
        matchedRequired,
        appointmentOukrPercent,
        selectedViaFallback,
        fallbackReason: selectedViaFallback ? "no-matches" : null,
        recommendationId: "cr",
        recommendationTitle: "CR",
    };
}

test("average of percents differs from ratio of summed matched/oukr", () => {
    // 6/8, 8/8, 2/4, 0/4 → mean 56.25%; ratio of sums (16/24)=66.66…%
    const visits = [
        { id: "v1", mkbCodes: ["K07"] },
        { id: "v2", mkbCodes: ["K07"] },
        { id: "v3", mkbCodes: ["K07"] },
        { id: "v4", mkbCodes: ["K07"] },
    ];

    const table = {
        "v1||K07": okContribution({
            oukr: 8,
            matchedRequired: 6,
            appointmentOukrPercent: 75,
        }),
        "v2||K07": okContribution({
            oukr: 8,
            matchedRequired: 8,
            appointmentOukrPercent: 100,
        }),
        "v3||K07": okContribution({
            oukr: 4,
            matchedRequired: 2,
            appointmentOukrPercent: 50,
        }),
        "v4||K07": okContribution({
            oukr: 4,
            matchedRequired: 0,
            appointmentOukrPercent: 0,
        }),
    };

    const metrics = aggregateOukrByNosology(
        visits,
        (visitId, mkbCode) => table[`${visitId}||${mkbCode}`]
    );
    const k07 = metrics.find((item) => item.mkbCode === "K07");

    assert.equal(k07?.oukr, 24);
    assert.equal(k07?.assignedOUKRAvg, 56.25);

    const ratioOfSums = (16 / 24) * 100;
    assert.notEqual(k07?.assignedOUKRAvg, ratioOfSums);
});

test("0% visit is included in the average", () => {
    const visits = [
        { id: "v1", mkbCodes: ["A01"] },
        { id: "v2", mkbCodes: ["A01"] },
    ];
    const metrics = aggregateOukrByNosology(visits, (visitId) => {
        if (visitId === "v1") {
            return okContribution({
                oukr: 4,
                matchedRequired: 2,
                appointmentOukrPercent: 50,
            });
        }
        return okContribution({
            oukr: 4,
            matchedRequired: 0,
            appointmentOukrPercent: 0,
        });
    });

    assert.equal(metrics[0]?.assignedOUKRAvg, 25);
});

test("oukr = 0 excludes visit from assignability average", () => {
    const visits = [
        { id: "v1", mkbCodes: ["A01"] },
        { id: "v2", mkbCodes: ["A01"] },
    ];
    const metrics = aggregateOukrByNosology(visits, (visitId) => {
        if (visitId === "v1") {
            return okContribution({
                oukr: 4,
                matchedRequired: 2,
                appointmentOukrPercent: 50,
            });
        }
        return okContribution({
            oukr: 0,
            matchedRequired: 0,
            appointmentOukrPercent: null,
        });
    });

    assert.equal(metrics[0]?.oukr, 4);
    assert.equal(metrics[0]?.assignedOUKRAvg, 50);
});

test("missing KR does not become 0% assignability", () => {
    const visits = [
        { id: "v1", mkbCodes: ["A01"] },
        { id: "v2", mkbCodes: ["A01"] },
    ];
    const metrics = aggregateOukrByNosology(visits, (visitId) => {
        if (visitId === "v1") {
            return okContribution({
                oukr: 4,
                matchedRequired: 2,
                appointmentOukrPercent: 50,
            });
        }
        return {
            status: "missing-kr",
            value: null,
            oukr: null,
            matchedRequired: null,
            appointmentOukrPercent: null,
            selectedViaFallback: false,
            fallbackReason: null,
            recommendationId: null,
            recommendationTitle: null,
        };
    });

    assert.equal(metrics[0]?.assignedOUKRAvg, 50);
    assert.notEqual(metrics[0]?.assignedOUKRAvg, 25);
});

test("all missing-kr / no calculable percents → assignedOUKRAvg null (not 0)", () => {
    const visits = [{ id: "v1", mkbCodes: ["Z99"] }];
    const metrics = aggregateOukrByNosology(visits, () => ({
        status: "missing-kr",
        value: null,
        oukr: null,
        matchedRequired: null,
        appointmentOukrPercent: null,
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: null,
        recommendationTitle: null,
    }));

    assert.equal(metrics[0]?.oukrStatus, "missing-kr");
    assert.equal(metrics[0]?.assignedOUKRAvg, null);
});

test("multiple MKB on one visit produce independent averages", () => {
    const visits = [{ id: "v1", mkbCodes: ["K07", "K00.0"] }];
    const table = {
        "v1||K07": okContribution({
            oukr: 4,
            matchedRequired: 2,
            appointmentOukrPercent: 50,
        }),
        "v1||K00.0": okContribution({
            oukr: 8,
            matchedRequired: 8,
            appointmentOukrPercent: 100,
        }),
    };

    const metrics = aggregateOukrByNosology(
        visits,
        (visitId, mkbCode) => table[`${visitId}||${mkbCode}`]
    );
    const k07 = metrics.find((item) => item.mkbCode === "K07");
    const k00 = metrics.find((item) => item.mkbCode === "K00.0");

    assert.equal(k07?.assignedOUKRAvg, 50);
    assert.equal(k00?.assignedOUKRAvg, 100);
});

test("filter change re-aggregates ready contributions without recomputing values", () => {
    const allVisits = [
        { id: "v1", mkbCodes: ["A01"] },
        { id: "v2", mkbCodes: ["A01"] },
        { id: "v3", mkbCodes: ["A01"] },
    ];
    const table = {
        "v1||A01": okContribution({
            oukr: 4,
            matchedRequired: 4,
            appointmentOukrPercent: 100,
        }),
        "v2||A01": okContribution({
            oukr: 4,
            matchedRequired: 0,
            appointmentOukrPercent: 0,
        }),
        "v3||A01": okContribution({
            oukr: 4,
            matchedRequired: 2,
            appointmentOukrPercent: 50,
        }),
    };
    const lookup = (visitId, mkbCode) => table[`${visitId}||${mkbCode}`];

    const all = aggregateOukrByNosology(allVisits, lookup);
    assert.equal(all[0]?.assignedOUKRAvg, 50);

    const filtered = aggregateOukrByNosology(allVisits.slice(0, 2), lookup);
    assert.equal(filtered[0]?.assignedOUKRAvg, 50);
    assert.equal(filtered[0]?.oukr, 8);
});

test("partial status keeps partial assignability when some percents are ready", () => {
    const visits = [
        { id: "v1", mkbCodes: ["A01"] },
        { id: "v2", mkbCodes: ["A01"] },
    ];

    const metrics = aggregateOukrByNosology(visits, (visitId) => {
        if (visitId === "v1") {
            return okContribution({
                oukr: 4,
                matchedRequired: 2,
                appointmentOukrPercent: 50,
            });
        }
        return null;
    });

    assert.equal(metrics[0]?.oukrStatus, "partial");
    assert.equal(metrics[0]?.assignedOUKRAvg, 50);
});
