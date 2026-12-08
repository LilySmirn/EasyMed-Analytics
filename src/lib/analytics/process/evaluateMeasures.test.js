import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMeasures } from "./evaluateMeasures.js";
import { computeRequiredMeasureStats } from "./measureStats.js";

function measure(overrides) {
    return {
        id: "m",
        title: "Мероприятие",
        sCode: null,
        smnnCodes: [],
        evidenceCode: "",
        categoryId: "required-diagnostics",
        categoryTitle: "Диагностика обязательная",
        isRequired: true,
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
        ...overrides,
    };
}

function selected(candidate) {
    return {
        status: "selected",
        selected: {
            candidate,
            matchCount: 0,
            measureCount: candidate.measures.length,
            matchRatio: 0,
            matchedMeasureIds: [],
            matchedVisitServiceIds: [],
        },
        scored: [],
        selectedViaFallback: true,
        fallbackReason: "no-matches",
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
        price: "100",
    };
}

test("multi-MKB overlapping required services dedupe at visit level", () => {
    const visitServices = [visitService("s1", "OAK", "ОАК")];

    const evaluated = evaluateMeasures({
        visitServices,
        selectedByMkb: [
            {
                mkbCode: "A",
                selection: selected({
                    id: "cr-a",
                    title: "KR A",
                    mkbCode: "A",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "test",
                    mkbCodes: ["A"],
                    dateApprovement: "",
                    dateReview: "",
                    measures: [
                        measure({ id: "a1", title: "ОАК", sCode: "OAK" }),
                        measure({ id: "a2", title: "ЭКГ", sCode: "EKG" }),
                    ],
                }),
            },
            {
                mkbCode: "B",
                selection: selected({
                    id: "cr-b",
                    title: "KR B",
                    mkbCode: "B",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "test",
                    mkbCodes: ["B"],
                    dateApprovement: "",
                    dateReview: "",
                    measures: [
                        measure({ id: "b1", title: "ОАК", sCode: "OAK" }),
                        measure({ id: "b2", title: "УЗИ", sCode: "USI" }),
                    ],
                }),
            },
        ],
    });

    const stats = computeRequiredMeasureStats(evaluated.measures);
    assert.equal(stats.oukr, 3);
    assert.equal(stats.matchedRequired, 1);

    const oak = evaluated.measures.find((item) => item.sCode === "OAK");
    assert.ok(oak);
    assert.equal(oak.variants.length, 2);
    assert.deepEqual(oak.sourceMkbCodes.sort(), ["A", "B"]);
});

test("multi-MKB without overlap keeps all required services", () => {
    const evaluated = evaluateMeasures({
        visitServices: [],
        selectedByMkb: [
            {
                mkbCode: "A",
                selection: selected({
                    id: "cr-a",
                    title: "KR A",
                    mkbCode: "A",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "test",
                    mkbCodes: ["A"],
                    dateApprovement: "",
                    dateReview: "",
                    measures: [measure({ id: "a1", title: "ЭКГ", sCode: "EKG" })],
                }),
            },
            {
                mkbCode: "B",
                selection: selected({
                    id: "cr-b",
                    title: "KR B",
                    mkbCode: "B",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "test",
                    mkbCodes: ["B"],
                    dateApprovement: "",
                    dateReview: "",
                    measures: [measure({ id: "b1", title: "УЗИ", sCode: "USI" })],
                }),
            },
        ],
    });

    const stats = computeRequiredMeasureStats(evaluated.measures);
    assert.equal(stats.oukr, 2);
    assert.equal(stats.matchedRequired, 0);
});

test("does not merge services with different codes by title alone", () => {
    const evaluated = evaluateMeasures({
        visitServices: [],
        selectedByMkb: [
            {
                mkbCode: "A",
                selection: selected({
                    id: "cr-a",
                    title: "KR A",
                    mkbCode: "A",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "test",
                    mkbCodes: ["A"],
                    dateApprovement: "",
                    dateReview: "",
                    measures: [
                        measure({ id: "1", title: "Анализ", sCode: "A01" }),
                        measure({ id: "2", title: "Анализ", sCode: "A02" }),
                    ],
                }),
            },
        ],
    });

    assert.equal(computeRequiredMeasureStats(evaluated.measures).oukr, 2);
});
