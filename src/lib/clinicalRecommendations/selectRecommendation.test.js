import test from "node:test";
import assert from "node:assert/strict";
import { selectBestRecommendation } from "./selectRecommendation.js";

function measure(id, title, sCode, categoryId = "required-diagnostics") {
    return {
        id,
        title,
        sCode,
        smnnCodes: [],
        evidenceCode: "",
        categoryId,
        categoryTitle: "Диагностика обязательная",
        isRequired: categoryId === "required-diagnostics",
        source: "examination",
        crDbId: null,
        stage: 1,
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

function candidate(overrides) {
    return {
        id: "cr-1",
        title: "КР 1",
        mkbCode: "I21.0",
        ageCategory: "adult",
        visitType: "primary",
        status: "ok",
        source: "minzdrav",
        mkbCodes: ["I21.0"],
        dateApprovement: "—",
        dateReview: "—",
        measures: [],
        ...overrides,
    };
}

test("selects candidate with max unique matches", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "A01", name: "A", originalName: "A", normalizedName: "", newName: "", price: "100" },
            { id: "s2", serviceId: "svc2", code: "A02", name: "B", originalName: "B", normalizedName: "", newName: "", price: "200" },
        ],
        candidates: [
            candidate({
                id: "low",
                title: "Low",
                measures: [measure("m1", "A", "A01")],
            }),
            candidate({
                id: "high",
                title: "High",
                ageCategory: "child",
                measures: [measure("m2", "A", "A01"), measure("m3", "B", "A02")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.id, "high");
    assert.equal(result.selected.matchCount, 2);
    assert.equal(result.selectedViaFallback, false);
    assert.equal(result.fallbackReason, null);
});

test("maps repeated visit type to repeat candidates", () => {
    const result = selectBestRecommendation({
        visitType: "repeated",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "A01", name: "A", originalName: "A", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "primary-only",
                visitType: "primary",
                measures: [measure("m1", "A", "A01")],
            }),
            candidate({
                id: "repeat-hit",
                visitType: "repeat",
                measures: [measure("m2", "A", "A01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.id, "repeat-hit");
});

test("excludes inpatient candidates for ambulatory visits", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "A01", name: "A", originalName: "A", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "inpatient",
                visitType: "inpatient",
                measures: [measure("m1", "A", "A01")],
            }),
        ],
    });

    assert.equal(result.status, "empty");
});

test("breaks match ties by preferring adult KR via fallback", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "A01", name: "A", originalName: "A", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "a",
                title: "A",
                measures: [measure("m1", "A", "A01"), measure("m2", "X", "X01")],
            }),
            candidate({
                id: "b",
                title: "B",
                ageCategory: "child",
                measures: [measure("m3", "A", "A01"), measure("m4", "Y", "Y01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.id, "a");
    assert.equal(result.selected.candidate.ageCategory, "adult");
    assert.equal(result.selectedViaFallback, true);
    assert.equal(result.fallbackReason, "tie-broken");
});

test("selects single candidate via fallback when there are no matches", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "Z99", name: "Z", originalName: "Z", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "a",
                measures: [measure("m1", "A", "A01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.id, "a");
    assert.equal(result.selected.matchCount, 0);
    assert.equal(result.selectedViaFallback, true);
    assert.equal(result.fallbackReason, "no-matches");
});

test("prefers adult KR when multiple candidates have zero matches", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "Z99", name: "Z", originalName: "Z", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "868_1",
                title: "Гонартроз",
                ageCategory: "child",
                measures: [measure("m1", "A", "A01")],
            }),
            candidate({
                id: "868_1",
                title: "Гонартроз",
                ageCategory: "adult",
                measures: [measure("m2", "B", "B01"), measure("m3", "C", "C01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.ageCategory, "adult");
    assert.equal(result.selected.matchCount, 0);
    assert.equal(result.selectedViaFallback, true);
    assert.equal(result.fallbackReason, "no-matches");
});

test("uses child KR when only child candidates are available", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "Z99", name: "Z", originalName: "Z", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "child-a",
                title: "Child A",
                ageCategory: "child",
                measures: [measure("m1", "A", "A01")],
            }),
            candidate({
                id: "child-b",
                title: "Child B",
                ageCategory: "child",
                measures: [measure("m2", "B", "B01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.ageCategory, "child");
    assert.equal(result.selected.candidate.id, "child-a");
    assert.equal(result.selectedViaFallback, true);
    assert.equal(result.fallbackReason, "no-matches");
});

test("breaks same-age zero-match ties with deterministic id order", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "Z99", name: "Z", originalName: "Z", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "cr-b",
                title: "Same",
                ageCategory: "adult",
                measures: [measure("m1", "A", "A01")],
            }),
            candidate({
                id: "cr-a",
                title: "Same",
                ageCategory: "adult",
                measures: [measure("m2", "B", "B01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.id, "cr-a");
    assert.equal(result.selectedViaFallback, true);
});

test("does not inflate matchCount from repeated variants of one measure", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        visitServices: [
            {
                id: "s1",
                serviceId: "svc1",
                code: "A01",
                name: "A",
                originalName: "A",
                normalizedName: "",
                newName: "",
                price: null,
            },
        ],
        candidates: [
            candidate({
                id: "variants",
                measures: [
                    measure("m1", "A", "A01"),
                    measure("m2", "A copy", "A01"),
                    measure("m3", "A again", "A01"),
                ],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.matchCount, 1);
    assert.equal(result.selected.measureCount, 1);
    assert.equal(result.selected.matchRatio, 1);
    assert.equal(result.selectedViaFallback, false);
});

test("filters by allowedRecommendationIds when provided", () => {
    const result = selectBestRecommendation({
        visitType: "primary",
        allowedRecommendationIds: ["keep"],
        visitServices: [
            { id: "s1", serviceId: "svc1", code: "A01", name: "A", originalName: "A", normalizedName: "", newName: "", price: null },
            { id: "s2", serviceId: "svc2", code: "A02", name: "B", originalName: "B", normalizedName: "", newName: "", price: null },
        ],
        candidates: [
            candidate({
                id: "drop",
                measures: [measure("m1", "A", "A01"), measure("m2", "B", "A02")],
            }),
            candidate({
                id: "keep",
                measures: [measure("m3", "A", "A01")],
            }),
        ],
    });

    assert.equal(result.status, "selected");
    assert.equal(result.selected.candidate.id, "keep");
});
