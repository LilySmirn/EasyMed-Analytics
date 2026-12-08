import assert from "node:assert/strict";
import test from "node:test";
import { processVisit } from "./processVisit.js";
import { processVisitMkb } from "./processVisitMkb.js";
import { computeAppointmentOukrPercent } from "../formulas/appointmentOukrPercent.js";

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

function visitService(id, code, name = code) {
    return {
        id,
        serviceId: id,
        code,
        name,
        originalName: name,
        normalizedName: name,
        newName: name,
        price: null,
    };
}

test("business example: overlapping required services across MKB", () => {
    const visit = {
        id: "v1",
        visitType: "primary",
        dateIso: "2026-10-01",
        employeeId: "doc1",
        organizationKey: "organization1",
        mkbCodes: ["A", "B"],
        services: [visitService("s1", "OAK", "ОАК")],
    };

    const processed = processVisit({
        visit,
        krByMkb: {
            A: {
                status: "ok",
                candidates: [
                    candidate("cr-a", "A", [
                        measure("a1", "ОАК", "OAK"),
                        measure("a2", "ЭКГ", "EKG"),
                    ]),
                ],
            },
            B: {
                status: "ok",
                candidates: [
                    candidate("cr-b", "B", [
                        measure("b1", "ОАК", "OAK"),
                        measure("b2", "УЗИ", "USI"),
                    ]),
                ],
            },
        },
    });

    assert.equal(processed.status, "ok");
    assert.equal(processed.diagnoses.length, 2);

    const mkbA = processed.diagnoses.find((item) => item.mkbCode === "A");
    const mkbB = processed.diagnoses.find((item) => item.mkbCode === "B");

    assert.equal(mkbA.oukr, 2);
    assert.equal(mkbA.matchedRequired, 1);
    assert.equal(mkbA.appointmentOukrPercent, 50);

    assert.equal(mkbB.oukr, 2);
    assert.equal(mkbB.matchedRequired, 1);
    assert.equal(mkbB.appointmentOukrPercent, 50);

    assert.equal(processed.oukr, 3);
    assert.equal(processed.matchedRequired, 1);
    assert.equal(processed.appointmentOukrPercent, computeAppointmentOukrPercent(1, 3));
});

test("partial visit when one MKB has no KR", () => {
    const processed = processVisit({
        visit: {
            id: "v2",
            visitType: "primary",
            dateIso: null,
            employeeId: null,
            organizationKey: null,
            mkbCodes: ["A", "B"],
            services: [visitService("s1", "OAK")],
        },
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("a1", "ОАК", "OAK")])],
            },
            B: { status: "empty", candidates: [] },
        },
    });

    assert.equal(processed.status, "partial");
    assert.equal(processed.oukr, null);
    assert.equal(processed.appointmentOukrPercent, null);
    assert.equal(processed.coverage.diagnosesMissingKr, 1);
    assert.equal(processed.diagnoses.find((item) => item.mkbCode === "A").oukr, 1);
});

test("zero assignability participates; oukr=0 yields null percent", () => {
    const zero = processVisitMkb({
        visitId: "v3",
        mkbCode: "X",
        visitType: "primary",
        visitServices: [],
        krStatus: "ok",
        candidates: [
            candidate("cr", "X", [
                measure("1", "A", "A01"),
                measure("2", "B", "A02"),
            ]),
        ],
    });
    assert.equal(zero.oukr, 2);
    assert.equal(zero.matchedRequired, 0);
    assert.equal(zero.appointmentOukrPercent, 0);

    const emptyRequired = processVisitMkb({
        visitId: "v4",
        mkbCode: "Y",
        visitType: "primary",
        visitServices: [],
        krStatus: "ok",
        candidates: [
            candidate("cr", "Y", [
                measure("1", "Ind", "I01", "indicated-diagnostics"),
            ]),
        ],
    });
    assert.equal(emptyRequired.oukr, 0);
    assert.equal(emptyRequired.appointmentOukrPercent, null);
});

test("KR-independent availability stays ready when KR is pending", () => {
    const processed = processVisit({
        visit: {
            id: "v5",
            visitType: "primary",
            dateIso: null,
            employeeId: null,
            organizationKey: null,
            mkbCodes: ["Z"],
            services: [visitService("s1", "A01")],
        },
        krByMkb: {
            Z: { status: "pending" },
        },
    });

    assert.equal(processed.status, "pending");
    const visitAvailability = processed.availability.find((item) => item.kind === "visit");
    const assignments = processed.availability.find((item) => item.kind === "assignments");
    const kr = processed.availability.find((item) => item.kind === "clinicalRecommendations");
    assert.equal(visitAvailability.status, "ready");
    assert.equal(assignments.status, "ready");
    assert.equal(kr.status, "pending");
});
