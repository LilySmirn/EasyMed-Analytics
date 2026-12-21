import assert from "node:assert/strict";
import test from "node:test";
import {
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "../metrics/definitions/oukr.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "./aggregateBy.js";
import { resolveMetricDependencies } from "./dependencies.js";
import { METRIC_VISIT_COUNT } from "./visitCountMetric.js";
import {
    METRIC_ASSIGNED_TOTAL,
    METRIC_AVG_ASSIGNMENTS_PER_VISIT,
    METRIC_VISITS_WITHOUT_ASSIGNMENTS,
} from "../metrics/definitions/assignments.js";
import { METRIC_ASSIGNED_BEYOND_KR } from "../metrics/definitions/assignedBeyondKr.js";

function visit(overrides = {}) {
    return {
        id: "v1",
        visitType: "primary",
        dateIso: "2026-10-15",
        employeeId: "org1:1",
        organizationKey: "organization1",
        specialty: "Терапевт",
        mkbCodes: ["K07", "K05.0"],
        services: [],
        ...overrides,
    };
}

function mkbUnit(overrides = {}) {
    return {
        visitId: "v1",
        mkbCode: "K07",
        status: "ok",
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: "r1",
        recommendationTitle: "R1",
        selection: null,
        measures: [],
        unmatchedVisitServices: [],
        metrics: {
            [METRIC_OUKR]: 4,
            [METRIC_OUKR_ASSIGNABILITY]: 50,
        },
        oukr: 4,
        matchedRequired: 2,
        appointmentOukrPercent: 50,
        availability: [],
        ...overrides,
    };
}

test("resolveMetricDependencies detects KR-free visitCount", () => {
    const deps = resolveMetricDependencies([METRIC_VISIT_COUNT]);
    assert.equal(deps.needsClinicalRecommendations, false);
    assert.equal(deps.needsMatching, false);
});

test("resolveMetricDependencies marks OUKR as KR-dependent", () => {
    const deps = resolveMetricDependencies([METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY]);
    assert.equal(deps.needsClinicalRecommendations, true);
    assert.equal(deps.needsMatching, true);
});

test("grouping by nosology / doctor / specialty reuses the same units without formulas", () => {
    const visits = [
        visit({ id: "a", employeeId: "org1:1", specialty: "Терапевт", mkbCodes: ["K07"] }),
        visit({ id: "b", employeeId: "org1:2", specialty: "Хирург", mkbCodes: ["K07"] }),
        visit({
            id: "c",
            employeeId: "org1:1",
            specialty: "Терапевт",
            mkbCodes: ["I11.9"],
        }),
    ];

    const cache = new Map([
        ["a||K07", mkbUnit({ visitId: "a", mkbCode: "K07", oukr: 4, metrics: { [METRIC_OUKR]: 4, [METRIC_OUKR_ASSIGNABILITY]: 25 }, appointmentOukrPercent: 25 })],
        ["b||K07", mkbUnit({ visitId: "b", mkbCode: "K07", oukr: 2, metrics: { [METRIC_OUKR]: 2, [METRIC_OUKR_ASSIGNABILITY]: 50 }, appointmentOukrPercent: 50 })],
        ["c||I11.9", mkbUnit({ visitId: "c", mkbCode: "I11.9", oukr: 8, metrics: { [METRIC_OUKR]: 8, [METRIC_OUKR_ASSIGNABILITY]: 100 }, appointmentOukrPercent: 100 })],
    ]);

    const lookupVisitMkb = (visitId, mkbCode) =>
        cache.get(`${visitId}||${String(mkbCode).toUpperCase()}`) ?? null;

    const units = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb,
        lookupVisit: () => null,
    });
    assert.equal(units.length, 3);

    const byNosology = aggregateAnalyticalUnits(units, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
    });
    const k07 = byNosology.find((row) => row.key === "K07");
    assert.equal(k07?.metrics[METRIC_OUKR], 6);
    assert.equal(k07?.metrics[METRIC_OUKR_ASSIGNABILITY], 37.5);

    const visitUnits = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb,
        lookupVisit: (visitId) => ({
            visitId,
            status: "ok",
            metrics: { [METRIC_OUKR]: visitId === "a" ? 4 : visitId === "b" ? 2 : 8 },
            oukr: visitId === "a" ? 4 : visitId === "b" ? 2 : 8,
            matchedRequired: 0,
            appointmentOukrPercent: null,
            diagnoses: [],
            measures: [],
            unmatchedVisitServices: [],
            coverage: {
                diagnosesTotal: 1,
                diagnosesReady: 1,
                diagnosesPending: 0,
                diagnosesMissingKr: 0,
                diagnosesError: 0,
                fallback: 0,
            },
            availability: [],
            visitType: "primary",
            source: {
                dateIso: null,
                employeeId: null,
                organizationKey: null,
                specialty: null,
                services: [],
                mkbCodes: [],
            },
        }),
    });

    const byDoctor = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_OUKR],
    });
    const doctor1 = byDoctor.find((row) => row.key === "org1:1");
    assert.equal(doctor1?.metrics[METRIC_OUKR], 12);

    const bySpecialty = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "specialty",
        metrics: [METRIC_OUKR],
    });
    const therapy = bySpecialty.find((row) => row.labels.specialty === "Терапевт");
    assert.equal(therapy?.metrics[METRIC_OUKR], 12);
});

