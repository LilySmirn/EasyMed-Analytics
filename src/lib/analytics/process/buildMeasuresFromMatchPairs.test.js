import assert from "node:assert/strict";
import test from "node:test";
import {
    buildMeasuresFromMatchPairs,
    extractMatchPairsFromMeasures,
    rollupMeasuresFromMatchPairs,
} from "./buildMeasuresFromMatchPairs.js";
import { evaluateMeasures } from "./evaluateMeasures.js";
import { processVisitMkb } from "./processVisitMkb.js";
import { mergeProcessedMeasures } from "./mergeProcessedMeasures.js";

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

function candidate(mkb, measures) {
    return {
        id: `cr-${mkb}`,
        title: `KR ${mkb}`,
        mkbCode: mkb,
        ageCategory: "adult",
        visitType: "primary",
        status: "active",
        source: "test",
        mkbCodes: [mkb],
        dateApprovement: "",
        dateReview: "",
        measures,
    };
}

function service(id, code, name) {
    return {
        id,
        serviceId: id,
        code,
        name,
        originalName: name,
        normalizedName: name.toLowerCase(),
        newName: "",
        price: "100",
    };
}

test("buildMeasuresFromMatchPairs reproduces evaluateMeasures without rematching", () => {
    const cand = candidate("K07", [
        required("m1", "ОАК", "A01"),
        required("m2", "ЭКГ", "A02"),
    ]);
    const visitServices = [service("s1", "A01", "ОАК")];

    const processed = processVisitMkb({
        visitId: "v1",
        mkbCode: "K07",
        visitType: "primary",
        visitServices,
        krStatus: "ok",
        candidates: [cand],
    });

    const pairs = extractMatchPairsFromMeasures(processed.measures);
    const rebuilt = buildMeasuresFromMatchPairs({
        mkbCode: "K07",
        candidate: cand,
        matchPairs: pairs,
        visitServices,
    });

    assert.equal(rebuilt.measures.length, processed.measures.length);
    assert.equal(
        rebuilt.measures.filter((m) => m.section === "required-diagnostics").length,
        processed.measures.filter((m) => m.section === "required-diagnostics").length
    );
    assert.equal(
        rebuilt.measures.find((m) => m.sCode === "A01")?.matchedVisitServiceId,
        "s1"
    );
});

test("multi-MKB rollup via match pairs matches evaluateMeasures dedupe", () => {
    const candA = candidate("A", [
        required("m1", "ОАК", "A01"),
        required("m2", "ЭКГ", "A02"),
    ]);
    const candB = candidate("B", [
        required("m3", "ОАК", "A01"),
        required("m4", "УЗИ", "A03"),
    ]);
    const visitServices = [service("s1", "A01", "ОАК")];

    const direct = evaluateMeasures({
        selectedByMkb: [
            {
                mkbCode: "A",
                selection: {
                    status: "selected",
                    selected: {
                        candidate: candA,
                        matchCount: 1,
                        measureCount: 2,
                        matchRatio: 0.5,
                        matchedMeasureIds: ["m1"],
                        matchedVisitServiceIds: ["s1"],
                    },
                    scored: [],
                    selectedViaFallback: false,
                    fallbackReason: null,
                },
            },
            {
                mkbCode: "B",
                selection: {
                    status: "selected",
                    selected: {
                        candidate: candB,
                        matchCount: 1,
                        measureCount: 2,
                        matchRatio: 0.5,
                        matchedMeasureIds: ["m3"],
                        matchedVisitServiceIds: ["s1"],
                    },
                    scored: [],
                    selectedViaFallback: false,
                    fallbackReason: null,
                },
            },
        ],
        visitServices,
    });

    const rolled = rollupMeasuresFromMatchPairs({
        selectedByMkb: [
            {
                mkbCode: "A",
                candidate: candA,
                matchPairs: [
                    { measureId: "m1", visitServiceId: "s1" },
                    { measureId: "m2", visitServiceId: null },
                ],
            },
            {
                mkbCode: "B",
                candidate: candB,
                matchPairs: [
                    { measureId: "m3", visitServiceId: "s1" },
                    { measureId: "m4", visitServiceId: null },
                ],
            },
        ],
        visitServices,
    });

    assert.equal(rolled.measures.filter((m) => m.section === "required-diagnostics").length, 3);
    assert.equal(direct.measures.filter((m) => m.section === "required-diagnostics").length, 3);
});

test("mergeProcessedMeasures preserves multi-MKB required dedupe", () => {
    const visitServices = [service("s1", "A01", "ОАК")];
    const mkbA = processVisitMkb({
        visitId: "v1",
        mkbCode: "A",
        visitType: "primary",
        visitServices,
        krStatus: "ok",
        candidates: [
            candidate("A", [required("m1", "ОАК", "A01"), required("m2", "ЭКГ", "A02")]),
        ],
    });
    const mkbB = processVisitMkb({
        visitId: "v1",
        mkbCode: "B",
        visitType: "primary",
        visitServices,
        krStatus: "ok",
        candidates: [
            candidate("B", [required("m3", "ОАК", "A01"), required("m4", "УЗИ", "A03")]),
        ],
    });

    const merged = mergeProcessedMeasures({
        diagnoses: [mkbA, mkbB],
        visitServices,
    });
    assert.equal(merged.measures.filter((m) => m.section === "required-diagnostics").length, 3);
});
