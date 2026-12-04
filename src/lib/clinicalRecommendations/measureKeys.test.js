import test from "node:test";
import assert from "node:assert/strict";
import {
    aggregateRowKey,
    areSmnnSetsCompatible,
    canMergeMedicationIntoGroup,
    matchUnitKey,
} from "./measureKeys.js";

test("service aggregate key prefers S_CODE over title", () => {
    assert.equal(
        aggregateRowKey({ title: "ОАК", sCode: "A01", categoryId: "required-diagnostics" }),
        "service:code:A01"
    );
    assert.equal(
        aggregateRowKey({ title: "ОАК", sCode: null, categoryId: "indicated-diagnostics" }),
        "service:name:оак"
    );
});

test("medication and treatment with same title get different aggregate keys", () => {
    assert.equal(
        aggregateRowKey({
            title: "Антикоагулянтная терапия",
            categoryId: "medications",
        }),
        "med:name:антикоагулянтная терапия"
    );
    assert.equal(
        aggregateRowKey({
            title: "антикоагулянтная терапия",
            categoryId: "treatment",
        }),
        "service:name:антикоагулянтная терапия"
    );
});

test("SMNN compatibility allows empty but rejects conflicting non-empty sets", () => {
    assert.equal(areSmnnSetsCompatible([], ["a"]), true);
    assert.equal(areSmnnSetsCompatible(["a"], ["a"]), true);
    assert.equal(areSmnnSetsCompatible(["a"], ["b"]), false);
    assert.equal(
        canMergeMedicationIntoGroup([{ smnnCodes: ["a"] }], { smnnCodes: [] }),
        true
    );
    assert.equal(
        canMergeMedicationIntoGroup([{ smnnCodes: ["a"] }], { smnnCodes: ["b"] }),
        false
    );
});

test("match unit collapses medication variants by MNN", () => {
    assert.equal(
        matchUnitKey({
            title: "Апиксабан",
            categoryId: "medications",
            smnnCodes: ["a"],
        }),
        matchUnitKey({
            title: "Апиксабан",
            categoryId: "medications",
            smnnCodes: [],
        })
    );
});
