import test from "node:test";
import assert from "node:assert/strict";
import { buildAppointmentTable } from "./buildAppointmentTable.js";
import { evaluateMeasures } from "../analytics/process/evaluateMeasures.js";
import { computeRequiredMeasureStats } from "../analytics/process/measureStats.js";

function measure(overrides) {
    return {
        id: "m",
        title: "Мероприятие",
        sCode: null,
        smnnCodes: [],
        evidenceCode: "",
        categoryId: "indicated-diagnostics",
        categoryTitle: "Диагностика по показаниям",
        isRequired: false,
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

function selected(candidate, overrides = {}) {
    return {
        status: "selected",
        selected: {
            candidate,
            matchCount: 1,
            measureCount: candidate.measures.length,
            matchRatio: 1 / Math.max(candidate.measures.length, 1),
            matchedMeasureIds: [],
            matchedVisitServiceIds: [],
            ...overrides.selected,
        },
        scored: [],
        selectedViaFallback: overrides.selectedViaFallback ?? false,
        fallbackReason: overrides.fallbackReason ?? null,
    };
}

test("shows the same service in each section and keeps every variant", () => {
    const visitServices = [
        {
            id: "s1",
            serviceId: "svc1",
            code: "A01",
            name: "ОАК",
            originalName: "ОАК",
            normalizedName: "Общий анализ крови",
            newName: "Общий анализ крови",
            price: "500",
        },
        {
            id: "s2",
            serviceId: "svc2",
            code: "B01",
            name: "Вне КР",
            originalName: "Вне КР",
            normalizedName: "Вне КР",
            newName: "Вне КР",
            price: "100",
        },
    ];

    const result = buildAppointmentTable({
        visitServices,
        selectedByMkb: [
            {
                mkbCode: "I21.0",
                selection: selected({
                    id: "cr-a",
                    title: "КР A",
                    mkbCode: "I21.0",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I21.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "m1",
                            title: "Общий анализ крови",
                            sCode: "A01",
                            categoryId: "indicated-diagnostics",
                            comment: "по показаниям",
                        }),
                        measure({
                            id: "m2",
                            title: "Лечение",
                            sCode: null,
                            categoryId: "treatment",
                            source: "treatment",
                        }),
                    ],
                }),
            },
            {
                mkbCode: "I25.1",
                selection: selected({
                    id: "cr-b",
                    title: "КР B",
                    mkbCode: "I25.1",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I25.1"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "m3",
                            title: "Общий анализ крови",
                            sCode: "A01",
                            categoryId: "required-diagnostics",
                            isRequired: true,
                            comment: "обязательно",
                        }),
                    ],
                }),
            },
        ],
    });

    const required = result.rows.filter((row) => row.section === "required-diagnostics");
    const indicated = result.rows.filter((row) => row.section === "indicated-diagnostics");
    const other = result.rows.filter((row) => row.section === "other");
    const evaluated = evaluateMeasures({
        visitServices,
        selectedByMkb: [
            {
                mkbCode: "I21.0",
                selection: selected({
                    id: "cr-a",
                    title: "КР A",
                    mkbCode: "I21.0",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I21.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "m1",
                            title: "Общий анализ крови",
                            sCode: "A01",
                            categoryId: "indicated-diagnostics",
                            comment: "по показаниям",
                        }),
                        measure({
                            id: "m2",
                            title: "Лечение",
                            sCode: null,
                            categoryId: "treatment",
                            source: "treatment",
                        }),
                    ],
                }),
            },
            {
                mkbCode: "I25.1",
                selection: selected({
                    id: "cr-b",
                    title: "КР B",
                    mkbCode: "I25.1",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I25.1"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "m3",
                            title: "Общий анализ крови",
                            sCode: "A01",
                            categoryId: "required-diagnostics",
                            isRequired: true,
                            comment: "обязательно",
                        }),
                    ],
                }),
            },
        ],
    });

    assert.equal(computeRequiredMeasureStats(evaluated.measures).oukr, 1);
    assert.equal(required.length, 1);
    assert.equal(required[0].id, "kr:service:code:A01:required-diagnostics");
    assert.equal(required[0].name, "Общий анализ крови");
    assert.equal(required[0].assigned, true);
    assert.equal(required[0].price, "500");
    assert.equal(required[0].isRequiredByClinicalRecommendation, true);
    assert.equal(required[0].variants.length, 1);
    assert.equal(required[0].variants[0].comment, "обязательно");

    assert.equal(indicated.length, 1);
    assert.equal(indicated[0].id, "kr:service:code:A01:indicated-diagnostics");
    assert.equal(indicated[0].assigned, true);
    assert.equal(indicated[0].price, null);
    assert.equal(indicated[0].priceAccountedInSection, "required-diagnostics");
    assert.equal(indicated[0].isRequiredByClinicalRecommendation, false);
    assert.equal(indicated[0].variants.length, 1);
    assert.equal(indicated[0].variants[0].comment, "по показаниям");
    assert.equal(indicated[0].completed, null);

    assert.ok(other.some((row) => row.name === "Лечение" && row.assigned == null));
    assert.ok(other.some((row) => row.name === "Вне КР" && row.assigned === true && row.price === "100"));
    assert.equal(
        other.filter((row) => row.name === "Общий анализ крови").length,
        0
    );
    assert.equal(result.rows.filter((row) => row.price != null).length, 2);
});

