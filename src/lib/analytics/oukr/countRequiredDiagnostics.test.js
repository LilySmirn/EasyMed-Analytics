import assert from "node:assert/strict";
import test from "node:test";
import { countRequiredDiagnosticsForSelection } from "./countRequiredDiagnostics.js";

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

function selected(measures) {
    return {
        status: "selected",
        selected: {
            candidate: {
                id: "cr-1",
                title: "Test KR",
                mkbCode: "K02.1",
                ageCategory: "adult",
                visitType: "primary",
                status: "active",
                source: "test",
                mkbCodes: ["K02.1"],
                dateApprovement: "",
                dateReview: "",
                measures,
            },
            matchCount: 0,
            measureCount: measures.length,
            matchRatio: 0,
            matchedMeasureIds: [],
            matchedVisitServiceIds: [],
        },
        scored: [],
        selectedViaFallback: true,
        fallbackReason: "no-matches",
    };
}

test("counts unique required-diagnostics; ignores indicated/treatment/variants", () => {
    const selection = selected([
        measure("1", "ОАК", "A01"),
        measure("2", "ОАК duplicate code", "A01"),
        measure("3", "Биохимия", "A02"),
        measure("4", "По показаниям", "B01", "indicated-diagnostics"),
        measure("5", "Лечение", null, "treatment"),
    ]);

    assert.equal(countRequiredDiagnosticsForSelection("K02.1", selection), 2);
});

test("returns 0 when KR has no required diagnostics", () => {
    const selection = selected([
        measure("1", "По показаниям", "B01", "indicated-diagnostics"),
    ]);
    assert.equal(countRequiredDiagnosticsForSelection("K02.1", selection), 0);
});

test("returns null when selection is empty", () => {
    assert.equal(
        countRequiredDiagnosticsForSelection("K02.1", {
            status: "empty",
            reason: "no-candidates",
            scored: [],
        }),
        null
    );
});
