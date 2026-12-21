import assert from "node:assert/strict";
import test from "node:test";
import { processVisit } from "../process/processVisit.js";
import { processVisitMkb } from "../process/processVisitMkb.js";
import { projectAppointmentTable } from "../process/projectAppointmentTable.js";
import { METRIC_MATCHED_REQUIRED, METRIC_OUKR } from "../metrics/definitions/oukr.js";
import { METRIC_OUKR_DEVIATION } from "../metrics/definitions/oukrDeviation.js";
import {
    computeOukrDeviation,
    computeOukrDeviationIndividual,
} from "./oukrDeviation.js";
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

function detailsDeviation(processed) {
    const details = projectAppointmentTable({
        measures: processed.measures,
        unmatchedVisitServices: processed.unmatchedVisitServices,
    });
    const required = details.rows.filter((row) => row.section === "required-diagnostics");
    const assigned = required.filter((row) => row.assigned === true).length;
    return required.length - assigned;
}

function assertDeviationBounds(processed) {
    const oukr = processed.metrics[METRIC_OUKR];
    const deviation = processed.metrics[METRIC_OUKR_DEVIATION];
    if (deviation == null) return;
    assert.ok(deviation >= 0, `deviation ${deviation} is negative`);
    assert.ok(oukr != null && deviation <= oukr, `deviation ${deviation} exceeds oukr ${oukr}`);
}

test("formula subtracts matched required measures from OUKR", () => {
    assert.equal(computeOukrDeviation(5, 2), 3);
    assert.equal(computeOukrDeviation(4, 4), 0);
    assert.equal(computeOukrDeviation(0, 0), 0);
    assert.equal(computeOukrDeviation(null, 1), null);
    assert.equal(computeOukrDeviation(3, null), null);
    assert.equal(computeOukrDeviation(undefined, 0), null);
});

test("partial assignment of required measures", () => {
    const processed = processVisitMkb({
        visitId: "v-partial-assign",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "OAK")],
        krStatus: "ok",
        candidates: [
            candidate("cr-a", "A", [
                measure("m1", "ОАК", "OAK"),
                measure("m2", "ЭКГ", "EKG"),
                measure("m3", "УЗИ", "USI"),
            ]),
        ],
    });

    assert.equal(processed.status, "ok");
    assert.equal(processed.oukr, 3);
    assert.equal(processed.matchedRequired, 1);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], 2);
    assert.equal(computeOukrDeviationIndividual(processed), 2);
    assert.equal(detailsDeviation(processed), 2);
    assertDeviationBounds(processed);
});

test("no required measures assigned", () => {
    const processed = processVisitMkb({
        visitId: "v-none-assigned",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "MASSAGE")],
        krStatus: "ok",
        candidates: [
            candidate("cr-a", "A", [measure("m1", "ОАК", "OAK"), measure("m2", "ЭКГ", "EKG")]),
        ],
    });

    assert.equal(processed.oukr, 2);
    assert.equal(processed.matchedRequired, 0);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], 2);
    assert.equal(detailsDeviation(processed), 2);
    assertDeviationBounds(processed);
});

test("all required measures assigned yields 0", () => {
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

    assert.equal(processed.matchedRequired, 2);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], 0);
    assert.equal(detailsDeviation(processed), 0);
    assertDeviationBounds(processed);
});

test("KR without required measures yields 0", () => {
    const processed = processVisitMkb({
        visitId: "v-no-required",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "USI")],
        krStatus: "ok",
        candidates: [
            candidate("cr-a", "A", [measure("m1", "УЗИ", "USI", "indicated-diagnostics")]),
        ],
    });

    assert.equal(processed.oukr, 0);
    assert.equal(processed.matchedRequired, 0);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], 0);
    assert.equal(detailsDeviation(processed), 0);
});

test("missing KR yields null rather than zero", () => {
    const processed = processVisitMkb({
        visitId: "v-missing",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "OAK")],
        krStatus: "empty",
        candidates: [],
    });

    assert.equal(processed.status, "missing-kr");
    assert.equal(processed.oukr, null);
    assert.equal(processed.matchedRequired, null);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], null);
    assert.equal(computeOukrDeviationIndividual(processed), null);
});