test("does not merge medication and treatment with the same title", () => {
    const result = buildAppointmentTable({
        visitServices: [],
        selectedByMkb: [
            {
                mkbCode: "I48.0",
                selection: selected({
                    id: "cr-1",
                    title: "КР",
                    mkbCode: "I48.0",
                    ageCategory: "adult",
                    visitType: "repeat",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I48.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "med-1",
                            title: "Антикоагулянтная терапия",
                            categoryId: "medications",
                            appointmentType: "drug",
                            source: "treatment",
                            comment: "как препарат",
                        }),
                        measure({
                            id: "tr-1",
                            title: "антикоагулянтная терапия",
                            categoryId: "treatment",
                            source: "treatment",
                            plan: "перевод на ПОАК",
                            duration: "не менее 4 недель",
                        }),
                    ],
                }),
            },
        ],
    });

    const rows = result.rows.filter((row) => row.isClinicalRecommendation);
    assert.equal(rows.length, 2);
    const med = rows.find((row) => row.variants[0].categoryId === "medications");
    const treatment = rows.find((row) => row.variants[0].categoryId === "treatment");
    assert.ok(med);
    assert.ok(treatment);
    assert.equal(treatment.variants[0].plan, "перевод на ПОАК");
});

test("aggregates same medication with dosage variants and keeps clinical fields", () => {
    const result = buildAppointmentTable({
        visitServices: [],
        selectedByMkb: [
            {
                mkbCode: "I48.0",
                selection: selected({
                    id: "cr-1",
                    title: "КР",
                    mkbCode: "I48.0",
                    ageCategory: "adult",
                    visitType: "repeat",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I48.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "a1",
                            title: "Апиксабан",
                            categoryId: "medications",
                            appointmentType: "drug",
                            source: "treatment",
                            smnnCodes: ["smnn-a", "smnn-b"],
                            plan: "5 мг 2 раза в сутки",
                            comment: "стандарт",
                        }),
                        measure({
                            id: "a2",
                            title: "Апиксабан",
                            categoryId: "medications",
                            appointmentType: "drug",
                            source: "treatment",
                            smnnCodes: ["smnn-a", "smnn-b"],
                            plan: null,
                            duration: "не менее 3 недель",
                            comment: "перед кардиоверсией",
                        }),
                        measure({
                            id: "a3",
                            title: "Апиксабан",
                            categoryId: "medications",
                            appointmentType: "drug",
                            source: "treatment",
                            smnnCodes: [],
                            comment: "без SMNN в источнике",
                        }),
                    ],
                }),
            },
        ],
    });

    const rows = result.rows.filter((row) => row.isClinicalRecommendation);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].variants.length, 3);
    assert.ok(rows[0].variants.some((item) => item.plan === "5 мг 2 раза в сутки"));
    assert.ok(rows[0].variants.some((item) => item.duration === "не менее 3 недель"));
    assert.ok(rows[0].variants.some((item) => item.smnnCodes.length === 0));
});

test("does not merge medications with conflicting non-empty SMNN sets", () => {
    const result = buildAppointmentTable({
        visitServices: [],
        selectedByMkb: [
            {
                mkbCode: "I48.0",
                selection: selected({
                    id: "cr-1",
                    title: "КР",
                    mkbCode: "I48.0",
                    ageCategory: "adult",
                    visitType: "repeat",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I48.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "x1",
                            title: "Препарат X",
                            categoryId: "medications",
                            source: "treatment",
                            smnnCodes: ["smnn-1"],
                        }),
                        measure({
                            id: "x2",
                            title: "Препарат X",
                            categoryId: "medications",
                            source: "treatment",
                            smnnCodes: ["smnn-2"],
                        }),
                    ],
                }),
            },
        ],
    });

    const rows = result.rows.filter((row) => row.isClinicalRecommendation);
    assert.equal(rows.length, 2);
});

test("does not merge different medication names even with same S_CODE", () => {
    const result = buildAppointmentTable({
        visitServices: [],
        selectedByMkb: [
            {
                mkbCode: "I48.0",
                selection: selected({
                    id: "cr-1",
                    title: "КР",
                    mkbCode: "I48.0",
                    ageCategory: "adult",
                    visitType: "repeat",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I48.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "d1",
                            title: "Препарат А",
                            sCode: "X01",
                            categoryId: "medications",
                            source: "treatment",
                        }),
                        measure({
                            id: "d2",
                            title: "Препарат Б",
                            sCode: "X01",
                            categoryId: "medications",
                            source: "treatment",
                        }),
                    ],
                }),
            },
        ],
    });

    assert.equal(result.rows.filter((row) => row.isClinicalRecommendation).length, 2);
});

