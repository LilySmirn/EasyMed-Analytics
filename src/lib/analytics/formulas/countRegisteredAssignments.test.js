import assert from "node:assert/strict";
import test from "node:test";
import {
    computeVisitAssignedTotal,
    computeVisitWithoutAssignments,
    countRegisteredAssignments,
    isTechnicalAssignmentLine,
} from "./countRegisteredAssignments.js";

function line(overrides = {}) {
    return {
        id: "org1:1-10-0",
        serviceId: "org1:10",
        serviceSourceId: "10",
        qty: 1,
        price: "100",
        ...overrides,
    };
}

test("one visit-service line counts as one assignment regardless of qty", () => {
    assert.equal(
        countRegisteredAssignments([
            line({ qty: 1 }),
            line({ id: "org1:1-10-1", qty: 8 }),
            line({ id: "org1:1-11-2", serviceId: "org1:11", serviceSourceId: "11", qty: 50 }),
        ]),
        3
    );
});

test("repeated assignments of the same service are counted", () => {
    assert.equal(
        countRegisteredAssignments([
            line({ id: "a", serviceSourceId: "55", serviceId: "org1:55" }),
            line({ id: "b", serviceSourceId: "55", serviceId: "org1:55" }),
        ]),
        2
    );
});

test("zero-price and catalog-missing services are counted", () => {
    assert.equal(
        countRegisteredAssignments([
            line({ price: "0", name: "Услуга 999", code: "" }),
            line({ id: "missing", serviceId: "org1:404", serviceSourceId: "404", price: null }),
        ]),
        2
    );
});

test("technical serviceID=0 qty=0 lines are excluded", () => {
    assert.equal(isTechnicalAssignmentLine({ serviceSourceId: "0", qty: 0 }), true);
    assert.equal(isTechnicalAssignmentLine({ serviceId: "org1:0", qty: 0 }), true);
    assert.equal(isTechnicalAssignmentLine({ serviceSourceId: "0", qty: 1 }), false);
    assert.equal(
        countRegisteredAssignments([
            line(),
            { serviceId: "org1:0", serviceSourceId: "0", qty: 0, price: "1" },
        ]),
        1
    );
});

test("empty services yield confirmed zero; missing source yields null", () => {
    assert.equal(countRegisteredAssignments([]), 0);
    assert.equal(countRegisteredAssignments(null), null);
    assert.equal(computeVisitAssignedTotal({ services: [] }), 0);
    assert.equal(computeVisitAssignedTotal({}), null);
    assert.equal(computeVisitWithoutAssignments({ services: [] }), 1);
    assert.equal(computeVisitWithoutAssignments({ services: [line()] }), 0);
});

test("visit source services are used when unit has no own services field", () => {
    assert.equal(
        computeVisitAssignedTotal({
            source: { services: [line(), line({ id: "dup" })] },
        }),
        2
    );
});
