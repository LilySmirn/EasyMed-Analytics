import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUpstreamRecommendations } from "./normalizeUpstream.js";
import { normalizeSmnnCodes } from "./normalizeText.js";

test("keeps S_CODE and expands age/visit candidates separately", () => {
    const candidates = normalizeUpstreamRecommendations(
        {
            grownup: {
                standards: [
                    {
                        cr_m_id: "100",
                        name: "КР взрослых",
                        status: "act",
                        cr_source: "minzdrav",
                        mkb_codes: ["I21.0"],
                        examinations: [
                            {
                                name: "ОАК",
                                S_CODE: "A01.01.001",
                                SMNN_CODE: null,
                                is_required: 1,
                                stage: 1,
                                is_stationary: 0,
                                cr_db_id: "db-1",
                                comment: "обязательный анализ",
                                pers: { уур: "A", удд: "1" },
                            },
                            {
                                name: "Повторный осмотр",
                                S_CODE: "A01.01.002",
                                is_required: 0,
                                stage: 2,
                                is_stationary: 0,
                            },
                        ],
                        treatments: [],
                    },
                ],
            },
            child: {
                standards: [
                    {
                        cr_m_id: "100",
                        name: "КР взрослых",
                        status: "act",
                        cr_source: "minzdrav",
                        mkb_codes: ["I21.0"],
                        examinations: [
                            {
                                name: "ОАК дети",
                                S_CODE: "A01.01.001",
                                is_required: 1,
                                stage: 1,
                                is_stationary: 0,
                            },
                        ],
                        treatments: [],
                    },
                ],
            },
        },
        "i21.0"
    );

    const adultPrimary = candidates.find(
        (item) => item.ageCategory === "adult" && item.visitType === "primary"
    );
    const adultRepeat = candidates.find(
        (item) => item.ageCategory === "adult" && item.visitType === "repeat"
    );
    const childPrimary = candidates.find(
        (item) => item.ageCategory === "child" && item.visitType === "primary"
    );

    assert.ok(adultPrimary);
    assert.ok(adultRepeat);
    assert.ok(childPrimary);
    assert.equal(adultPrimary.measures[0].sCode, "A01.01.001");
    assert.equal(adultPrimary.measures[0].evidenceCode, "A1");
    assert.deepEqual(adultPrimary.measures[0].smnnCodes, []);
    assert.equal(adultPrimary.measures[0].comment, "обязательный анализ");
    assert.equal(adultPrimary.measures.length, 1);
    assert.equal(adultRepeat.measures[0].sCode, "A01.01.002");
    assert.equal(childPrimary.measures[0].title, "ОАК дети");
});

test("normalizes SMNN_CODE from array, string, empty array and null", () => {
    assert.deepEqual(normalizeSmnnCodes(null), []);
    assert.deepEqual(normalizeSmnnCodes([]), []);
    assert.deepEqual(normalizeSmnnCodes(""), []);
    assert.deepEqual(normalizeSmnnCodes("21.20.10.131-1"), ["21.20.10.131-1"]);
    assert.deepEqual(
        normalizeSmnnCodes(["a", "b", "a", "", null]),
        ["a", "b"]
    );

    const candidates = normalizeUpstreamRecommendations(
        {
            grownup: {
                standards: [
                    {
                        cr_m_id: "300",
                        name: "КР",
                        examinations: [],
                        treatments: [
                            {
                                name: "Апиксабан",
                                type: "drug",
                                S_CODE: null,
                                SMNN_CODE: [
                                    "21.20.10.131-000020-1-00066-0000000000000",
                                    "21.20.10.131-000020-1-00058-0000000000000",
                                    "21.20.10.131-000020-1-00066-0000000000000",
                                ],
                                is_stationary: 0,
                                comment: "профилактика инсульта",
                                plan: "5 мг 2 раза в сутки",
                                duration: "постоянно",
                                cr_db_id: "drug-1",
                            },
                            {
                                name: "Гепарин",
                                type: "drug",
                                S_CODE: null,
                                SMNN_CODE: "smnn-string-1",
                                is_stationary: 0,
                                cr_db_id: "drug-2",
                            },
                            {
                                name: "Варфарин",
                                type: "drug",
                                S_CODE: null,
                                SMNN_CODE: [],
                                is_stationary: 0,
                                cr_db_id: "drug-3",
                            },
                        ],
                    },
                ],
            },
            child: { standards: [] },
        },
        "I48.0"
    );

    const repeat = candidates.find((item) => item.visitType === "repeat");
    assert.ok(repeat);
    assert.equal(repeat.measures.length, 3);

    const apixaban = repeat.measures.find((item) => item.title === "Апиксабан");
    assert.ok(apixaban);
    assert.deepEqual(apixaban.smnnCodes, [
        "21.20.10.131-000020-1-00066-0000000000000",
        "21.20.10.131-000020-1-00058-0000000000000",
    ]);
    assert.equal(apixaban.comment, "профилактика инсульта");
    assert.equal(apixaban.plan, "5 мг 2 раза в сутки");
    assert.equal(apixaban.duration, "постоянно");
    assert.equal(apixaban.categoryId, "medications");

    const heparin = repeat.measures.find((item) => item.title === "Гепарин");
    assert.deepEqual(heparin.smnnCodes, ["smnn-string-1"]);

    const warfarin = repeat.measures.find((item) => item.title === "Варфарин");
    assert.deepEqual(warfarin.smnnCodes, []);
});

test("does not put stationary measures into ambulatory candidates", () => {
    const candidates = normalizeUpstreamRecommendations(
        {
            grownup: {
                standards: [
                    {
                        cr_m_id: "200",
                        name: "КР",
                        examinations: [
                            {
                                name: "Стационар",
                                S_CODE: "S01",
                                is_required: 1,
                                stage: 1,
                                is_stationary: 1,
                            },
                        ],
                        treatments: [],
                    },
                ],
            },
            child: { standards: [] },
        },
        "J06.9"
    );

    assert.equal(
        candidates.some((item) => item.visitType === "primary"),
        false
    );
    assert.equal(
        candidates.some((item) => item.visitType === "inpatient"),
        true
    );
});

test("keeps all source medication variants without collapsing on normalize", () => {
    const candidates = normalizeUpstreamRecommendations(
        {
            grownup: {
                standards: [
                    {
                        cr_m_id: "400",
                        name: "КР",
                        examinations: [],
                        treatments: [
                            {
                                name: "Апиксабан",
                                type: "drug",
                                SMNN_CODE: ["a"],
                                plan: "5 мг",
                                is_stationary: 0,
                                cr_db_id: "1",
                            },
                            {
                                name: "Апиксабан",
                                type: "drug",
                                SMNN_CODE: ["a"],
                                plan: "2.5 мг",
                                is_stationary: 0,
                                cr_db_id: "2",
                            },
                        ],
                    },
                ],
            },
            child: { standards: [] },
        },
        "I48.0"
    );

    const repeat = candidates.find((item) => item.visitType === "repeat");
    assert.equal(repeat.measures.length, 2);
    assert.deepEqual(
        repeat.measures.map((item) => item.plan).sort(),
        ["2.5 мг", "5 мг"]
    );
});
