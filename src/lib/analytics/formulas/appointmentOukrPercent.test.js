import assert from "node:assert/strict";
import test from "node:test";
import { computeAppointmentOukrPercent } from "./appointmentOukrPercent.js";
import { formatDisplayPercent } from "./formatDisplayPercent.js";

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

test("formats display percent without trailing zeros", () => {
    assert.equal(formatDisplayPercent(75), "75%");
    assert.equal(formatDisplayPercent(56.25), "56,25%");
    assert.equal(formatDisplayPercent(0), "0%");
    assert.equal(formatDisplayPercent(100), "100%");
    assert.equal(formatDisplayPercent(56.2500001), "56,25%");
    assert.equal(formatDisplayPercent(1.7937), "1,79%");
    assert.equal(formatDisplayPercent(5.7209), "5,72%");
    assert.equal(formatDisplayPercent(50), "50%");
});
