import test from "node:test";
import assert from "node:assert/strict";
import {
    projectAppointmentTable,
    projectServicesOnlyTable,
} from "./projectAppointmentTable.js";
import { toDisplaySection, toTableSection } from "../../clinicalRecommendations/classifyMeasure.js";
import { evaluateMeasures } from "./evaluateMeasures.js";
import { computeRequiredMeasureStats } from "./measureStats.js";
import { processVisit } from "./processVisit.js";
import { processVisitMkb } from "./processVisitMkb.js";
import { buildMeasuresFromMatchPairs } from "./buildMeasuresFromMatchPairs.js";
import { buildConditionView } from "../../clinicalRecommendations/conditionBlocks.js";
import { mapAppointmentDetailRows } from "../../clinicalRecommendations/mapAppointmentDetailRows.js";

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
            pairs: [],
        },
        scored: [],
        selectedViaFallback: false,
        fallbackReason: null,
    };
}

function candidate(measures, overrides = {}) {
    return {
        id: "1021_1",
        title: "Кариес зубов",
        mkbCode: "K02",
        ageCategory: "adult",
        visitType: "primary",
        status: "ok",
        source: "minzdrav",
        mkbCodes: ["K02"],
        dateApprovement: "—",
        dateReview: "—",
        measures,
        ...overrides,
    };
}

function service(overrides) {
    return {
        id: "s1",
        serviceId: "svc1",
        code: "A02.07.002",
        name: "Зонд",
        originalName: "Зонд",
        normalizedName: "зонд",
        newName: "Зонд",
        price: "500",
        ...overrides,
    };
}

function project(measures, visitServices) {
    const evaluated = evaluateMeasures({
        selectedByMkb: [{ mkbCode: "K02", selection: selected(candidate(measures)) }],
        visitServices,
    });
    return {
        evaluated,
        table: projectAppointmentTable({
            measures: evaluated.measures,
            unmatchedVisitServices: evaluated.unmatchedVisitServices,
        }),
    };
}

function rowSignature(rows) {
    return rows.map((row) => ({
        id: row.id,
        section: row.section,
        name: row.name,
        assigned: row.assigned,
        price: row.price,
        priceAccountedInSection: row.priceAccountedInSection ?? null,
        required: row.isRequiredByClinicalRecommendation,
        completed: row.completed,
        variants: (row.variants ?? []).map((variant) => variant.measureId),
    }));
}

test("same service in different sections becomes separate rows", () => {
    const { evaluated, table } = project(
        [
            measure({
                id: "exam",
                title: "Исследование кариозных полостей",
                sCode: "A02.07.002",
                categoryId: "required-diagnostics",
                categoryTitle: "Диагностика обязательная",
                isRequired: true,
                comment: "диагностика",
            }),
            measure({
                id: "treat",
                title: "Исследование кариозных полостей",
                sCode: "A02.07.002",
                categoryId: "treatment",
                categoryTitle: "Лечение",
                source: "treatment",
                comment: "лечение",
                plan: "боры",
            }),
        ],
        []
    );

    const clinical = table.rows.filter((row) => row.isClinicalRecommendation);
    // Unassigned treatment is hidden; required stays.
    assert.equal(clinical.length, 1);
    assert.equal(clinical[0].section, "required-diagnostics");
    assert.equal(clinical[0].id, "kr:service:code:A02.07.002:required-diagnostics");
    assert.equal(clinical[0].isRequiredByClinicalRecommendation, true);
    assert.deepEqual(
        clinical[0].variants.map((variant) => variant.measureId),
        ["exam"]
    );
    assert.equal(computeRequiredMeasureStats(evaluated.measures).oukr, 1);
    assert.equal(evaluated.measures.length, 1);
    assert.equal(evaluated.measures[0].variants.length, 2);
});