test("KR load error yields null", () => {
    const processed = processVisitMkb({
        visitId: "v-error",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [visitService("s1", "OAK")],
        krStatus: "error",
        candidates: [],
        krError: "HTTP 500",
    });

    assert.equal(processed.status, "error");
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], null);
});

test("incomplete KR coverage does not publish a visit-level deviation", () => {
    const processed = processVisit({
        visit: visit({
            id: "v-partial-kr",
            mkbCodes: ["A", "B"],
            services: [visitService("s1", "OAK")],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("m1", "ОАК", "OAK"), measure("m2", "ЭКГ", "EKG")])],
            },
            B: { status: "empty", candidates: [] },
        },
    });

    assert.equal(processed.status, "partial");
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], null);
    assert.equal(processed.diagnoses.find((item) => item.mkbCode === "A")?.metrics[METRIC_OUKR_DEVIATION], 1);
});

test("overlapping multi-MKB required measures use visit-level dedup, not the sum of diagnosis deviations", () => {
    const processed = processVisit({
        visit: visit({
            id: "v-overlap",
            mkbCodes: ["A", "B"],
            services: [visitService("s1", "OAK")],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [
                    candidate("cr-a", "A", [measure("a1", "ОАК", "OAK"), measure("a2", "ЭКГ", "EKG")]),
                ],
            },
            B: {
                status: "ok",
                candidates: [
                    candidate("cr-b", "B", [measure("b1", "ОАК", "OAK"), measure("b2", "ЭКГ", "EKG")]),
                ],
            },
        },
    });

    const mkbA = processed.diagnoses.find((item) => item.mkbCode === "A");
    const mkbB = processed.diagnoses.find((item) => item.mkbCode === "B");
    assert.equal(mkbA?.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.equal(mkbB?.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.equal(processed.oukr, 2);
    assert.equal(processed.matchedRequired, 1);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.notEqual(
        processed.metrics[METRIC_OUKR_DEVIATION],
        (mkbA?.metrics[METRIC_OUKR_DEVIATION] ?? 0) + (mkbB?.metrics[METRIC_OUKR_DEVIATION] ?? 0)
    );
    assert.equal(detailsDeviation(processed), 1);
    assert.equal(
        processed.metrics[METRIC_OUKR_DEVIATION],
        processed.metrics[METRIC_OUKR] - processed.metrics[METRIC_MATCHED_REQUIRED]
    );
    assertDeviationBounds(processed);
});

test("compact stubs derive deviation from stored OUKR components without rematching", () => {
    assert.equal(
        computeOukrDeviationIndividual({
            oukr: 9,
            matchedRequired: 2,
            measures: [],
            metrics: { oukr: 9, matchedRequired: 2 },
        }),
        7
    );
    assert.equal(
        computeOukrDeviationIndividual({
            oukr: null,
            matchedRequired: null,
            measures: [],
            metrics: { oukr: null, matchedRequired: null },
        }),
        null
    );
});

test("deviation is not derived from total assigned services or assignability percent", () => {
    const processed = processVisitMkb({
        visitId: "v-not-total",
        mkbCode: "A",
        visitType: "primary",
        visitServices: [
            visitService("s1", "OAK"),
            visitService("s2", "MASSAGE"),
            visitService("s3", "FILL"),
        ],
        krStatus: "ok",
        candidates: [
            candidate("cr-a", "A", [measure("m1", "ОАК", "OAK"), measure("m2", "ЭКГ", "EKG")]),
        ],
    });

    assert.equal(processed.matchedRequired, 1);
    assert.equal(processed.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.notEqual(processed.metrics[METRIC_OUKR_DEVIATION], processed.oukr - 3);
});

test("aggregation by nosology, doctor, specialty and doctor-within-nosology sums individual deviations", () => {
    const first = processVisit({
        visit: visit({
            id: "v-a",
            employeeId: "doc1",
            specialty: "Терапевт",
            mkbCodes: ["A"],
            services: [visitService("s1", "OAK")],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [
                    candidate("cr-a", "A", [measure("m1", "ОАК", "OAK"), measure("m2", "ЭКГ", "EKG")]),
                ],
            },
        },
    });
    const second = processVisit({
        visit: visit({
            id: "v-b",
            employeeId: "doc2",
            specialty: "Хирург",
            mkbCodes: ["B"],
            services: [],
        }),
        krByMkb: {
            B: {
                status: "ok",
                candidates: [candidate("cr-b", "B", [measure("m3", "УЗИ", "USI")])],
            },
        },
    });
    const missing = processVisit({
        visit: visit({
            id: "v-miss",
            employeeId: "doc1",
            specialty: "Терапевт",
            mkbCodes: ["Z"],
            services: [visitService("s9", "OAK")],
        }),
        krByMkb: { Z: { status: "empty", candidates: [] } },
    });

    const processedById = new Map([
        ["v-a", first],
        ["v-b", second],
        ["v-miss", missing],
    ]);
    const visits = [first, second, missing].map((processed) =>
        visit({
            id: processed.visitId,
            employeeId: processed.source.employeeId,
            specialty: processed.source.specialty,
            mkbCodes: processed.source.mkbCodes,
            services: processed.source.services,
        })
    );

    const visitUnits = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) => processedById.get(visitId) ?? null,
    });
    const doctorRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_OUKR, METRIC_OUKR_DEVIATION],
    });
    const specialtyRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "specialty",
        metrics: [METRIC_OUKR_DEVIATION],
    });

    const therapist = doctorRows.find((row) => row.key === "doc1");
    const surgeon = doctorRows.find((row) => row.key === "doc2");
    assert.equal(therapist?.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.equal(surgeon?.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.equal(therapist?.status, "partial");
    assert.equal(
        specialtyRows.find((row) => row.labels.specialty === "Терапевт")?.metrics[METRIC_OUKR_DEVIATION],
        1
    );

    const mkbUnits = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) =>
            processedById.get(visitId)?.diagnoses.find((item) => item.mkbCode === mkbCode) ?? null,
        lookupVisit: (visitId) => processedById.get(visitId) ?? null,
    });
    const nosologyRows = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_OUKR_DEVIATION],
    });
    const doctorInNosology = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "doctor-within-nosology",
        metrics: [METRIC_OUKR_DEVIATION],
    });

    assert.equal(nosologyRows.find((row) => row.key === "A")?.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.equal(nosologyRows.find((row) => row.key === "B")?.metrics[METRIC_OUKR_DEVIATION], 1);
    assert.equal(nosologyRows.find((row) => row.key === "Z")?.metrics[METRIC_OUKR_DEVIATION], null);
    assert.equal(
        doctorInNosology.find((row) => row.key === "A||doc1")?.metrics[METRIC_OUKR_DEVIATION],
        1
    );

    for (const row of [...doctorRows, ...nosologyRows]) {
        const deviation = row.metrics[METRIC_OUKR_DEVIATION];
        const oukr = row.metrics[METRIC_OUKR];
        if (deviation == null) continue;
        assert.ok(deviation >= 0);
        if (oukr != null) assert.ok(deviation <= oukr);
    }
});

test("aggregation ignores missing components instead of treating them as zero", () => {
    const missingOnly = aggregateAnalyticalUnits(
        buildAggregateUnits(
            [visit({ id: "v-miss", mkbCodes: ["Z"], services: [visitService("s1", "OAK")] })],
            {
                grain: "visit",
                lookupVisitMkb: () => null,
                lookupVisit: () =>
                    processVisit({
                        visit: visit({
                            id: "v-miss",
                            mkbCodes: ["Z"],
                            services: [visitService("s1", "OAK")],
                        }),
                        krByMkb: { Z: { status: "empty", candidates: [] } },
                    }),
            }
        ),
        { groupBy: "doctor", metrics: [METRIC_OUKR_DEVIATION] }
    );
    assert.equal(missingOnly[0].metrics[METRIC_OUKR_DEVIATION], null);
});
