import assert from "node:assert/strict";
import test from "node:test";
import {
    buildMeasuresFromMatchPairs,
    extractMatchPairsFromMeasures,
} from "../process/buildMeasuresFromMatchPairs.js";
import { processVisitMkb } from "../process/processVisitMkb.js";

function required(id, title, sCode) {
    return {
        id,
        title,
        sCode,
        smnnCodes: [],
        evidenceCode: "",
        categoryId: "required-diagnostics",
        categoryTitle: "Диагностика обязательная",
        isRequired: true,
        source: "examination",
        crDbId: null,
        stage: null,
        isStationary: false,
        comment: "c",
        plan: "p",
        duration: "",
        categoryName: null,
        appointmentType: null,
        ageLabel: null,
        groupId: null,
        isOfflabel: false,
    };
}

function candidate(overrides, measures) {
    return {
        id: "069",
        title: "Same id different variant",
        mkbCode: "K07.2",
        ageCategory: "adult",
        visitType: "primary",
        status: "active",
        source: "test",
        mkbCodes: ["K07.2"],
        dateApprovement: "",
        dateReview: "",
        measures,
        ...overrides,
    };
}

function findCandidate(recommendations, recommendationId, visitType, ageCategory) {
    const matches = recommendations.filter((item) => item.id === recommendationId);
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];
    return (
        matches.find(
            (item) =>
                (visitType == null || item.visitType === visitType) &&
                (ageCategory == null || item.ageCategory === ageCategory)
        ) ?? null
    );
}

test("duplicate recommendation ids require visitType/age disambiguation for hydrate", () => {
    const primary = candidate(
        { visitType: "primary", ageCategory: "adult" },
        [required("m1", "A", "A01"), required("m2", "B", "A02")]
    );
    const repeat = candidate(
        { visitType: "repeat", ageCategory: "adult" },
        [required("m3", "C", "A03")]
    );
    const recommendations = [primary, repeat];

    const processed = processVisitMkb({
        visitId: "org1:1",
        mkbCode: "K07.2",
        visitType: "repeated",
        visitServices: [],
        krStatus: "ok",
        candidates: recommendations,
    });

    assert.equal(processed.recommendationId, "069");
    assert.equal(processed.selection.selected.candidate.visitType, "repeat");
    assert.equal(processed.oukr, 1);

    const wrong = findCandidate(recommendations, processed.recommendationId, null, null);
    // First id hit is primary with 2 required — must NOT be used for hydrate.
    assert.equal(wrong?.visitType, "primary");
    assert.equal(wrong?.measures.length, 2);

    const selected = processed.selection.selected.candidate;
    const exact = findCandidate(
        recommendations,
        processed.recommendationId,
        selected.visitType,
        selected.ageCategory
    );
    assert.equal(exact?.visitType, "repeat");

    const rebuilt = buildMeasuresFromMatchPairs({
        mkbCode: "K07.2",
        candidate: exact,
        matchPairs: extractMatchPairsFromMeasures(processed.measures),
        visitServices: [],
    });
    assert.equal(
        rebuilt.measures.filter((m) => m.section === "required-diagnostics").length,
        1
    );
});