test("same service inside one section stays one row and keeps every variant when assigned", () => {
    const visitServices = [service({ id: "visit-prep", code: "A16.07.002", price: "10" })];
    const { evaluated, table } = project(
        [
            measure({
                id: "t1",
                title: "Препарирование",
                sCode: "A16.07.002",
                categoryId: "treatment",
                categoryTitle: "Лечение",
                source: "treatment",
                comment: "первый",
                plan: "схема 1",
            }),
            measure({
                id: "t2",
                title: "Препарирование",
                sCode: "A16.07.002",
                categoryId: "treatment",
                categoryTitle: "Лечение",
                source: "treatment",
                comment: "второй",
                plan: "схема 2",
            }),
        ],
        visitServices
    );

    const clinical = table.rows.filter((row) => row.isClinicalRecommendation);
    assert.equal(clinical.length, 1);
    assert.equal(clinical[0].section, "treatment");
    assert.equal(clinical[0].assigned, true);
    assert.deepEqual(
        clinical[0].variants.map((variant) => variant.comment),
        ["первый", "второй"]
    );
    assert.deepEqual(
        clinical[0].variants.map((variant) => variant.plan),
        ["схема 1", "схема 2"]
    );
    assert.equal(evaluated.measures[0].variants.length, 2);
});

test("factual price is shown once and the assignment is not counted twice", () => {
    const visitServices = [service({ id: "visit-service", price: "250 ₽" })];
    const { table } = project(
        [
            measure({
                id: "exam",
                title: "Зонд",
                sCode: "A02.07.002",
                categoryId: "required-diagnostics",
                categoryTitle: "Диагностика обязательная",
                isRequired: true,
                comment: "диагностика",
            }),
            measure({
                id: "treat-1",
                title: "Зонд",
                sCode: "A02.07.002",
                categoryId: "treatment",
                categoryTitle: "Лечение",
                source: "treatment",
                comment: "лечение 1",
            }),
            measure({
                id: "treat-2",
                title: "Зонд",
                sCode: "A02.07.002",
                categoryId: "treatment",
                categoryTitle: "Лечение",
                source: "treatment",
                comment: "лечение 2",
                plan: "охлаждение",
            }),
        ],
        visitServices
    );

    const probeRows = table.rows.filter((row) => row.code === "A02.07.002");
    assert.equal(probeRows.length, 2);
    assert.ok(probeRows.every((row) => row.assigned === true));
    assert.ok(probeRows.every((row) => row.completed == null));
    const priced = probeRows.filter((row) => row.price != null);
    assert.equal(priced.length, 1);
    assert.equal(priced[0].section, "required-diagnostics");
    assert.equal(priced[0].price, "250 ₽");
    const secondary = probeRows.find((row) => row.section === "treatment");
    assert.equal(secondary.price, null);
    assert.equal(secondary.priceAccountedInSection, "required-diagnostics");

    const factualIds = new Set(
        table.rows
            .filter((row) => row.assigned === true && row.matchedVisitServiceId)
            .map((row) => row.matchedVisitServiceId)
    );
    assert.equal(factualIds.size, 1);
    assert.equal(
        table.rows.filter((row) => row.matchedVisitServiceId === "visit-service" && row.price != null)
            .length,
        1
    );
    assert.equal(
        table.rows.filter((row) => row.isClinicalRecommendation === false).length,
        0
    );
});

test("unmatched recommendation rows stay, and excel-only services stay in beyond-kr", () => {
    const { table } = project(
        [
            measure({
                id: "unmatched",
                title: "Осмотр",
                sCode: "A01.07.001",
                categoryId: "required-diagnostics",
                categoryTitle: "Диагностика обязательная",
                isRequired: true,
                comment: "осмотр",
            }),
        ],
        [
            service({
                id: "excel-only",
                code: "B01.003.001",
                name: "Вне КР",
                originalName: "Вне КР",
                normalizedName: "Вне КР",
                newName: "Вне КР",
                price: "100",
            }),
        ]
    );

    const recommendation = table.rows.find((row) => row.code === "A01.07.001");
    const excel = table.rows.find((row) => row.name === "Вне КР");
    assert.ok(recommendation);
    assert.equal(recommendation.assigned, null);
    assert.equal(recommendation.section, "required-diagnostics");
    assert.ok(excel);
    assert.equal(excel.section, "beyond-kr");
    assert.equal(excel.isClinicalRecommendation, false);
    assert.equal(excel.assigned, true);
    assert.equal(excel.price, "100");
    assert.equal(excel.variants.length, 0);
});

