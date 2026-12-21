import assert from "node:assert/strict";
import test from "node:test";
import { processVisit } from "../process/processVisit.js";
import { processVisitMkb } from "../process/processVisitMkb.js";
import { METRIC_ASSIGNED_BEYOND_KR } from "../metrics/definitions/assignedBeyondKr.js";
import { computeVisitAssignedTotal } from "./countRegisteredAssignments.js";
import { computeAssignedBeyondKr } from "./countAssignedBeyondKr.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../service/aggregateBy.js";

function measure(id, title, sCode, categoryId = "required-diagnostics") {
    return {
        id,
        title,
        sCode,
        smnnCodes: [],
        evidenceCode: "",
        categoryId,
        categoryTitle: categoryId,
        isRequired: categoryId === "required-diagnostics",
        source: "examination",
        crDbId: null,
        stage: null,
        isStationary: false,
        comment: "",
        plan: "",
        duration: "",
        categoryName: null,
        appointmentType: null,
        ageLabel: null,
        groupId: null,
        isOfflabel: false,
    };
}

function candidate(id, mkbCode, measures) {
    return {
        id,
        title: `KR ${id}`,
        mkbCode,
        ageCategory: "adult",
        visitType: "primary",
        status: "active",
        source: "test",
        mkbCodes: [mkbCode],
        dateApprovement: "",
        dateReview: "",
        measures,
    };
}

function visitService(id, code, extras = {}) {
    return {
        id,
        serviceId: extras.serviceId ?? id,
        serviceSourceId: extras.serviceSourceId ?? id,
        code,
        name: extras.name ?? code,
        originalName: extras.name ?? code,
        normalizedName: extras.name ?? code,
        newName: extras.name ?? code,
        price: extras.price ?? "100",
        qty: extras.qty ?? 1,
    };
}

function visit(overrides = {}) {
    return {
        id: "v1",
        visitType: "primary",
        dateIso: "2026-10-01",
        employeeId: "doc1",
        organizationKey: "organization1",
        specialty: "Терапевт",
        mkbCodes: ["A"],
        services: [],
        ...overrides,
    };
}

test("all assignments present in KR yield 0", () => {
    const processed = processVisitMkb({
        visitId: "v-all",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "OAK"), visitService("s2", "EKG")],
        krStatus: "ok",
        candidates: [
            candidate("cr-a", "A", [measure("m1", "ОАК", "OAK"), measure("m2", "ЭКГ", "EKG")]),
        ],
    });

    assert.equal(processed.status, "ok");
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 0);
    assert.equal(computeAssignedBeyondKr(processed), 0);
});

test("some assignments absent from KR are counted", () => {
    const processed = processVisitMkb({
        visitId: "v-partial-match",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [
            visitService("s1", "OAK"),
            visitService("s2", "MASSAGE"),
            visitService("s3", "USI"),
        ],
        krStatus: "ok",
        candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
    });

    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 2);
});

test("all assignments absent from KR equal assigned total", () => {
    const services = [visitService("s1", "MASSAGE"), visitService("s2", "USI")];
    const processed = processVisitMkb({
        visitId: "v-none",
        mkbCode: "A",
        visitType: "primary",
        visitServices: services,
        krStatus: "ok",
        candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
    });

    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 2);
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], computeVisitAssignedTotal({ services }));
});

test("visit without assignments yields 0 when KR is available", () => {
    const processed = processVisitMkb({
        visitId: "v-empty",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [],
        krStatus: "ok",
        candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
    });

    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 0);
});

test("repeated records of the same unmatched service are counted separately", () => {
    const processed = processVisitMkb({
        visitId: "v-repeat",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [
            visitService("line-1", "FILL", { serviceId: "org1:884", serviceSourceId: "884" }),
            visitService("line-2", "FILL", { serviceId: "org1:884", serviceSourceId: "884" }),
        ],
        krStatus: "ok",
        candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
    });

    assert.equal(processed.unmatchedVisitServices.length, 2);
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 2);
});

test("technical serviceID=0 qty=0 lines are excluded from beyond-KR count", () => {
    const processed = processVisitMkb({
        visitId: "v-tech",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [
            visitService("s1", "MASSAGE"),
            visitService("tech", "", { serviceId: "org1:0", serviceSourceId: "0", qty: 0, price: "1" }),
        ],
        krStatus: "ok",
        candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
    });

    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
});

