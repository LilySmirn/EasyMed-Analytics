import assert from "node:assert/strict";
import test from "node:test";
import {
    combineAnalyticalFilter,
    normalizeAnalyticalFilter,
    selectAnalyticalVisits,
} from "./index.js";

function visit(overrides) {
    return {
        id: "v1",
        visitType: "primary",
        dateIso: "2026-10-15",
        employeeId: "org1:10",
        organizationKey: "organization1",
        specialty: "Терапевт",
        mkbCodes: ["K07", "K05.0"],
        ...overrides,
    };
}

const catalog = [
    visit({ id: "a", organizationKey: "organization1", employeeId: "org1:1", specialty: "Терапевт" }),
    visit({
        id: "b",
        organizationKey: "organization2",
        employeeId: "org2:1",
        specialty: "Терапевт,ортопед",
        visitType: "repeated",
        dateIso: "2026-10-01",
        mkbCodes: ["I11.9"],
    }),
    visit({
        id: "c",
        organizationKey: "organization1",
        employeeId: "org1:2",
        specialty: "Хирург",
        dateIso: "2026-10-31",
        mkbCodes: ["K07", "Z00.8"],
    }),
    visit({
        id: "d",
        organizationKey: "organization1",
        employeeId: "org1:1",
        specialty: "Терапевт",
        dateIso: "2026-09-30",
        mkbCodes: ["K07"],
    }),
];

test("normalizes aliases and merges doctorId with doctor", () => {
    const normalized = normalizeAnalyticalFilter({
        branch: "Филиал 1",
        doctor: "org1:1",
        doctorId: "org1:2",
        from: "2026-10-01",
        dateTo: "2026-10-31",
        nosology: "K07",
        type: "primary",
    });

    assert.deepEqual(normalized.organizationKeys, ["organization1"]);
    assert.deepEqual(normalized.doctorIds.sort(), ["org1:1", "org1:2"]);
    assert.equal(normalized.dateFrom, "2026-10-01");
    assert.equal(normalized.dateTo, "2026-10-31");
    assert.deepEqual(normalized.mkbCodes, ["K07"]);
});

test("inclusive date bounds keep both edges", () => {
    const selected = selectAnalyticalVisits(catalog, {
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
    });
    assert.deepEqual(selected.visitIds.sort(), ["a", "b", "c"]);
});

test("organization, doctor, specialty, type and mkb filters compose", () => {
    const selected = selectAnalyticalVisits(catalog, {
        branch: "organization1",
        doctor: "org1:1",
        specialty: "Терапевт",
        type: "primary",
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
        nosology: "K07",
    });
    assert.deepEqual(selected.visitIds, ["a"]);
});

test("mkb filter keeps full mkbCodes on the visit model", () => {
    const selected = selectAnalyticalVisits(catalog, { nosology: "K07" });
    const multi = selected.visits.find((item) => item.id === "c");
    assert.ok(multi);
    assert.deepEqual(multi.mkbCodes, ["K07", "Z00.8"]);
});

test("mkb filter uses canonical uppercase identity without changing display codes", () => {
    const mixed = [
        visit({ id: "m1", mkbCodes: ["k07.1", "Z00.8"] }),
        visit({ id: "m2", mkbCodes: ["I11.9"] }),
    ];
    const selected = selectAnalyticalVisits(mixed, { nosology: "K07.1" });
    assert.deepEqual(selected.visitIds, ["m1"]);
    assert.deepEqual(selected.visits[0].mkbCodes, ["k07.1", "Z00.8"]);
});

test("specialty substring matches full position groups without splitting them", () => {
    const selected = selectAnalyticalVisits(catalog, { specialty: "Терапевт" });
    assert.deepEqual(selected.visitIds.sort(), ["a", "b", "d"]);
});

test("same source employee id in different orgs stays distinct", () => {
    const selected = selectAnalyticalVisits(catalog, { doctor: "org1:1" });
    assert.deepEqual(selected.visitIds.sort(), ["a", "d"]);
    assert.ok(!selected.visitIds.includes("b"));
});

test("combineAnalyticalFilter intersects page doctor with global doctors", () => {
    const ok = combineAnalyticalFilter(
        { doctor: "org1:1,org1:2" },
        { doctorId: "org1:1" }
    );
    assert.deepEqual(ok.doctorIds, ["org1:1"]);
    assert.equal(ok.emptySelection, false);

    const empty = combineAnalyticalFilter(
        { doctor: "org1:2" },
        { doctorId: "org1:1" }
    );
    assert.equal(empty.emptySelection, true);
    assert.deepEqual(selectAnalyticalVisits(catalog, empty).visitIds, []);
});

test("context specialty overrides global specialty; nosology adds mkb", () => {
    const combined = combineAnalyticalFilter(
        { specialty: "Хирург", doctor: "org1:1" },
        { specialty: "Терапевт", nosologyCode: "K07", doctorId: "org1:1" }
    );
    assert.deepEqual(combined.specialties, ["Терапевт"]);
    assert.deepEqual(combined.mkbCodes, ["K07"]);
    assert.deepEqual(selectAnalyticalVisits(catalog, combined).visitIds.sort(), ["a", "d"]);
});

test("empty filter returns all visits; selection ignores KR readiness fields", () => {
    const selected = selectAnalyticalVisits(catalog, {});
    assert.equal(selected.visitIds.length, catalog.length);
});

test("unknown branch does not restrict organizations (legacy behavior)", () => {
    const selected = selectAnalyticalVisits(catalog, { branch: "Unknown Branch" });
    assert.equal(selected.visitIds.length, catalog.length);
});