test("more display rows do not change OUKR or multi-diagnosis dedup", () => {
    const shared = measure({
        id: "shared-required",
        title: "Осмотр",
        sCode: "A01.07.001",
        categoryId: "required-diagnostics",
        categoryTitle: "Диагностика обязательная",
        isRequired: true,
        comment: "общий осмотр",
    });
    const treatmentCopy = measure({
        id: "shared-treatment",
        title: "Осмотр",
        sCode: "A01.07.001",
        categoryId: "treatment",
        categoryTitle: "Лечение",
        source: "treatment",
        comment: "лечебный осмотр",
    });
    const visitServices = [service({ id: "svc", code: "A01.07.001", price: "80" })];
    const processed = processVisit({
        visit: {
            id: "visit-1",
            visitType: "primary",
            mkbCodes: ["K02", "K02.1"],
            services: visitServices,
        },
        krByMkb: {
            K02: {
                status: "ok",
                candidates: [candidate([shared], { mkbCode: "K02", mkbCodes: ["K02"] })],
            },
            "K02.1": {
                status: "ok",
                candidates: [
                    candidate([treatmentCopy], {
                        id: "1021_1",
                        mkbCode: "K02.1",
                        mkbCodes: ["K02.1"],
                    }),
                ],
            },
        },
    });
    const table = projectAppointmentTable({
        measures: processed.measures,
        unmatchedVisitServices: processed.unmatchedVisitServices,
    });
    const clinical = table.rows.filter((row) => row.isClinicalRecommendation);

    assert.equal(processed.oukr, 1);
    assert.equal(processed.matchedRequired, 1);
    assert.equal(clinical.filter((row) => row.section === "required-diagnostics").length, 1);
    assert.equal(clinical.filter((row) => row.section === "treatment").length, 1);
    assert.equal(clinical.length, 2);
    assert.equal(table.rows.filter((row) => row.price != null).length, 1);
    assert.equal(
        new Set(clinical.map((row) => row.matchedVisitServiceId)).size,
        1
    );
});

test("cold matching and warm rebuild project the same table", () => {
    const measures = [
        measure({
            id: "exam",
            title: "Зонд",
            sCode: "A02.07.002",
            categoryId: "required-diagnostics",
            categoryTitle: "Диагностика обязательная",
            isRequired: true,
            comment: "диагностика",
            crDbId: "1021_1-4",
        }),
        measure({
            id: "treat",
            title: "Зонд",
            sCode: "A02.07.002",
            categoryId: "treatment",
            categoryTitle: "Лечение",
            source: "treatment",
            comment: "лечение",
            plan: "боры",
            crDbId: "1021_1-19",
        }),
    ];
    const visitServices = [service({ id: "svc", price: "250" })];
    const krCandidate = candidate(measures);
    const coldProcessed = processVisitMkb({
        visitId: "org1:1",
        mkbCode: "K02",
        visitType: "primary",
        visitServices,
        krStatus: "ok",
        candidates: [krCandidate],
    });
    const warmBuilt = buildMeasuresFromMatchPairs({
        mkbCode: "K02",
        candidate: coldProcessed.selection.selected.candidate,
        matchPairs: coldProcessed.selection.selected.pairs,
        visitServices,
    });
    const coldTable = projectAppointmentTable({
        measures: coldProcessed.measures,
        unmatchedVisitServices: coldProcessed.unmatchedVisitServices,
    });
    const warmTable = projectAppointmentTable({
        measures: warmBuilt.measures,
        unmatchedVisitServices: warmBuilt.unmatchedVisitServices,
    });

    assert.deepEqual(rowSignature(coldTable.rows), rowSignature(warmTable.rows));
    assert.equal(coldProcessed.oukr, computeRequiredMeasureStats(warmBuilt.measures).oukr);
    assert.equal(coldTable.rows.filter((row) => row.price != null).length, 1);
});