test("qty greater than one is not a multiplier", () => {
    const processed = processVisitMkb({
        visitId: "v-qty",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "MASSAGE", { qty: 50 })],
        krStatus: "ok",
        candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
    });

    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
});

test("second assignment of the same KR code is not beyond KR after measure collapse", () => {
    const processed = processVisit({
        visit: visit({
            id: "v-same-code",
            mkbCodes: ["A"],
            services: [
                visitService("arch", "A16.07.028", { name: "Замена дуги" }),
                visitService("spring", "A16.07.028", { name: "Фиксация пружины" }),
                visitService("optragate", "OPTRAGATE", { name: "OPTRAGATE" }),
            ],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [
                    candidate("cr-a", "A", [
                        measure("m1", "Ортодонтическая коррекция", "A16.07.028", "treatment"),
                        measure("m2", "Ортодонтическая коррекция аппаратом", "A16.07.028", "treatment"),
                    ]),
                ],
            },
        },
    });

    const diagnosis = processed.diagnoses[0];
    assert.equal(diagnosis.metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
    assert.deepEqual(
        processed.unmatchedVisitServices.map((item) => item.id),
        ["optragate"]
    );
});

test("service matched to a non-required KR measure is not beyond KR", () => {
    const processed = processVisitMkb({
        visitId: "v-indicated",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "USI")],
        krStatus: "ok",
        candidates: [
            candidate("cr-a", "A", [
                measure("m1", "ОАК", "OAK"),
                measure("m2", "УЗИ", "USI", "indicated-diagnostics"),
            ]),
        ],
    });

    assert.equal(processed.oukr, 1);
    assert.equal(processed.matchedRequired, 0);
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 0);
});

test("missing KR yields null rather than assigned total", () => {
    const processed = processVisitMkb({
        visitId: "v-missing",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "MASSAGE")],
        krStatus: "empty",
        candidates: [],
    });

    assert.equal(processed.status, "missing-kr");
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], null);
    assert.equal(computeAssignedBeyondKr(processed), null);
});

test("KR fetch error yields null", () => {
    const processed = processVisitMkb({
        visitId: "v-error",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "MASSAGE")],
        krStatus: "error",
        candidates: [],
        krError: "HTTP 404",
    });

    assert.equal(processed.status, "error");
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], null);
});

test("partial KR coverage does not publish a guessed visit-level count", () => {
    const processed = processVisit({
        visit: visit({
            id: "v-partial",
            mkbCodes: ["A", "B"],
            services: [visitService("s1", "OAK"), visitService("s2", "MASSAGE")],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
            },
            B: { status: "empty", candidates: [] },
        },
    });

    assert.equal(processed.status, "partial");
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], null);
    assert.equal(processed.diagnoses.find((item) => item.mkbCode === "A")?.metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
});

test("overlapping multi-MKB measures: visit-level count is not the sum of per-MKB values", () => {
    const processed = processVisit({
        visit: visit({
            id: "v-overlap",
            mkbCodes: ["A", "B"],
            services: [
                visitService("ekg", "EKG"),
                visitService("usi", "USI"),
                visitService("massage", "MASSAGE"),
            ],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("a1", "ЭКГ", "EKG")])],
            },
            B: {
                status: "ok",
                candidates: [candidate("cr-b", "B", [measure("b1", "УЗИ", "USI")])],
            },
        },
    });

    const mkbA = processed.diagnoses.find((item) => item.mkbCode === "A");
    const mkbB = processed.diagnoses.find((item) => item.mkbCode === "B");

    assert.equal(mkbA?.metrics[METRIC_ASSIGNED_BEYOND_KR], 2);
    assert.equal(mkbB?.metrics[METRIC_ASSIGNED_BEYOND_KR], 2);
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
    assert.notEqual(
        processed.metrics[METRIC_ASSIGNED_BEYOND_KR],
        (mkbA?.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0) + (mkbB?.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0)
    );
});

