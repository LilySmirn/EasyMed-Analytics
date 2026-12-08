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