test("condition blocks keep differing comments and plans and hide internal ids", () => {
    const view = buildConditionView([
        measure({
            id: "a",
            comment: "условие А",
            plan: "5 мг",
            duration: "7 дней",
            evidenceCode: "1A",
            categoryName: "Лучевая диагностика",
            crDbId: "1021_1-18",
            mkbCode: "K02",
            recommendationId: "1021_1",
            recommendationTitle: "Кариес зубов",
        }),
        measure({
            id: "b",
            comment: "условие Б",
            plan: "",
            crDbId: "1021_1-19",
            mkbCode: "K02",
            recommendationId: "1021_1",
            recommendationTitle: "Кариес зубов",
        }),
        measure({
            id: "c",
            comment: "условие А",
            plan: "5 мг",
            duration: "7 дней",
            evidenceCode: "1A",
            categoryName: "Лучевая диагностика",
            crDbId: "1021_1-26",
            mkbCode: "K02",
            recommendationId: "1021_1",
            recommendationTitle: "Кариес зубов",
        }),
    ]);

    assert.equal(view.label, "2 условий");
    assert.equal(view.blocks.length, 2);
    assert.equal(view.blocks[0].variants.length, 2);
    assert.deepEqual(
        view.blocks[0].variants.map((variant) => variant.crDbId),
        ["1021_1-18", "1021_1-26"]
    );
    assert.equal(view.blocks[1].variants[0].id, "b");
    const visible = JSON.stringify(view.blocks.map((block) => block.lines));
    assert.equal(visible.includes("1021_1-18"), false);
    assert.equal(visible.includes("1021_1-19"), false);
    assert.match(visible, /условие А/);
    assert.match(visible, /условие Б/);
    assert.match(visible, /5 мг/);
    assert.match(visible, /7 дней/);
    assert.match(visible, /Лучевая диагностика/);
    assert.match(visible, /1A/);
    assert.equal(visible.includes("Диагноз"), false);
});

test("a single informative variant is labeled Условия, an empty one has no control", () => {
    const one = buildConditionView([
        measure({
            id: "only",
            comment: "только комментарий",
            crDbId: "hidden",
        }),
    ]);
    const empty = buildConditionView([
        measure({
            id: "blank",
            comment: "",
            plan: "",
            categoryTitle: "Лечение",
            crDbId: "still-hidden",
        }),
    ]);

    assert.equal(one.label, "Условия");
    assert.equal(one.blocks.length, 1);
    assert.equal(JSON.stringify(one.blocks[0].lines).includes("hidden"), false);
    assert.equal(one.blocks[0].variants[0].crDbId, "hidden");
    assert.equal(empty.label, null);
    assert.equal(empty.blocks.length, 0);
});

test("mock rows without variants stay renderable", () => {
    const mapped = mapAppointmentDetailRows([
        {
            id: "s10",
            serviceId: "s10",
            code: "s10",
            name: "ЭКГ в 12 отведениях",
            assigned: true,
            reasonNotAssigned: "-",
            price: "1 850 ₽",
            completed: true,
            isClinicalRecommendation: true,
            isRequiredByClinicalRecommendation: true,
            section: "required-diagnostics",
        },
        {
            id: "s17",
            serviceId: "s17",
            code: "s17",
            name: "КТ грудной клетки",
            assigned: true,
            reasonNotAssigned: "-",
            price: "4 950 ₽",
            completed: true,
            isClinicalRecommendation: false,
            isRequiredByClinicalRecommendation: false,
            section: "beyond-kr",
        },
    ]);

    assert.equal(mapped.length, 2);
    assert.deepEqual(mapped[0].variants, []);
    assert.equal(mapped[0].price, "1 850 ₽");
    assert.equal(mapped[0].completed, true);
    assert.equal(mapped[0].section, "required-diagnostics");
    assert.equal(mapped[1].section, "beyond-kr");
    assert.equal(buildConditionView(mapped[0].variants).label, null);
    assert.equal(mapped[0].priceAccountedInSection, null);
});