test("visitCount aggregates without KR units", () => {
    const visits = [visit({ id: "a" }), visit({ id: "b" }), visit({ id: "c" })];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) => ({
            visitId,
            status: "ok",
            metrics: { [METRIC_VISIT_COUNT]: 1 },
            oukr: null,
            matchedRequired: null,
            appointmentOukrPercent: null,
            diagnoses: [],
            measures: [],
            unmatchedVisitServices: [],
            coverage: {
                diagnosesTotal: 0,
                diagnosesReady: 0,
                diagnosesPending: 0,
                diagnosesMissingKr: 0,
                diagnosesError: 0,
                fallback: 0,
            },
            availability: [],
            visitType: null,
            source: {
                dateIso: null,
                employeeId: null,
                organizationKey: null,
                specialty: null,
                services: [],
                mkbCodes: [],
            },
        }),
    });

    const totals = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [METRIC_VISIT_COUNT],
    });
    assert.equal(totals[0]?.metrics[METRIC_VISIT_COUNT], 3);
});

test("canonical MKB casing merges k07 and K07 into one nosology bucket", () => {
    const visits = [
        visit({ id: "a", mkbCodes: ["k07"] }),
        visit({ id: "b", mkbCodes: ["K07"] }),
    ];
    const cache = new Map([
        ["a||K07", mkbUnit({ visitId: "a", oukr: 3, metrics: { [METRIC_OUKR]: 3 } })],
        ["b||K07", mkbUnit({ visitId: "b", oukr: 5, metrics: { [METRIC_OUKR]: 5 } })],
    ]);
    const units = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) =>
            cache.get(`${visitId}||${String(mkbCode).toUpperCase()}`) ?? null,
        lookupVisit: () => null,
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].metrics[METRIC_OUKR], 8);
});

function serviceLine(id, overrides = {}) {
    return {
        id,
        serviceId: "org1:10",
        serviceSourceId: "10",
        qty: 4,
        price: "0",
        code: "",
        name: "Услуга",
        ...overrides,
    };
}

test("assignment metrics count lines, keep duplicates, ignore qty and technical rows", () => {
    const visits = [
        visit({
            id: "a",
            mkbCodes: ["K07"],
            services: [
                serviceLine("a-1"),
                serviceLine("a-2"),
                serviceLine("a-tech", { serviceId: "org1:0", serviceSourceId: "0", qty: 0 }),
            ],
        }),
        visit({
            id: "b",
            mkbCodes: ["K07"],
            employeeId: "org1:2",
            services: [],
        }),
    ];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) => ({
            visitId,
            status: "ok",
            metrics: {},
            oukr: null,
            matchedRequired: null,
            appointmentOukrPercent: null,
            diagnoses: [],
            measures: [],
            unmatchedVisitServices: [],
            coverage: {
                diagnosesTotal: 0,
                diagnosesReady: 0,
                diagnosesPending: 0,
                diagnosesMissingKr: 0,
                diagnosesError: 0,
                fallback: 0,
            },
            availability: [],
            visitType: null,
            source: { services: [], mkbCodes: [] },
        }),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [
            METRIC_ASSIGNED_TOTAL,
            METRIC_AVG_ASSIGNMENTS_PER_VISIT,
            METRIC_VISITS_WITHOUT_ASSIGNMENTS,
        ],
    });
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_TOTAL], 2);
    assert.equal(rows[0].metrics[METRIC_AVG_ASSIGNMENTS_PER_VISIT], 1);
    assert.equal(rows[0].metrics[METRIC_VISITS_WITHOUT_ASSIGNMENTS], 1);
});

