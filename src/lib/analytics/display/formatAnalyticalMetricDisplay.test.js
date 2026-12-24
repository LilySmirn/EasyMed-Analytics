import assert from "node:assert/strict";
import test from "node:test";
import {
    formatAnalyticalMetricDisplay,
    normalizeAnalyticalDisplayStatus,
} from "./formatAnalyticalMetricDisplay.js";

test("money kind formats lost revenue with the existing currency display", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 1300,
            status: "ok",
            kind: "money",
        }).text,
        "1 300 ₽"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 0,
            status: "ok",
            kind: "money",
        }).text,
        "0 ₽"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "ok",
            kind: "money",
        }).text,
        "—"
    );
});

test("normalizeAnalyticalDisplayStatus maps empty → missing-kr", () => {
    assert.equal(normalizeAnalyticalDisplayStatus("empty"), "missing-kr");
    assert.equal(normalizeAnalyticalDisplayStatus("ok"), "ok");
    assert.equal(normalizeAnalyticalDisplayStatus(undefined), null);
});

test("pending never substitutes with a dash", () => {
    const pending = formatAnalyticalMetricDisplay({
        value: null,
        status: "pending",
        kind: "percent",
    });
    assert.equal(pending.pending, true);
    assert.notEqual(pending.text, "—");

    const inferred = formatAnalyticalMetricDisplay({
        value: null,
        status: null,
        kind: "count",
    });
    assert.equal(inferred.pending, true);
    assert.notEqual(inferred.text, "—");
});

test("pending with an already calculated value keeps that value", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 0,
            status: "pending",
            kind: "count",
        }).text,
        "0"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 12.5,
            status: "pending",
            kind: "percent",
        }).pending,
        undefined
    );
});

test("ready percent uses shared formatter without space before %", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 1.7937,
            status: "ok",
            kind: "percent",
        }).text,
        "1,8%"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 5.7209,
            status: "ok",
            kind: "percent",
        }).text,
        "5,7%"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 1.428571,
            status: "ok",
            kind: "percent",
        }).text,
        "1,4%"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 12.0,
            status: "ok",
            kind: "percent",
        }).text,
        "12%"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 0,
            status: "ok",
            kind: "percent",
        }).text,
        "0%"
    );
});

test("ready count keeps numeric zero", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 0,
            status: "ok",
            kind: "count",
        }).text,
        "0"
    );
});

test("ready count rounds fractional values for display", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 1.4285714285714286,
            status: "ok",
            kind: "count",
        }).text,
        "1,4"
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: 12.5,
            status: "ok",
            kind: "count",
        }).text,
        "12,5"
    );
});

test("partial with value keeps coverage hint without display asterisk", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 50,
        status: "partial",
        kind: "percent",
        coverage: { ready: 3, total: 10 },
    });
    assert.equal(result.text, "50%");
    assert.match(result.title ?? "", /3 из 10/);
});

test("partial without value uses dash with coverage explanation", () => {
    const result = formatAnalyticalMetricDisplay({
        value: null,
        status: "partial",
        kind: "count",
        coverage: { ready: 1, total: 4, calculated: 1 },
    });
    assert.equal(result.text, "—");
    assert.match(result.title ?? "", /1 из 4/);
});

test("missing-kr and error use dash with explanation", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "missing-kr",
            kind: "count",
        }).text,
        "—"
    );
    assert.match(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "missing-kr",
            kind: "count",
        }).title ?? "",
        /отсутствуют/i
    );
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "error",
            kind: "percent",
        }).text,
        "—"
    );
});

test("undefined percent (ready + null) is a dash", () => {
    assert.equal(
        formatAnalyticalMetricDisplay({
            value: null,
            status: "ok",
            kind: "percent",
        }).text,
        "—"
    );
});

test("complete zero stays 0 without asterisk", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 0,
        status: "ok",
        kind: "count",
        coverage: { ready: 10, total: 10, calculated: 10, missingKr: 0, error: 0, pending: 0 },
    });
    assert.equal(result.text, "0");
    assert.equal(result.title, undefined);
});

test("incomplete zero stays 0 and keeps coverage hint after processing finishes", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 0,
        status: "partial",
        kind: "count",
        coverage: {
            ready: 336,
            total: 336,
            calculated: 70,
            missingKr: 266,
            error: 0,
            pending: 0,
            grain: "visit",
        },
    });
    assert.equal(result.text, "0");
    assert.match(result.title ?? "", /70 из 336 приёмов/);
    assert.match(result.title ?? "", /266 приёмов клинические рекомендации недоступны/);
    assert.doesNotMatch(result.title ?? "", /Готово:/);
});

test("ok status with incomplete coverage keeps coverage hint without asterisk", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 76,
        status: "ok",
        kind: "count",
        coverage: {
            ready: 336,
            total: 336,
            missingKr: 266,
            error: 0,
            pending: 0,
            grain: "visit",
        },
        subject: "Назначено сверх КР",
    });
    assert.equal(result.text, "76");
    assert.match(result.title ?? "", /70 из 336/);
    assert.match(result.title ?? "", /Показатель «Назначено сверх КР» рассчитан/);
});

test("load errors are listed separately from missing KR", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 203,
        status: "partial",
        kind: "count",
        coverage: {
            ready: 303,
            total: 303,
            calculated: 163,
            missingKr: 133,
            error: 7,
            pending: 0,
            grain: "visit",
        },
        subject: "Назначено сверх КР",
    });
    assert.equal(result.text, "203");
    assert.match(result.title ?? "", /163 из 303 приёмов/);
    assert.match(result.title ?? "", /133 приёмов клинические рекомендации недоступны/);
    assert.match(result.title ?? "", /7 приёмов ошибки загрузки/);
});

test("visit-mkb grain uses pair wording and incomplete diagnosis coverage", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 12,
        status: "partial",
        kind: "count",
        coverage: {
            ready: 10,
            total: 10,
            calculated: 7,
            missingKr: 1,
            error: 0,
            incomplete: 2,
            pending: 0,
            grain: "visit-mkb",
        },
    });
    assert.equal(result.text, "12");
    assert.match(result.title ?? "", /7 из 10 пар приём × МКБ/);
    assert.match(result.title ?? "", /покрытие диагнозов неполное/);
});

test("complete coverage does not claim Готово from processing ready count", () => {
    const result = formatAnalyticalMetricDisplay({
        value: 18,
        status: "ok",
        kind: "count",
        coverage: {
            ready: 336,
            total: 336,
            calculated: 336,
            missingKr: 0,
            error: 0,
            pending: 0,
        },
    });
    assert.equal(result.text, "18");
    assert.equal(result.title, undefined);
});
