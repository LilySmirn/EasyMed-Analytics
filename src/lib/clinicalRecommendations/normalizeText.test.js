import test from "node:test";
import assert from "node:assert/strict";
import {
    normalizeMkbCode,
    normalizeServiceCode,
    normalizeServiceName,
    normalizeSmnnCodes,
    smnnCodesFingerprint,
} from "./normalizeText.js";

test("normalizeMkbCode uppercases and trims", () => {
    assert.equal(normalizeMkbCode(" i21.0 "), "I21.0");
});

test("normalizeServiceCode strips spaces and maps lookalike cyrillic letters", () => {
    assert.equal(normalizeServiceCode(" а03.26.009 "), "A03.26.009");
    assert.equal(normalizeServiceCode("A03.26.009"), "A03.26.009");
});

test("normalizeServiceName collapses spaces and maps ё", () => {
    assert.equal(normalizeServiceName("  Общий  анализ  крови  "), "общий анализ крови");
    assert.equal(normalizeServiceName("Ёлка"), "елка");
});

test("normalizeSmnnCodes keeps unique codes from arrays and strings", () => {
    assert.deepEqual(normalizeSmnnCodes(null), []);
    assert.deepEqual(normalizeSmnnCodes([]), []);
    assert.deepEqual(normalizeSmnnCodes(["x", "y", "x"]), ["x", "y"]);
    assert.deepEqual(normalizeSmnnCodes(" mono "), ["mono"]);
    assert.equal(smnnCodesFingerprint(["b", "a"]), "a|b");
    assert.equal(smnnCodesFingerprint([]), "");
});
