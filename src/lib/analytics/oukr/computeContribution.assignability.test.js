import assert from "node:assert/strict";
import test from "node:test";
import { computeOukrContribution } from "./computeContribution.js";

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

function candidate(visitType, measures) {
    return {
        id: `cr-${visitType}`,
        title: `KR ${visitType}`,
        mkbCode: "K07",
        ageCategory: "adult",
        visitType,
        status: "active",
        source: "test",
        mkbCodes: ["K07"],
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

test("computes matchedRequired and appointability in one pass with selected KR", () => {
    const candidates = [
        candidate("primary", [
            measure("1", "A", "A01"),
            measure("2", "B", "A02"),
            measure("3", "C", "A03"),
            measure("4", "D", "A04"),
        ]),
    ];

    const result = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [visitService("s1", "A01"), visitService("s2", "A02")],
        krStatus: "ok",
        candidates,
    });

    assert.equal(result.status, "ok");
    assert.equal(result.oukr, 4);
    assert.equal(result.value, 4);
    assert.equal(result.matchedRequired, 2);
    assert.equal(result.appointmentOukrPercent, 50);
});

test("duplicate visit services do not inflate matchedRequired", () => {
    const candidates = [
        candidate("primary", [
            measure("1", "A", "A01"),
            measure("2", "B", "A02"),
        ]),
    ];

    const result = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [
            visitService("s1", "A01"),
            visitService("s2", "A01"),
            visitService("s3", "A01"),
        ],
        krStatus: "ok",
        candidates,
    });

    assert.equal(result.oukr, 2);
    assert.equal(result.matchedRequired, 1);
    assert.equal(result.appointmentOukrPercent, 50);
});

test("ignores matches outside required-diagnostics", () => {
    const candidates = [
        candidate("primary", [
            measure("1", "Req", "A01"),
            measure("2", "Indicated", "B01", "indicated-diagnostics"),
            measure("3", "Treat", "C01", "treatment"),
        ]),
    ];

    const result = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [
            visitService("s1", "B01"),
            visitService("s2", "C01"),
        ],
        krStatus: "ok",
        candidates,
    });

    assert.equal(result.oukr, 1);
    assert.equal(result.matchedRequired, 0);
    assert.equal(result.appointmentOukrPercent, 0);
});

test("oukr = 0 yields null appointability percent", () => {
    const candidates = [
        candidate("primary", [
            measure("1", "Indicated", "B01", "indicated-diagnostics"),
        ]),
    ];

    const result = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [visitService("s1", "B01")],
        krStatus: "ok",
        candidates,
    });

    assert.equal(result.status, "ok");
    assert.equal(result.oukr, 0);
    assert.equal(result.matchedRequired, 0);
    assert.equal(result.appointmentOukrPercent, null);
});

test("missing KR keeps appointability null (not 0%)", () => {
    const result = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [],
        krStatus: "empty",
        candidates: [],
    });

    assert.equal(result.status, "missing-kr");
    assert.equal(result.appointmentOukrPercent, null);
    assert.equal(result.oukr, null);
});

test("KR error keeps appointability null (not 0%)", () => {
    const result = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [],
        krStatus: "error",
        krError: "upstream",
    });

    assert.equal(result.status, "error");
    assert.equal(result.appointmentOukrPercent, null);
});
