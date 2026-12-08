import assert from "node:assert/strict";
import test from "node:test";
import { sum } from "./sum.js";
import { count, countUnique } from "./count.js";

test("sum skips null and non-finite values", () => {
    assert.equal(sum([1, null, 2, Number.NaN, 3]), 6);
    assert.equal(sum([]), null);
});

test("count and countUnique helpers", () => {
    assert.equal(count([1, null, 2]), 2);
    assert.equal(
        count(
            [{ ok: true }, { ok: false }, { ok: true }],
            (item) => item.ok
        ),
        2
    );
    assert.equal(
        countUnique([{ id: "a" }, { id: "a" }, { id: "b" }], (item) => item.id),
        2
    );
});
