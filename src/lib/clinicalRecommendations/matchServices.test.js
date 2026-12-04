import test from "node:test";
import assert from "node:assert/strict";
import {
    isMeasureMatchedToService,
    matchMeasuresToVisitServices,
} from "./matchServices.js";

test("matches by normalized S_CODE", () => {
    assert.equal(
        isMeasureMatchedToService(
            { id: "m1", title: "ОАК", sCode: "A03.26.009" },
            { id: "s1", code: "а03.26.009", name: "Другое название" }
        ),
        true
    );
});

test("does not match by name when both codes exist and differ", () => {
    assert.equal(
        isMeasureMatchedToService(
            { id: "m1", title: "Общий анализ крови", sCode: "A01.01.001" },
            {
                id: "s1",
                code: "A01.01.002",
                name: "Общий анализ крови",
                normalizedName: "Общий анализ крови",
            }
        ),
        false
    );
});

test("matches by normalized name when codes are missing", () => {
    assert.equal(
        isMeasureMatchedToService(
            { id: "m1", title: "Общий анализ крови", sCode: null },
            {
                id: "s1",
                code: "",
                name: "ОАК",
                newName: "Общий анализ крови",
            }
        ),
        true
    );
});

test("unique visit service cannot inflate match count", () => {
    const result = matchMeasuresToVisitServices(
        [
            { id: "m1", title: "ОАК", sCode: "A01" },
            { id: "m2", title: "ОАК повтор", sCode: "A01" },
        ],
        [{ id: "s1", code: "A01", name: "ОАК" }]
    );

    assert.equal(result.matchCount, 1);
    assert.equal(result.measureCount, 1);
    assert.deepEqual(result.matchedVisitServiceIds, ["s1"]);
});

test("repeated medication variants count as one match unit", () => {
    const result = matchMeasuresToVisitServices(
        [
            {
                id: "m1",
                title: "Апиксабан",
                sCode: null,
                categoryId: "medications",
                smnnCodes: ["a"],
            },
            {
                id: "m2",
                title: "Апиксабан",
                sCode: null,
                categoryId: "medications",
                smnnCodes: ["a"],
            },
            {
                id: "m3",
                title: "Апиксабан",
                sCode: null,
                categoryId: "medications",
                smnnCodes: [],
            },
        ],
        [
            {
                id: "s1",
                code: "",
                name: "Апиксабан",
                newName: "Апиксабан",
            },
        ]
    );

    assert.equal(result.measureCount, 1);
    assert.equal(result.matchCount, 1);
    assert.equal(result.matchedVisitServiceIds.length, 1);
});