test("empty assignment selection aggregates to null", () => {
    const rows = aggregateAnalyticalUnits([], {
        groupBy: "none",
        metrics: [
            METRIC_ASSIGNED_TOTAL,
            METRIC_AVG_ASSIGNMENTS_PER_VISIT,
            METRIC_VISITS_WITHOUT_ASSIGNMENTS,
        ],
    });
    assert.equal(rows.length, 0);
});

test("multi-MKB visit contributes full assignments to each nosology and once per doctor", () => {
    const visits = [
        visit({
            id: "multi",
            mkbCodes: ["K04.5", "K04.0"],
            services: [serviceLine("s1"), serviceLine("s2"), serviceLine("s3")],
        }),
    ];

    const mkbUnits = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) => ({
            visitId,
            mkbCode,
            status: "pending",
            metrics: {},
        }),
        lookupVisit: () => null,
    });
    const nosologyRows = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "nosology",
        metrics: [METRIC_ASSIGNED_TOTAL, METRIC_VISITS_WITHOUT_ASSIGNMENTS],
    });
    assert.equal(nosologyRows.length, 2);
    for (const row of nosologyRows) {
        assert.equal(row.metrics[METRIC_ASSIGNED_TOTAL], 3);
        assert.equal(row.metrics[METRIC_VISITS_WITHOUT_ASSIGNMENTS], 0);
    }

    const visitUnits = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: () => ({ visitId: "multi", status: "pending", metrics: {} }),
    });
    const doctorRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_ASSIGNED_TOTAL, METRIC_AVG_ASSIGNMENTS_PER_VISIT],
    });
    assert.equal(doctorRows.length, 1);
    assert.equal(doctorRows[0].metrics[METRIC_ASSIGNED_TOTAL], 3);
    assert.equal(doctorRows[0].metrics[METRIC_AVG_ASSIGNMENTS_PER_VISIT], 3);
});

test("assignment metrics stay available while KR units are pending", () => {
    const visits = [
        visit({
            id: "p",
            mkbCodes: ["K07"],
            services: [serviceLine("p1")],
        }),
    ];
    const units = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: () => ({ visitId: "p", mkbCode: "K07", status: "pending", metrics: {} }),
        lookupVisit: () => null,
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_ASSIGNED_TOTAL],
    });
    assert.equal(rows[0].metrics[METRIC_OUKR], null);
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_TOTAL], 1);
    assert.equal(rows[0].status, "pending");
    assert.equal(rows[0].metricStatuses?.[METRIC_ASSIGNED_TOTAL], "ok");
    assert.equal(rows[0].metricStatuses?.[METRIC_OUKR], "pending");
});

function visitUnit(visitId, status, metrics = {}) {
    return {
        visitId,
        status,
        metrics,
        oukr: metrics[METRIC_OUKR] ?? null,
        matchedRequired: metrics[METRIC_OUKR] ?? null,
        appointmentOukrPercent: metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
        diagnoses: [],
        measures: [],
        unmatchedVisitServices: [],
        coverage: {
            diagnosesTotal: 1,
            diagnosesReady: status === "pending" ? 0 : 1,
            diagnosesPending: status === "pending" ? 1 : 0,
            diagnosesMissingKr: status === "missing-kr" ? 1 : 0,
            diagnosesError: status === "error" ? 1 : 0,
            fallback: 0,
        },
        availability: [],
        visitType: "primary",
        source: {
            dateIso: null,
            employeeId: null,
            organizationKey: null,
            specialty: null,
            services: [],
            mkbCodes: [],
        },
    };
}

test("complete KR coverage marks the group ok and counts calculated units", () => {
    const visits = [visit({ id: "a" }), visit({ id: "b" })];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) =>
            visitUnit(visitId, "ok", {
                [METRIC_OUKR]: 2,
                [METRIC_ASSIGNED_BEYOND_KR]: 0,
            }),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [METRIC_OUKR, METRIC_ASSIGNED_BEYOND_KR],
        grain: "visit",
    });
    assert.equal(rows[0].status, "ok");
    assert.equal(rows[0].coverage.calculated, 2);
    assert.equal(rows[0].coverage.pending, 0);
    assert.equal(rows[0].metrics[METRIC_OUKR], 4);
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], 0);
});

