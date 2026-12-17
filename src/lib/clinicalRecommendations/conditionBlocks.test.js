import test from "node:test";
import assert from "node:assert/strict";
import { buildConditionView } from "./conditionBlocks.js";

function variant(overrides) {
    return {
        measureId: "m",
        recommendationId: "1021_1",
        recommendationTitle: "Кариес зубов",
        mkbCode: "K02",
        ageCategory: "adult",
        visitType: "primary",
        title: "Услуга",
        sCode: "A02.07.002",
        smnnCodes: [],
        categoryId: "treatment",
        categoryTitle: "Лечение",
        isRequired: false,
        comment: "",
        plan: "",
        duration: "",
        stage: null,
        source: "treatment",
        crDbId: "1021_1-1",
        evidenceCode: "",
        categoryName: null,
        appointmentType: null,
        ageLabel: null,
        groupId: null,
        isOfflabel: false,
        isStationary: false,
        ...overrides,
    };
}

test("diagnosis and recommendation are shown only when variants differ", () => {
    const view = buildConditionView([
        variant({
            measureId: "a",
            comment: "одно условие",
            mkbCode: "K02",
            recommendationId: "1021_1",
            recommendationTitle: "Кариес зубов",
        }),
        variant({
            measureId: "b",
            comment: "одно условие",
            mkbCode: "K02.1",
            recommendationId: "other",
            recommendationTitle: "Другая КР",
            crDbId: "other-1",
        }),
    ]);

    assert.equal(view.blocks.length, 2);
    assert.ok(view.blocks[0].lines.some((line) => line.label === "Диагноз" && line.text === "K02"));
    assert.ok(
        view.blocks[1].lines.some(
            (line) => line.label === "Клиническая рекомендация" && line.text === "Другая КР"
        )
    );
    assert.equal(JSON.stringify(view.blocks.map((block) => block.lines)).includes("other-1"), false);
});
