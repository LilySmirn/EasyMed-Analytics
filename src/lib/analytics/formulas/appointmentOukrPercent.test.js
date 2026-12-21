import assert from "node:assert/strict";
import test from "node:test";
import { computeAppointmentOukrPercent } from "./appointmentOukrPercent.js";
import { formatDisplayNumber, formatDisplayPercent } from "./formatDisplayPercent.js";

test("computes matchedRequired / oukr × 100", () => {
    assert.equal(computeAppointmentOukrPercent(6, 8), 75);
    assert.equal(computeAppointmentOukrPercent(8, 8), 100);
    assert.equal(computeAppointmentOukrPercent(2, 4), 50);
    assert.equal(computeAppointmentOukrPercent(0, 4), 0);
});

test("returns null when oukr is 0 (exclude from average)", () => {
    assert.equal(computeAppointmentOukrPercent(0, 0), null);
    assert.equal(computeAppointmentOukrPercent(1, 0), null);
});

test("caps individual percent at 100%", () => {
    assert.equal(computeAppointmentOukrPercent(10, 8), 100);
});

test("formats display numbers to one decimal without trailing zeros", () => {
    assert.equal(formatDisplayNumber(1.4285714285714286), "1,4");
    assert.equal(formatDisplayNumber(3.225806451612903), "3,2");
    assert.equal(formatDisplayNumber(3.8461538461538463), "3,8");
    assert.equal(formatDisplayNumber(12.5), "12,5");
    assert.equal(formatDisplayNumber(12.0), "12");
    assert.equal(formatDisplayNumber(0), "0");
    assert.equal(formatDisplayNumber(683), "683");
});

test("formats display percent to one decimal without trailing zeros", () => {
    assert.equal(formatDisplayPercent(75), "75%");
    assert.equal(formatDisplayPercent(56.25), "56,3%");
    assert.equal(formatDisplayPercent(0), "0%");
    assert.equal(formatDisplayPercent(100), "100%");
    assert.equal(formatDisplayPercent(12.0), "12%");
    assert.equal(formatDisplayPercent(1.428571), "1,4%");
    assert.equal(formatDisplayPercent(3.846153), "3,8%");
    assert.equal(formatDisplayPercent(1.7937), "1,8%");
    assert.equal(formatDisplayPercent(5.7209), "5,7%");
    assert.equal(formatDisplayPercent(50), "50%");
});