test("toDisplaySection maps analytical categories to the seven UI sections", () => {
    assert.equal(toDisplaySection("required-diagnostics"), "required-diagnostics");
    assert.equal(toDisplaySection("indicated-diagnostics"), "indicated-diagnostics");
    assert.equal(toDisplaySection("treatment"), "treatment");
    assert.equal(toDisplaySection("medications"), "medications");
    assert.equal(toDisplaySection("vaccination"), "vaccination");
    assert.equal(toDisplaySection("scales"), "other");
    assert.equal(toDisplaySection("lifestyle"), "other");
    assert.equal(toDisplaySection("other"), "other");
    assert.equal(toDisplaySection("unknown"), "other");
    // Analytical coarse mapping stays unchanged for OUKR.
    assert.equal(toTableSection("treatment"), "other");
    assert.equal(toTableSection("medications"), "other");
    assert.equal(toTableSection("scales"), "other");
    assert.equal(toTableSection("required-diagnostics"), "required-diagnostics");
});

test("display projection keeps section order and filters non-required unassigned rows", () => {
    const visitServices = [
        service({
            id: "ind",
            code: "A02",
            name: "Показание",
            newName: "Показание",
            price: "10",
        }),
        service({
            id: "treat",
            code: "A03",
            name: "Лечение факт",
            newName: "Лечение факт",
            price: "20",
        }),
        service({
            id: "scale",
            code: "A04",
            name: "Шкала факт",
            newName: "Шкала факт",
            price: "30",
        }),
        service({
            id: "extra",
            code: "Z01",
            name: "Сверх",
            newName: "Сверх",
            price: "40",
        }),
    ];
    const { evaluated, table } = project(
        [
            measure({
                id: "req-yes",
                title: "Обяз Да",
                sCode: null,
                categoryId: "required-diagnostics",
                isRequired: true,
            }),
            measure({
                id: "req-no",
                title: "Обяз Нет",
                sCode: "A01.99",
                categoryId: "required-diagnostics",
                isRequired: true,
            }),
            measure({
                id: "ind-yes",
                title: "Показание",
                sCode: "A02",
                categoryId: "indicated-diagnostics",
            }),
            measure({
                id: "ind-no",
                title: "Показание скрыть",
                sCode: "A02.99",
                categoryId: "indicated-diagnostics",
            }),
            measure({
                id: "tr-yes",
                title: "Лечение факт",
                sCode: "A03",
                categoryId: "treatment",
                source: "treatment",
            }),
            measure({
                id: "tr-no",
                title: "Лечение скрыть",
                sCode: "A03.99",
                categoryId: "treatment",
                source: "treatment",
            }),
            measure({
                id: "med",
                title: "Парацетамол",
                sCode: null,
                categoryId: "medications",
                source: "treatment",
                appointmentType: "drug",
            }),
            measure({
                id: "vac-no",
                title: "Вакцина скрыть",
                sCode: "A05.99",
                categoryId: "vaccination",
            }),
            measure({
                id: "scale-yes",
                title: "Шкала факт",
                sCode: "A04",
                categoryId: "scales",
            }),
            measure({
                id: "life-no",
                title: "Диета скрыть",
                sCode: null,
                categoryId: "lifestyle",
            }),
        ],
        visitServices
    );

    const sections = table.rows.map((row) => row.section);
    const order = ["required-diagnostics", "indicated-diagnostics", "treatment", "other", "beyond-kr"];
    let lastRank = -1;
    for (const section of sections) {
        const rank = order.indexOf(section);
        assert.ok(rank >= lastRank, `section order broken at ${section}`);
        lastRank = rank;
    }

    assert.ok(table.rows.some((row) => row.name === "Обяз Да" && row.assigned == null));
    assert.ok(table.rows.some((row) => row.name === "Обяз Нет" && row.assigned == null));
    assert.ok(table.rows.some((row) => row.name === "Показание" && row.assigned === true));
    assert.equal(table.rows.filter((row) => row.name === "Показание скрыть").length, 0);
    assert.ok(table.rows.some((row) => row.name === "Лечение факт" && row.section === "treatment"));
    assert.equal(table.rows.filter((row) => row.name === "Лечение скрыть").length, 0);
    assert.equal(table.rows.filter((row) => row.section === "medications").length, 0);
    assert.equal(table.rows.filter((row) => row.name === "Парацетамол").length, 0);
    assert.equal(table.rows.filter((row) => row.section === "vaccination").length, 0);
    assert.ok(table.rows.some((row) => row.name === "Шкала факт" && row.section === "other"));
    assert.equal(table.rows.filter((row) => row.name === "Диета скрыть").length, 0);
    assert.ok(table.rows.some((row) => row.name === "Сверх" && row.section === "beyond-kr"));

    // Analytics still keep medications / unassigned non-required measures.
    assert.ok(evaluated.measures.some((item) => item.categoryId === "medications"));
    assert.ok(evaluated.measures.some((item) => item.categoryId === "lifestyle"));
    assert.equal(computeRequiredMeasureStats(evaluated.measures).oukr, 2);
});