test("keeps unresolved MKB metadata without inventing a selection", () => {
    const result = buildAppointmentTable({
        visitServices: [
            {
                id: "s1",
                serviceId: "svc1",
                code: "A01",
                name: "ОАК",
                originalName: "ОАК",
                normalizedName: "",
                newName: "",
                price: "10",
            },
        ],
        selectedByMkb: [
            {
                mkbCode: "J06.9",
                selection: {
                    status: "ambiguous",
                    reason: "tie",
                    scored: [],
                },
            },
        ],
    });

    assert.equal(result.unresolvedMkb.length, 1);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].isClinicalRecommendation, false);
});

test("renders full KR measure list when selected via fallback with zero matches", () => {
    const result = buildAppointmentTable({
        visitServices: [
            {
                id: "s1",
                serviceId: "svc1",
                code: "Z99",
                name: "Фактическая услуга",
                originalName: "Фактическая услуга",
                normalizedName: "Фактическая услуга",
                newName: "Фактическая услуга",
                price: "100",
            },
        ],
        selectedByMkb: [
            {
                mkbCode: "M17.1",
                selection: selected(
                    {
                        id: "868_1",
                        title: "Гонартроз",
                        mkbCode: "M17.1",
                        ageCategory: "adult",
                        visitType: "primary",
                        status: "ok",
                        source: "minzdrav",
                        mkbCodes: ["M17.1"],
                        dateApprovement: "—",
                        dateReview: "—",
                        measures: [
                            measure({
                                id: "m1",
                                title: "Рентгенография коленного сустава",
                                sCode: "A06",
                                categoryId: "required-diagnostics",
                                isRequired: true,
                            }),
                            measure({
                                id: "m2",
                                title: "МРТ коленного сустава",
                                sCode: "A05",
                                categoryId: "indicated-diagnostics",
                                isRequired: false,
                            }),
                            measure({
                                id: "m3",
                                title: "НПВП",
                                sCode: null,
                                categoryId: "medications",
                                isRequired: false,
                                source: "treatment",
                            }),
                        ],
                    },
                    {
                        selected: {
                            matchCount: 0,
                            measureCount: 3,
                            matchRatio: 0,
                        },
                        selectedViaFallback: true,
                        fallbackReason: "no-matches",
                    }
                ),
            },
        ],
    });

    const krRows = result.rows.filter((row) => row.isClinicalRecommendation);
    const otherRows = result.rows.filter((row) => !row.isClinicalRecommendation);

    assert.equal(result.unresolvedMkb.length, 0);
    assert.equal(krRows.length, 3);
    assert.ok(krRows.every((row) => row.assigned === null));
    assert.equal(
        krRows.filter((row) => row.section === "required-diagnostics").length,
        1
    );
    assert.equal(
        krRows.filter((row) => row.section === "indicated-diagnostics").length,
        1
    );
    assert.equal(krRows.filter((row) => row.section === "other").length, 1);
    assert.equal(otherRows.length, 1);
    assert.equal(otherRows[0].assigned, true);
    assert.equal(otherRows[0].name, "Фактическая услуга");
});

test("does not duplicate visit service price across aggregated rows", () => {
    const result = buildAppointmentTable({
        visitServices: [
            {
                id: "s1",
                serviceId: "svc1",
                code: "A01",
                name: "ОАК",
                originalName: "ОАК",
                normalizedName: "Общий анализ крови",
                newName: "Общий анализ крови",
                price: "500",
            },
        ],
        selectedByMkb: [
            {
                mkbCode: "I21.0",
                selection: selected({
                    id: "cr-a",
                    title: "КР A",
                    mkbCode: "I21.0",
                    ageCategory: "adult",
                    visitType: "primary",
                    status: "ok",
                    source: "minzdrav",
                    mkbCodes: ["I21.0"],
                    dateApprovement: "—",
                    dateReview: "—",
                    measures: [
                        measure({
                            id: "m1",
                            title: "Общий анализ крови",
                            sCode: "A01",
                            categoryId: "required-diagnostics",
                            isRequired: true,
                        }),
                        measure({
                            id: "m2",
                            title: "Общий анализ крови повтор",
                            sCode: "A01",
                            categoryId: "indicated-diagnostics",
                        }),
                    ],
                }),
            },
        ],
    });

    const priced = result.rows.filter((row) => row.price != null);
    assert.equal(priced.length, 1);
    assert.equal(priced[0].price, "500");
});