test("missing KR after processing stays partial and does not block completion", () => {
    const visits = [
        visit({ id: "ok-1", specialty: "Ортопед" }),
        visit({ id: "ok-2", specialty: "Ортопед" }),
        visit({ id: "miss-1", specialty: "Ортопед" }),
    ];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) =>
            visitId.startsWith("ok")
                ? visitUnit(visitId, "ok", {
                      [METRIC_OUKR]: 3,
                      [METRIC_ASSIGNED_BEYOND_KR]: 38,
                  })
                : visitUnit(visitId, "missing-kr"),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "specialty",
        metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY, METRIC_ASSIGNED_BEYOND_KR],
        grain: "visit",
    });
    assert.equal(rows[0].coverage.pending, 0);
    assert.equal(rows[0].coverage.ready, 3);
    assert.equal(rows[0].coverage.calculated, 2);
    assert.equal(rows[0].coverage.missingKr, 1);
    assert.equal(rows[0].status, "partial");
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], 76);
    assert.equal(rows[0].metricStatuses?.[METRIC_OUKR], "partial");
});

test("all missing KR is unavailable, not a zero result", () => {
    const visits = [visit({ id: "m1" }), visit({ id: "m2" })];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) => visitUnit(visitId, "missing-kr"),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [METRIC_ASSIGNED_BEYOND_KR],
        grain: "visit",
    });
    assert.equal(rows[0].status, "missing-kr");
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], null);
    assert.equal(rows[0].coverage.calculated, 0);
});

test("inapplicable assignability is not treated as incomplete data", () => {
    const visits = [visit({ id: "z1" }), visit({ id: "z2" })];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) =>
            visitUnit(visitId, "ok", {
                [METRIC_OUKR]: 0,
                [METRIC_OUKR_ASSIGNABILITY]: null,
            }),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
        grain: "visit",
    });
    assert.equal(rows[0].status, "ok");
    assert.equal(rows[0].metrics[METRIC_OUKR], 0);
    assert.equal(rows[0].metrics[METRIC_OUKR_ASSIGNABILITY], null);
    assert.equal(rows[0].coverage.calculated, 2);
    assert.equal(rows[0].metricStatuses?.[METRIC_OUKR_ASSIGNABILITY], "ok");
});

test("visit-level incomplete diagnosis coverage is partial, not ok", () => {
    const visits = [visit({ id: "full" }), visit({ id: "part" })];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) =>
            visitId === "full"
                ? visitUnit(visitId, "ok", { [METRIC_OUKR]: 5, [METRIC_ASSIGNED_BEYOND_KR]: 1 })
                : visitUnit(visitId, "partial"),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [METRIC_OUKR, METRIC_ASSIGNED_BEYOND_KR],
        grain: "visit",
    });
    assert.equal(rows[0].status, "partial");
    assert.equal(rows[0].coverage.incomplete, 1);
    assert.equal(rows[0].coverage.calculated, 1);
    assert.equal(rows[0].coverage.pending, 0);
    assert.equal(rows[0].metrics[METRIC_OUKR], 5);
});

test("KR-independent assignment metrics stay complete when KR is missing", () => {
    const visits = [
        visit({
            id: "miss",
            services: [serviceLine("s1"), serviceLine("s2")],
        }),
    ];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: () => visitUnit("miss", "missing-kr"),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [
            METRIC_ASSIGNED_TOTAL,
            METRIC_AVG_ASSIGNMENTS_PER_VISIT,
            METRIC_VISITS_WITHOUT_ASSIGNMENTS,
            METRIC_ASSIGNED_BEYOND_KR,
        ],
        grain: "visit",
    });
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_TOTAL], 2);
    assert.equal(rows[0].metricStatuses?.[METRIC_ASSIGNED_TOTAL], "ok");
    assert.equal(rows[0].metricStatuses?.[METRIC_AVG_ASSIGNMENTS_PER_VISIT], "ok");
    assert.equal(rows[0].metricStatuses?.[METRIC_VISITS_WITHOUT_ASSIGNMENTS], "ok");
    assert.equal(rows[0].metricStatuses?.[METRIC_ASSIGNED_BEYOND_KR], "missing-kr");
    assert.equal(rows[0].status, "missing-kr");
});

test("processing errors keep a finished attempt incomplete rather than pending", () => {
    const visits = [visit({ id: "ok" }), visit({ id: "err" })];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) =>
            visitId === "ok"
                ? visitUnit(visitId, "ok", { [METRIC_ASSIGNED_BEYOND_KR]: 4 })
                : visitUnit(visitId, "error"),
    });
    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "none",
        metrics: [METRIC_ASSIGNED_BEYOND_KR],
        grain: "visit",
    });
    assert.equal(rows[0].status, "partial");
    assert.equal(rows[0].coverage.pending, 0);
    assert.equal(rows[0].coverage.error, 1);
    assert.equal(rows[0].coverage.calculated, 1);
    assert.equal(rows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], 4);
});