test("matched service hidden by medications stub does not appear in beyond-kr", () => {
    const visitServices = [
        service({
            id: "drug-svc",
            code: "X99",
            name: "Парацетамол",
            newName: "Парацетамол",
            price: "55",
        }),
    ];
    const { evaluated, table } = project(
        [
            measure({
                id: "med",
                title: "Парацетамол",
                sCode: "X99",
                categoryId: "medications",
                source: "treatment",
                appointmentType: "drug",
            }),
        ],
        visitServices
    );

    assert.equal(evaluated.unmatchedVisitServices.length, 0);
    assert.equal(table.rows.filter((row) => row.section === "beyond-kr").length, 0);
    assert.equal(table.rows.filter((row) => row.section === "medications").length, 0);
    assert.ok(evaluated.measures.some((item) => item.matchedVisitServiceId === "drug-svc"));
});

test("price stays on visible sibling when medications stub row is filtered", () => {
    // Simulate analytics output where the same factual service is linked to both
    // a medications measure and a treatment measure (independent aggregate keys).
    const table = projectAppointmentTable({
        measures: [
            {
                key: "med:name:зонд",
                title: "Зонд",
                sCode: "A02.07.002",
                categoryId: "medications",
                sourceCategoryId: "medications",
                section: "other",
                isRequired: false,
                matchedVisitServiceId: "shared",
                price: "250",
                variants: [
                    {
                        measureId: "med",
                        recommendationId: "cr",
                        recommendationTitle: "КР",
                        mkbCode: "K02",
                        ageCategory: "adult",
                        visitType: "primary",
                        title: "Зонд",
                        sCode: "A02.07.002",
                        smnnCodes: [],
                        categoryId: "medications",
                        categoryTitle: "Медикаменты",
                        isRequired: false,
                        comment: "",
                        plan: "",
                        duration: "",
                        stage: 1,
                        source: "treatment",
                        crDbId: null,
                        evidenceCode: "",
                        categoryName: null,
                        appointmentType: "drug",
                        ageLabel: null,
                        groupId: null,
                        isOfflabel: false,
                        isStationary: false,
                    },
                ],
                sourceMkbCodes: ["K02"],
                sourceRecommendationIds: ["cr"],
            },
            {
                key: "service:code:A02.07.002",
                title: "Зонд",
                sCode: "A02.07.002",
                categoryId: "treatment",
                sourceCategoryId: "treatment",
                section: "other",
                isRequired: false,
                matchedVisitServiceId: "shared",
                price: "250",
                variants: [
                    {
                        measureId: "treat",
                        recommendationId: "cr",
                        recommendationTitle: "КР",
                        mkbCode: "K02",
                        ageCategory: "adult",
                        visitType: "primary",
                        title: "Зонд",
                        sCode: "A02.07.002",
                        smnnCodes: [],
                        categoryId: "treatment",
                        categoryTitle: "Лечение",
                        isRequired: false,
                        comment: "",
                        plan: "",
                        duration: "",
                        stage: 1,
                        source: "treatment",
                        crDbId: null,
                        evidenceCode: "",
                        categoryName: null,
                        appointmentType: null,
                        ageLabel: null,
                        groupId: null,
                        isOfflabel: false,
                        isStationary: false,
                    },
                ],
                sourceMkbCodes: ["K02"],
                sourceRecommendationIds: ["cr"],
            },
        ],
        unmatchedVisitServices: [],
    });

    assert.equal(table.rows.length, 1);
    assert.equal(table.rows[0].section, "treatment");
    assert.equal(table.rows[0].price, "250");
    assert.equal(table.rows[0].priceAccountedInSection, null);
});

