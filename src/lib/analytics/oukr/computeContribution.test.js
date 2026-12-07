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

test("pending / error / empty KR map to distinct contribution statuses", () => {
    assert.equal(
        computeOukrContribution({
            mkbCode: "K07",
            visitType: "primary",
            visitServices: [],
            krStatus: "pending",
        }).status,
        "pending"
    );

    assert.equal(
        computeOukrContribution({
            mkbCode: "K07",
            visitType: "primary",
            visitServices: [],
            krStatus: "error",
            krError: "boom",
        }).status,
        "error"
    );

    assert.equal(
        computeOukrContribution({
            mkbCode: "K07",
            visitType: "primary",
            visitServices: [],
            krStatus: "empty",
            candidates: [],
        }).status,
        "missing-kr"
    );
});

test("primary vs repeat required counts follow selected KR", () => {
    const candidates = [
        candidate("primary", [
            measure("1", "A", "A01"),
            measure("2", "B", "A02"),
            measure("3", "C", "A03"),
        ]),
        candidate("repeat", [measure("4", "A", "A01")]),
    ];

    const primary = computeOukrContribution({
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [],
        krStatus: "ok",
        candidates,
    });
    const repeated = computeOukrContribution({
        mkbCode: "K07",
        visitType: "repeated",
        visitServices: [],
        krStatus: "ok",
        candidates,
    });

    assert.equal(primary.status, "ok");
    assert.equal(primary.value, 3);
    assert.equal(primary.selectedViaFallback, true);

    assert.equal(repeated.status, "ok");
    assert.equal(repeated.value, 1);
});

test("business example: 70×8 + 30×4 style contributions", () => {
    const candidates = [
        candidate("primary", Array.from({ length: 8 }, (_, i) => measure(`p${i}`, `P${i}`, `P${i}`))),
        candidate("repeat", Array.from({ length: 4 }, (_, i) => measure(`r${i}`, `R${i}`, `R${i}`))),
    ];

    let sum = 0;
    for (let i = 0; i < 70; i += 1) {
        sum += computeOukrContribution({
            mkbCode: "X01",
            visitType: "primary",
            visitServices: [],
            krStatus: "ok",
            candidates,
        }).value;
    }
    for (let i = 0; i < 30; i += 1) {
        sum += computeOukrContribution({
            mkbCode: "X01",
            visitType: "repeat",
            visitServices: [],
            krStatus: "ok",
            candidates,
        }).value;
    }

    assert.equal(sum, 680);
});
