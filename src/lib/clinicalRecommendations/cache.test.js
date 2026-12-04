import test from "node:test";
import assert from "node:assert/strict";
import {
    buildKrCacheKey,
    clearKrInFlightForTests,
    isValidCachedPayload,
    readKrCache,
    withKrInFlight,
    writeKrCache,
} from "./cache.js";

function installMemorySessionStorage() {
    /** @type {Map<string, string>} */
    const store = new Map();
    const sessionStorage = {
        getItem(key) {
            return store.has(key) ? store.get(key) : null;
        },
        setItem(key, value) {
            store.set(key, String(value));
        },
        removeItem(key) {
            store.delete(key);
        },
    };

    globalThis.window = { sessionStorage };
    return store;
}

test("cache key uses normalized MKB and bumped payload version", () => {
    assert.equal(buildKrCacheKey(" i21.0 "), "easymed-analytics:kr:v2:I21.0");
});

test("write/read roundtrip and reject corrupt payload", () => {
    const store = installMemorySessionStorage();
    const payload = { code: "I21.0", recommendations: [] };

    assert.equal(writeKrCache("i21.0", payload), true);
    assert.deepEqual(readKrCache("I21.0"), payload);

    store.set(buildKrCacheKey("I21.0"), "{not-json");
    assert.equal(readKrCache("I21.0"), null);

    assert.equal(isValidCachedPayload({ code: "I21.0" }), false);
});

test("in-flight map deduplicates parallel requests", async () => {
    clearKrInFlightForTests();
    let calls = 0;

    const tasks = [
        withKrInFlight("I21.0", async () => {
            calls += 1;
            await new Promise((resolve) => setTimeout(resolve, 20));
            return { code: "I21.0", recommendations: [] };
        }),
        withKrInFlight("I21.0", async () => {
            calls += 1;
            return { code: "I21.0", recommendations: [] };
        }),
    ];

    const results = await Promise.all(tasks);
    assert.equal(calls, 1);
    assert.equal(results[0].code, "I21.0");
    assert.equal(results[1].code, "I21.0");
    clearKrInFlightForTests();
});