test("projectServicesOnlyTable uses factual-unmatched, not beyond-kr", () => {
    const rows = projectServicesOnlyTable([
        service({ id: "s1", name: "Услуга", newName: "Услуга", price: "1" }),
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].section, "factual-unmatched");
    assert.equal(rows[0].isClinicalRecommendation, false);
    assert.equal(rows[0].assigned, true);
});

test("hides required-diagnostics entirely when the selected KR has no required measures", () => {
    const { evaluated, table } = project(
        [
            measure({
                id: "tr",
                title: "Наблюдение",
                sCode: null,
                categoryId: "treatment",
                categoryTitle: "Лечение",
                source: "treatment",
            }),
        ],
        [
            service({
                id: "excel-only",
                code: "B01",
                name: "Сверх КР",
                originalName: "Сверх КР",
                normalizedName: "сверх кр",
                newName: "Сверх КР",
                price: "100",
            }),
        ]
    );

    assert.equal(computeRequiredMeasureStats(evaluated.measures).oukr, 0);
    assert.equal(
        table.rows.filter((row) => row.section === "required-diagnostics").length,
        0
    );
    assert.equal(table.rows.filter((row) => row.section === "treatment").length, 0);
    assert.equal(table.rows.length, 1);
    assert.equal(table.rows[0].section, "beyond-kr");
    assert.equal(table.rows[0].name, "Сверх КР");
});

test("keeps required-diagnostics with only unassigned measures", () => {
    const { evaluated, table } = project(
        [
            measure({
                id: "req-1",
                title: "ОАК",
                sCode: "A01.99.001",
                categoryId: "required-diagnostics",
                categoryTitle: "Диагностика обязательная",
                isRequired: true,
            }),
            measure({
                id: "req-2",
                title: "Биохимия",
                sCode: "A01.99.002",
                categoryId: "required-diagnostics",
                categoryTitle: "Диагностика обязательная",
                isRequired: true,
            }),
            measure({
                id: "ind",
                title: "МРТ скрыть",
                sCode: "A05.99",
                categoryId: "indicated-diagnostics",
            }),
        ],
        [
            service({
                id: "excel-only",
                code: "Z01",
                name: "Сверх",
                newName: "Сверх",
                price: "50",
            }),
        ]
    );

    const required = table.rows.filter((row) => row.section === "required-diagnostics");
    assert.equal(computeRequiredMeasureStats(evaluated.measures).oukr, 2);
    assert.equal(computeRequiredMeasureStats(evaluated.measures).matchedRequired, 0);
    assert.equal(required.length, 2);
    assert.ok(required.every((row) => row.assigned == null));
    assert.equal(table.rows.filter((row) => row.section === "indicated-diagnostics").length, 0);
    assert.ok(table.rows.some((row) => row.section === "beyond-kr" && row.name === "Сверх"));
});