test("beyond-KR count never exceeds assigned total on the same unit", () => {
    const services = [
        visitService("s1", "OAK"),
        visitService("s2", "MASSAGE", { qty: 8 }),
        visitService("s3", "MASSAGE", { serviceId: "org1:9", serviceSourceId: "9" }),
    ];
    const processed = processVisit({
        visit: visit({ id: "v-bound", mkbCodes: ["A"], services }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
            },
        },
    });

    const assigned = computeVisitAssignedTotal({ services });
    assert.ok((processed.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0) <= (assigned ?? 0));
    assert.equal(processed.metrics[METRIC_ASSIGNED_BEYOND_KR], 2);
});

test("compact aggregate stub does not collapse unmatched assignments to zero", () => {
    assert.equal(
        computeAssignedBeyondKr({
            status: "ok",
            measures: [],
            diagnoses: [],
            unmatchedVisitServices: [],
            source: { services: [] },
            metrics: { [METRIC_ASSIGNED_BEYOND_KR]: 4 },
        }),
        4
    );
    assert.equal(
        computeAssignedBeyondKr({
            status: "ok",
            measures: [],
            diagnoses: [],
            unmatchedVisitServices: [],
            source: { services: [] },
            metrics: {},
        }),
        null
    );
});

test("doctor and specialty aggregation sums visit-level values, not per-MKB sums", () => {
    const processed = processVisit({
        visit: visit({
            id: "v-agg",
            mkbCodes: ["A", "B"],
            services: [
                visitService("ekg", "EKG"),
                visitService("usi", "USI"),
                visitService("massage", "MASSAGE"),
            ],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("a1", "ЭКГ", "EKG")])],
            },
            B: {
                status: "ok",
                candidates: [candidate("cr-b", "B", [measure("b1", "УЗИ", "USI")])],
            },
        },
    });

    const visits = [
        visit({
            id: "v-agg",
            mkbCodes: ["A", "B"],
            services: processed.source.services,
        }),
    ];

    const mkbUnits = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (_visitId, mkbCode) =>
            processed.diagnoses.find((item) => item.mkbCode === mkbCode) ?? null,
        lookupVisit: () => processed,
    });
    const nosologyRows = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "nosology",
        metrics: [METRIC_ASSIGNED_BEYOND_KR],
    });
    const nosologySum = nosologyRows.reduce(
        (total, row) => total + (row.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0),
        0
    );
    assert.equal(nosologySum, 4);

    const visitUnits = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: () => processed,
    });
    const doctorRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_ASSIGNED_BEYOND_KR],
    });
    const specialtyRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "specialty",
        metrics: [METRIC_ASSIGNED_BEYOND_KR],
    });
    assert.equal(doctorRows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
    assert.equal(specialtyRows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], 1);
});

test("aggregation uses only reliably computed values and returns null when none exist", () => {
    const missing = processVisit({
        visit: visit({
            id: "v-miss",
            mkbCodes: ["Z"],
            services: [visitService("s1", "MASSAGE")],
        }),
        krByMkb: { Z: { status: "empty", candidates: [] } },
    });
    const ok = processVisit({
        visit: visit({
            id: "v-ok",
            employeeId: "doc1",
            mkbCodes: ["A"],
            services: [visitService("s1", "MASSAGE")],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK")])],
            },
        },
    });

    const mixedUnits = buildAggregateUnits(
        [
            visit({ id: "v-miss", mkbCodes: ["Z"], services: missing.source.services }),
            visit({ id: "v-ok", mkbCodes: ["A"], services: ok.source.services }),
        ],
        {
            grain: "visit",
            lookupVisitMkb: () => null,
            lookupVisit: (visitId) => (visitId === "v-ok" ? ok : missing),
        }
    );
    const mixedRows = aggregateAnalyticalUnits(mixedUnits, {
        groupBy: "doctor",
        metrics: [METRIC_ASSIGNED_BEYOND_KR],
    });
    assert.equal(mixedRows[0].metrics[METRIC_ASSIGNED_BEYOND_KR], 1);

    const missingOnly = aggregateAnalyticalUnits(
        buildAggregateUnits(
            [visit({ id: "v-miss", mkbCodes: ["Z"], services: missing.source.services })],
            {
                grain: "visit",
                lookupVisitMkb: () => null,
                lookupVisit: () => missing,
            }
        ),
        { groupBy: "doctor", metrics: [METRIC_ASSIGNED_BEYOND_KR] }
    );
    assert.equal(missingOnly[0].metrics[METRIC_ASSIGNED_BEYOND_KR], null);
});
