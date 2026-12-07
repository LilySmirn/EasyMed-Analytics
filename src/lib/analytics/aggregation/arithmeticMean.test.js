import assert from "node:assert/strict";
import test from "node:test";
import { arithmeticMean } from "./arithmeticMean.js";

test("returns null for empty input", () => {
    assert.equal(arithmeticMean([]), null);
});

test("gives each sample equal weight", () => {
    assert.equal(arithmeticMean([75, 100, 50, 0]), 56.25);
});
