import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { processVisit } from "../process/processVisit.js";
import { processVisitMkb } from "../process/processVisitMkb.js";
import {
    METRIC_ACTUAL_REVENUE,
    METRIC_LOST_REVENUE,
    METRIC_POTENTIAL_REVENUE,
    registerLostRevenueMetric,
} from "../metrics/definitions/lostRevenue.js";
import { METRIC_OUKR } from "../metrics/definitions/oukr.js";
import {
    aggregateActualRevenueValues,
    aggregateLostRevenueCompleteness,
    aggregateLostRevenueValues,
    aggregatePotentialRevenueValues,
    attachLostRevenue,
    computeKrRevenueFromMeasures,
    computeLostRevenueFromMeasures,
    computeLostRevenueIndividual,
} from "./lostRevenue.js";
import {
    classifyCatalogPrice,
    clearOrganizationPriceCatalogsForTests,
    lookupMeasureCatalogPrice,
    PRICE_STATUS,
    setOrganizationPriceCatalog,
} from "../finance/organizationPriceCatalog.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../service/aggregateBy.js";
import { aggregateMetricValues } from "../metrics/registry.js";

function measure(id, title, sCode, categoryId = "required-diagnostics") {
    return {
        id,
        title,
        sCode,
        smnnCodes: [],
        evidenceCode: "",
        categoryId,
        categoryTitle: categoryId,
        isRequired: categoryId === "required-diagnostics",
        source: "examination",
        crDbId: null,
        stage: null,
        isStationary: false,
        comment: "",
        plan: "",
        duration: "",
        categoryName: null,
        appointmentType: null,
        ageLabel: null,
        groupId: null,
        isOfflabel: false,
    };
}

function candidate(id, mkbCode, measures) {
    return {
        id,
        title: `KR ${id}`,
        mkbCode,
        ageCategory: "adult",
        visitType: "primary",
        status: "active",
        source: "test",
        mkbCodes: [mkbCode],
        dateApprovement: "",
        dateReview: "",
        measures,
    };
}

function visitService(id, code, extras = {}) {
    return {
        id,
        serviceId: extras.serviceId ?? id,
        serviceSourceId: extras.serviceSourceId ?? id,
        code,
        name: extras.name ?? code,
        originalName: extras.name ?? code,
        normalizedName: extras.name ?? code,
        newName: extras.name ?? code,
        price: extras.price ?? "9999",
        qty: extras.qty ?? 1,
    };
}

function catalogService(id, code, price, name = code) {
    return {
        id,
        code,
        name,
        originalName: name,
        normalizedName: name,
        newName: name,
        price,
    };
}

function visit(overrides = {}) {
    return {
        id: "org1:1",
        visitType: "primary",
        dateIso: "2026-10-01",
        employeeId: "org1:10",
        organizationKey: "organization1",
        specialty: "Терапевт",
        mkbCodes: ["K07"],
        services: [],
        ...overrides,
    };
}

test.beforeEach(() => {
    clearOrganizationPriceCatalogsForTests();
    setOrganizationPriceCatalog("organization1", [
        catalogService("org1:1", "A01", 1300, "Лицевая дуга"),
        catalogService("org1:2", "A02", 800, "Тонометрия"),
        catalogService("org1:3", "A02", 800, "Тонометрия 2"),
        catalogService("org1:4", "B01", 1100, "Повторный приём"),
        catalogService("org1:5", "B01", 0, "Повторный приём 0"),
        catalogService("org1:6", "B01", 550, "Повторный приём 550"),
        catalogService("org1:7", "Z00", 0, "Нулевая услуга"),
        catalogService("org1:8", "N01", null, "Без цены"),
        catalogService("org1:9", "N02", -10, "Отрицательная"),
        catalogService("org1:10", "C01", 500, "Конфликт A"),
        catalogService("org1:11", "C01", 700, "Конфликт B"),
    ]);
    setOrganizationPriceCatalog("organization2", [
        catalogService("org2:1", "A01", 4000, "Лицевая дуга орг2"),
    ]);
});

test.afterEach(() => {
    clearOrganizationPriceCatalogsForTests();
});

test("catalog price classification: zero is known, missing/negative are unknown", () => {
    assert.deepEqual(classifyCatalogPrice(0), { kind: "zero", value: 0 });
    assert.deepEqual(classifyCatalogPrice(1300), { kind: "positive", value: 1300 });
    assert.equal(classifyCatalogPrice(null).kind, "missing");
    assert.equal(classifyCatalogPrice(-1).kind, "invalid");
    assert.equal(classifyCatalogPrice("abc").kind, "invalid");
});

test("price lookup uses exact catalog match and does not pick min/max on conflict", () => {
    const unique = lookupMeasureCatalogPrice({ title: "Лицевая дуга", sCode: "A01" }, "organization1");
    assert.equal(unique.status, PRICE_STATUS.UNIQUE);
    assert.equal(unique.price, 1300);

    const same = lookupMeasureCatalogPrice({ title: "Тонометрия", sCode: "A02" }, "organization1");
    assert.equal(same.status, PRICE_STATUS.SAME);
    assert.equal(same.price, 800);

    const conflict = lookupMeasureCatalogPrice({ title: "Повторный приём", sCode: "B01" }, "organization1");
    assert.equal(conflict.status, PRICE_STATUS.AMBIGUOUS);
    assert.equal(conflict.price, null);

    const missing = lookupMeasureCatalogPrice({ title: "Нет в прайсе", sCode: "X99" }, "organization1");
    assert.equal(missing.status, PRICE_STATUS.NO_MATCH);

    const invalid = lookupMeasureCatalogPrice({ title: "Без цены", sCode: "N01" }, "organization1");
    assert.equal(invalid.status, PRICE_STATUS.MISSING_PRICE);

    const otherOrg = lookupMeasureCatalogPrice({ title: "Лицевая дуга", sCode: "A01" }, "organization2");
    assert.equal(otherOrg.price, 4000);
});

test("zero price is known; zero mixed with non-zero is a conflict", () => {
    const zero = lookupMeasureCatalogPrice({ title: "Нулевая услуга", sCode: "Z00" }, "organization1");
    assert.equal(zero.status, PRICE_STATUS.ZERO);
    assert.equal(zero.price, 0);

    setOrganizationPriceCatalog("organization1", [
        catalogService("org1:z1", "Z01", 0, "Zero"),
        catalogService("org1:z2", "Z01", 100, "Zero plus"),
    ]);
    const mixed = lookupMeasureCatalogPrice({ title: "Zero", sCode: "Z01" }, "organization1");
    assert.equal(mixed.status, PRICE_STATUS.AMBIGUOUS);
    assert.equal(mixed.price, null);
});

test("lost revenue formula: assigned measures excluded, unknown prices not zero", () => {
    const completeZero = computeLostRevenueFromMeasures(
        [
            {
                section: "required-diagnostics",
                matchedVisitServiceId: "s1",
                title: "Лицевая дуга",
                sCode: "A01",
            },
        ],
        "organization1"
    );
    assert.equal(completeZero.value, 0);
    assert.equal(completeZero.completeness.unassigned, 0);
    assert.equal(completeZero.completeness.complete, true);

    const known = computeLostRevenueFromMeasures(
        [
            {
                section: "required-diagnostics",
                matchedVisitServiceId: null,
                title: "Лицевая дуга",
                sCode: "A01",
            },
            {
                section: "required-diagnostics",
                matchedVisitServiceId: null,
                title: "Повторный приём",
                sCode: "B01",
            },
            {
                section: "other",
                matchedVisitServiceId: null,
                title: "Лечение",
                sCode: "A01",
            },
        ],
        "organization1"
    );
    assert.equal(known.value, 1300);
    assert.equal(known.completeness.unassigned, 2);
    assert.equal(known.completeness.priced, 1);
    assert.equal(known.completeness.priceConflict, 1);
    assert.equal(known.completeness.complete, false);

    const unknownOnly = computeLostRevenueFromMeasures(
        [
            {
                section: "required-diagnostics",
                matchedVisitServiceId: null,
                title: "Повторный приём",
                sCode: "B01",
            },
        ],
        "organization1"
    );
    assert.equal(unknownOnly.value, null);
    assert.equal(unknownOnly.completeness.priced, 0);
});

test("visit processing prices unassigned required measures from organization catalog", () => {
    const processed = processVisitMkb({
        visitId: "org1:1",
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [visitService("s-beyond", "X01", { name: "Сверх КР", price: "50" })],
        krStatus: "ok",
        organizationKey: "organization1",
        candidates: [
            candidate("cr", "K07", [
                measure("m1", "Лицевая дуга", "A01"),
                measure("m2", "Тонометрия", "A02"),
            ]),
        ],
    });

    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 2100);
    assert.equal(processed.lostRevenueCompleteness.unassigned, 2);
    assert.equal(processed.lostRevenueCompleteness.priced, 2);
});

test("assigned required measure does not increase lost revenue", () => {
    const processed = processVisitMkb({
        visitId: "org1:2",
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [visitService("s1", "A01", { name: "Лицевая дуга", price: "1" })],
        krStatus: "ok",
        organizationKey: "organization1",
        candidates: [candidate("cr", "K07", [measure("m1", "Лицевая дуга", "A01")])],
    });
    assert.equal(processed.matchedRequired, 1);
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 0);
});

test("missing KR yields null lost revenue, not zero", () => {
    const processed = processVisitMkb({
        visitId: "org1:3",
        mkbCode: "K00.0",
        visitType: "primary",
        visitServices: [],
        krStatus: "empty",
        organizationKey: "organization1",
        candidates: [],
    });
    assert.equal(processed.status, "missing-kr");
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], null);
    assert.equal(processed.lostRevenueCompleteness.status, "missing-kr");
});

test("visit-level deduplicates overlapping required measures across MKB", () => {
    const processed = processVisit({
        visit: visit({
            mkbCodes: ["A", "B"],
            services: [],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [
                    candidate("cr-a", "A", [
                        measure("a1", "Лицевая дуга", "A01"),
                        measure("a2", "Тонометрия", "A02"),
                    ]),
                ],
            },
            B: {
                status: "ok",
                candidates: [
                    candidate("cr-b", "B", [
                        measure("b1", "Лицевая дуга", "A01"),
                        measure("b2", "Нулевая услуга", "Z00"),
                    ]),
                ],
            },
        },
    });

    const mkbA = processed.diagnoses.find((item) => item.mkbCode === "A");
    const mkbB = processed.diagnoses.find((item) => item.mkbCode === "B");
    assert.equal(mkbA.metrics[METRIC_LOST_REVENUE], 2100);
    assert.equal(mkbB.metrics[METRIC_LOST_REVENUE], 1300);
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 2100);
    assert.notEqual(
        processed.metrics[METRIC_LOST_REVENUE],
        mkbA.metrics[METRIC_LOST_REVENUE] + mkbB.metrics[METRIC_LOST_REVENUE]
    );
});

test("assigned in one KR stays excluded at visit level even if another KR lists it", () => {
    const processed = processVisit({
        visit: visit({
            mkbCodes: ["A", "B"],
            services: [visitService("s1", "A01", { name: "Лицевая дуга" })],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("a1", "Лицевая дуга", "A01")])],
            },
            B: {
                status: "ok",
                candidates: [
                    candidate("cr-b", "B", [
                        measure("b1", "Лицевая дуга", "A01"),
                        measure("b2", "Тонометрия", "A02"),
                    ]),
                ],
            },
        },
    });
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 800);
});

test("partial KR uses reliably processed diagnoses and keeps incompleteness", () => {
    const processed = processVisit({
        visit: visit({ mkbCodes: ["A", "B"] }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("a1", "Лицевая дуга", "A01")])],
            },
            B: { status: "empty", candidates: [] },
        },
    });
    assert.equal(processed.status, "partial");
    assert.equal(processed.oukr, null);
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 1300);
    assert.equal(processed.lostRevenueCompleteness.status, "partial-kr");
    assert.equal(processed.lostRevenueCompleteness.complete, false);
});

function completeLostRevenue(knownSum = 0) {
    return {
        knownSum,
        unassigned: knownSum > 0 ? 1 : 0,
        priced: knownSum > 0 ? 1 : 0,
        noMatch: 0,
        priceConflict: 0,
        invalidPrice: 0,
        krStatus: "ready",
        complete: true,
        status: "complete",
    };
}

function incompleteZeroLostRevenue(overrides = {}) {
    return {
        knownSum: 0,
        unassigned: 2,
        priced: 1,
        noMatch: 0,
        priceConflict: 0,
        invalidPrice: 1,
        krStatus: "ready",
        complete: false,
        status: "partial-prices",
        ...overrides,
    };
}

function lostRevenueUnit(visitId, status, value, completeness) {
    return {
        visitId,
        status,
        metrics: { [METRIC_LOST_REVENUE]: value, [METRIC_OUKR]: status === "ok" ? 1 : null },
        oukr: status === "ok" ? 1 : null,
        lostRevenueCompleteness: completeness,
        coverage: { fallback: 0 },
    };
}

test("aggregation sums known values, keeps zeros, and returns null for empty groups", () => {
    registerLostRevenueMetric();
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [1300, 0, null, 800]), 2100);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [null, null]), null);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [0, 0, 0]), 0);
    assert.equal(aggregateMetricValues(METRIC_LOST_REVENUE, [0, null, 0]), null);

    const visits = [
        visit({ id: "v1", employeeId: "doc1" }),
        visit({ id: "v2", employeeId: "doc1" }),
        visit({ id: "v3", employeeId: "doc2" }),
    ];
    const units = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisit: (visitId) => {
            if (visitId === "v1") {
                return {
                    visitId,
                    status: "ok",
                    metrics: { [METRIC_LOST_REVENUE]: 1300, [METRIC_OUKR]: 2 },
                    oukr: 2,
                };
            }
            if (visitId === "v2") {
                return {
                    visitId,
                    status: "partial",
                    metrics: { [METRIC_LOST_REVENUE]: 800, [METRIC_OUKR]: null },
                    oukr: null,
                    coverage: { fallback: 0 },
                };
            }
            return {
                visitId,
                status: "missing-kr",
                metrics: { [METRIC_LOST_REVENUE]: null, [METRIC_OUKR]: null },
                oukr: null,
            };
        },
        lookupVisitMkb: () => null,
    });

    const rows = aggregateAnalyticalUnits(units, {
        groupBy: "doctor",
        metrics: [METRIC_LOST_REVENUE, METRIC_OUKR],
        grain: "visit",
    });
    const doc1 = rows.find((row) => row.key === "doc1");
    const doc2 = rows.find((row) => row.key === "doc2");
    assert.equal(doc1.metrics[METRIC_LOST_REVENUE], 2100);
    assert.equal(doc1.metrics[METRIC_OUKR], 2);
    assert.equal(doc1.metricStatuses[METRIC_LOST_REVENUE], "partial");
    assert.equal(doc2.metrics[METRIC_LOST_REVENUE], null);
});

test("lost revenue aggregation keeps complete zeros and hides incomplete zeros", () => {
    registerLostRevenueMetric();

    const completeZero = {
        status: "ok",
        lostRevenueCompleteness: completeLostRevenue(0),
    };
    const incompleteZero = {
        status: "ok",
        lostRevenueCompleteness: incompleteZeroLostRevenue(),
    };
    const unknownPrice = {
        status: "ok",
        lostRevenueCompleteness: {
            knownSum: null,
            unassigned: 2,
            priced: 0,
            noMatch: 0,
            priceConflict: 2,
            invalidPrice: 0,
            krStatus: "ready",
            complete: false,
            status: "partial-prices",
        },
    };
    const missingKr = {
        status: "missing-kr",
        lostRevenueCompleteness: {
            knownSum: null,
            unassigned: 0,
            priced: 0,
            noMatch: 0,
            priceConflict: 0,
            invalidPrice: 0,
            krStatus: "missing",
            complete: false,
            status: "missing-kr",
        },
    };
    const partialZero = {
        status: "partial",
        lostRevenueCompleteness: incompleteZeroLostRevenue({
            unassigned: 0,
            priced: 0,
            invalidPrice: 0,
            krStatus: "partial",
            status: "partial-kr",
        }),
    };

    assert.equal(
        aggregateLostRevenueValues([0, 0, 0], [completeZero, completeZero, completeZero]),
        0
    );
    assert.equal(
        aggregateLostRevenueValues(
            [0, 0, null],
            [completeZero, completeZero, unknownPrice]
        ),
        null
    );
    assert.equal(
        aggregateLostRevenueValues([0, 0], [completeZero, incompleteZero]),
        null
    );
    assert.equal(
        aggregateLostRevenueValues([0, 0], [completeZero, partialZero]),
        null
    );
    assert.equal(
        aggregateLostRevenueValues([0, null], [completeZero, missingKr]),
        null
    );
    assert.equal(
        aggregateLostRevenueValues([1300, 0, null], [completeZero, incompleteZero, unknownPrice]),
        1300
    );
    assert.equal(aggregateLostRevenueValues([null, null], [missingKr, unknownPrice]), null);
});

test("central aggregation uses lostRevenue completeness at visit and visit-mkb levels", () => {
    registerLostRevenueMetric();

    const visits = [
        visit({ id: "z1", employeeId: "doc1", mkbCodes: ["J35.0"] }),
        visit({ id: "z2", employeeId: "doc1", mkbCodes: ["J35.0"] }),
        visit({ id: "u1", employeeId: "doc1", mkbCodes: ["J35.0"] }),
        visit({ id: "p1", employeeId: "doc2", mkbCodes: ["J35.0"] }),
        visit({ id: "c1", employeeId: "doc3", mkbCodes: ["J35.0"] }),
        visit({ id: "c2", employeeId: "doc3", mkbCodes: ["J35.0"] }),
    ];

    const visitLookup = (visitId) => {
        if (visitId === "z1" || visitId === "z2" || visitId === "c1" || visitId === "c2") {
            return lostRevenueUnit(visitId, "ok", 0, completeLostRevenue(0));
        }
        if (visitId === "u1") {
            return lostRevenueUnit(visitId, "ok", null, {
                knownSum: null,
                unassigned: 3,
                priced: 0,
                noMatch: 0,
                priceConflict: 0,
                invalidPrice: 3,
                krStatus: "ready",
                complete: false,
                status: "partial-prices",
            });
        }
        return lostRevenueUnit(
            visitId,
            "partial",
            0,
            incompleteZeroLostRevenue({
                unassigned: 0,
                priced: 0,
                invalidPrice: 0,
                krStatus: "partial",
                status: "partial-kr",
            })
        );
    };

    const visitUnits = buildAggregateUnits(visits, {
        grain: "visit",
        lookupVisit: visitLookup,
        lookupVisitMkb: () => null,
    });
    const byDoctor = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_LOST_REVENUE, METRIC_OUKR],
        grain: "visit",
    });
    const mixed = byDoctor.find((row) => row.key === "doc1");
    const partial = byDoctor.find((row) => row.key === "doc2");
    const completeZeros = byDoctor.find((row) => row.key === "doc3");
    assert.equal(mixed.metrics[METRIC_LOST_REVENUE], null);
    assert.equal(mixed.metrics[METRIC_OUKR], 3);
    assert.equal(partial.metrics[METRIC_LOST_REVENUE], null);
    assert.equal(partial.metricStatuses[METRIC_LOST_REVENUE], "partial");
    assert.equal(completeZeros.metrics[METRIC_LOST_REVENUE], 0);
    assert.equal(completeZeros.metricStatuses[METRIC_LOST_REVENUE], "ok");

    const mkbUnits = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisit: () => null,
        lookupVisitMkb: (visitId, mkbCode) => ({
            ...visitLookup(visitId),
            mkbCode,
        }),
    });
    const byNosology = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "nosology",
        metrics: [METRIC_LOST_REVENUE],
        grain: "visit-mkb",
    });
    assert.equal(byNosology[0].metrics[METRIC_LOST_REVENUE], null);

    const completeOnly = aggregateAnalyticalUnits(
        buildAggregateUnits(
            visits.filter((item) => item.employeeId === "doc3"),
            {
                grain: "visit-mkb",
                lookupVisit: () => null,
                lookupVisitMkb: (visitId, mkbCode) => ({
                    ...visitLookup(visitId),
                    mkbCode,
                }),
            }
        ),
        {
            groupBy: "nosology",
            metrics: [METRIC_LOST_REVENUE],
            grain: "visit-mkb",
        }
    );
    assert.equal(completeOnly[0].metrics[METRIC_LOST_REVENUE], 0);
});

function knownSumOrZero(completeness) {
    return completeness?.knownSum ?? 0;
}

function assertKnownRevenueIdentity(unit) {
    assert.equal(
        knownSumOrZero(unit.potentialRevenueCompleteness),
        knownSumOrZero(unit.actualRevenueCompleteness) +
            knownSumOrZero(unit.lostRevenueCompleteness)
    );
    const potential = unit.metrics[METRIC_POTENTIAL_REVENUE];
    const actual = unit.metrics[METRIC_ACTUAL_REVENUE];
    const lost = unit.metrics[METRIC_LOST_REVENUE];
    if (
        typeof potential === "number" &&
        typeof actual === "number" &&
        typeof lost === "number"
    ) {
        assert.equal(potential, actual + lost);
    }
}

test("potential and actual revenue split required measures by assignment", () => {
    const mixed = computeKrRevenueFromMeasures(
        [
            {
                section: "required-diagnostics",
                matchedVisitServiceId: "s1",
                title: "Лицевая дуга",
                sCode: "A01",
            },
            {
                section: "required-diagnostics",
                matchedVisitServiceId: null,
                title: "Тонометрия",
                sCode: "A02",
            },
            {
                section: "other",
                matchedVisitServiceId: null,
                title: "Лечение",
                sCode: "A01",
            },
        ],
        "organization1"
    );
    assert.equal(mixed.potentialRevenue.value, 2100);
    assert.equal(mixed.actualRevenue.value, 1300);
    assert.equal(mixed.lostRevenue.value, 800);
    assert.equal(
        mixed.potentialRevenue.completeness.knownSum,
        mixed.actualRevenue.completeness.knownSum + mixed.lostRevenue.completeness.knownSum
    );

    const assignedOnly = computeKrRevenueFromMeasures(
        [
            {
                section: "required-diagnostics",
                matchedVisitServiceId: "s1",
                title: "Лицевая дуга",
                sCode: "A01",
            },
        ],
        "organization1"
    );
    assert.equal(assignedOnly.lostRevenue.value, 0);
    assert.equal(assignedOnly.actualRevenue.value, 1300);
    assert.equal(assignedOnly.potentialRevenue.value, 1300);
});

test("KR revenue uses catalog prices and ignores visit-line discounts", () => {
    const processed = processVisitMkb({
        visitId: "org1:price",
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [visitService("s1", "A01", { name: "Лицевая дуга", price: "1" })],
        krStatus: "ok",
        organizationKey: "organization1",
        candidates: [
            candidate("cr", "K07", [
                measure("m1", "Лицевая дуга", "A01"),
                measure("m2", "Тонометрия", "A02"),
            ]),
        ],
    });
    assert.equal(processed.metrics[METRIC_ACTUAL_REVENUE], 1300);
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 800);
    assert.equal(processed.metrics[METRIC_POTENTIAL_REVENUE], 2100);
    assertKnownRevenueIdentity(processed);
});

test("unknown assigned price does not break lost revenue or known-sum identity", () => {
    const processed = processVisitMkb({
        visitId: "org1:unknown-assigned",
        mkbCode: "K07",
        visitType: "primary",
        visitServices: [visitService("s1", "B01", { name: "Повторный приём", price: "9999" })],
        krStatus: "ok",
        organizationKey: "organization1",
        candidates: [
            candidate("cr", "K07", [
                measure("m1", "Повторный приём", "B01"),
                measure("m2", "Лицевая дуга", "A01"),
            ]),
        ],
    });
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 1300);
    assert.equal(processed.metrics[METRIC_ACTUAL_REVENUE], null);
    assert.equal(processed.metrics[METRIC_POTENTIAL_REVENUE], 1300);
    assert.equal(processed.actualRevenueCompleteness.complete, false);
    assert.equal(processed.lostRevenueCompleteness.complete, true);
    assert.equal(processed.potentialRevenueCompleteness.complete, false);
    assertKnownRevenueIdentity(processed);
});

test("visit-level KR revenue keeps lostRevenue and known-sum identity after dedupe", () => {
    const processed = processVisit({
        visit: visit({
            mkbCodes: ["A", "B"],
            services: [visitService("s1", "A01", { name: "Лицевая дуга", price: "1" })],
        }),
        krByMkb: {
            A: {
                status: "ok",
                candidates: [candidate("cr-a", "A", [measure("a1", "Лицевая дуга", "A01")])],
            },
            B: {
                status: "ok",
                candidates: [
                    candidate("cr-b", "B", [
                        measure("b1", "Лицевая дуга", "A01"),
                        measure("b2", "Тонометрия", "A02"),
                    ]),
                ],
            },
        },
    });
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], 800);
    assert.equal(processed.metrics[METRIC_ACTUAL_REVENUE], 1300);
    assert.equal(processed.metrics[METRIC_POTENTIAL_REVENUE], 2100);
    assert.notEqual(
        processed.metrics[METRIC_POTENTIAL_REVENUE],
        processed.diagnoses.reduce(
            (sum, item) => sum + (item.metrics[METRIC_POTENTIAL_REVENUE] ?? 0),
            0
        )
    );
    assertKnownRevenueIdentity(processed);
});

test("missing KR yields null potential and actual revenue", () => {
    const processed = processVisitMkb({
        visitId: "org1:missing-revenue",
        mkbCode: "K00.0",
        visitType: "primary",
        visitServices: [],
        krStatus: "empty",
        organizationKey: "organization1",
        candidates: [],
    });
    assert.equal(processed.metrics[METRIC_POTENTIAL_REVENUE], null);
    assert.equal(processed.metrics[METRIC_ACTUAL_REVENUE], null);
    assert.equal(processed.metrics[METRIC_LOST_REVENUE], null);
});

test("computeLostRevenueIndividual reads compact stored metric", () => {
    assert.equal(
        computeLostRevenueIndividual({
            status: "ok",
            metrics: { [METRIC_LOST_REVENUE]: 0 },
            measures: [],
        }),
        0
    );
    assert.equal(
        computeLostRevenueIndividual({
            status: "missing-kr",
            metrics: { [METRIC_LOST_REVENUE]: null },
        }),
        null
    );
});

test("aggregateLostRevenueCompleteness preserves price and KR incompleteness", () => {
    const aggregated = aggregateLostRevenueCompleteness([
        {
            knownSum: 1300,
            unassigned: 3,
            priced: 1,
            noMatch: 0,
            priceConflict: 2,
            invalidPrice: 0,
            krStatus: "ready",
            complete: false,
            status: "partial-prices",
        },
        {
            knownSum: 800,
            unassigned: 1,
            priced: 1,
            noMatch: 0,
            priceConflict: 0,
            invalidPrice: 0,
            krStatus: "partial",
            complete: false,
            status: "partial-kr",
        },
    ]);
    assert.equal(aggregated.knownSum, 2100);
    assert.equal(aggregated.unassigned, 4);
    assert.equal(aggregated.priced, 2);
    assert.equal(aggregated.status, "partial-kr");
    assert.equal(aggregated.complete, false);
});

const REVENUE_METRICS = [METRIC_LOST_REVENUE, METRIC_POTENTIAL_REVENUE, METRIC_ACTUAL_REVENUE];

function required(sCode, title, assigned = false) {
    return {
        section: "required-diagnostics",
        matchedVisitServiceId: assigned ? `s-${sCode}` : null,
        title,
        sCode,
    };
}

function revenueUnit(measures, organizationKey = "organization1", status = "ok") {
    return attachLostRevenue({ status, measures, metrics: {} }, organizationKey);
}

function revenueValues(unit) {
    return {
        lost: unit.metrics[METRIC_LOST_REVENUE],
        potential: unit.metrics[METRIC_POTENTIAL_REVENUE],
        actual: unit.metrics[METRIC_ACTUAL_REVENUE],
    };
}

function aggregateUnits(units) {
    const pick = (metricId) => units.map((unit) => unit.metrics[metricId]);
    return {
        lost: aggregateLostRevenueValues(pick(METRIC_LOST_REVENUE), units),
        potential: aggregatePotentialRevenueValues(pick(METRIC_POTENTIAL_REVENUE), units),
        actual: aggregateActualRevenueValues(pick(METRIC_ACTUAL_REVENUE), units),
    };
}

test("available measure with known price: unassigned is lost, assigned is zero lost", () => {
    const unassigned = revenueUnit([required("A01", "Лицевая дуга")]);
    assert.deepEqual(revenueValues(unassigned), { lost: 1300, potential: 1300, actual: 0 });
    assert.equal(unassigned.lostRevenueCompleteness.complete, true);
    assert.equal(unassigned.actualRevenueCompleteness.complete, true);

    const assigned = revenueUnit([required("A01", "Лицевая дуга", true)]);
    assert.deepEqual(revenueValues(assigned), { lost: 0, potential: 1300, actual: 1300 });
    assert.equal(assigned.lostRevenueCompleteness.complete, true);
    assert.equal(assigned.lostRevenueCompleteness.status, "complete");
});

test("measure absent from the clinic catalog is excluded without price incompleteness", () => {
    for (const assigned of [false, true]) {
        const unit = revenueUnit([required("X99", "Нет в прайсе", assigned)]);
        assert.deepEqual(revenueValues(unit), { lost: null, potential: null, actual: null });
        for (const field of [
            "lostRevenueCompleteness",
            "potentialRevenueCompleteness",
            "actualRevenueCompleteness",
        ]) {
            assert.equal(unit[field].complete, true);
            assert.equal(unit[field].status, "complete");
            assert.equal(unit[field].unassigned, 0);
        }
        assert.equal(unit.potentialRevenueCompleteness.noMatch, 1);
        assert.equal(
            (assigned ? unit.actualRevenueCompleteness : unit.lostRevenueCompleteness).noMatch,
            1
        );
    }

    const mixed = revenueUnit([
        required("X99", "Нет в прайсе"),
        required("A01", "Лицевая дуга", true),
    ]);
    assert.deepEqual(revenueValues(mixed), { lost: 0, potential: 1300, actual: 1300 });
    assert.equal(mixed.lostRevenueCompleteness.complete, true);
});

test("unknown, invalid and conflicting catalog prices are null and incomplete", () => {
    for (const [sCode, title, counter] of [
        ["N01", "Без цены", "invalidPrice"],
        ["N02", "Отрицательная", "invalidPrice"],
        ["C01", "Конфликт A", "priceConflict"],
    ]) {
        const unassigned = revenueUnit([required(sCode, title)]);
        assert.deepEqual(revenueValues(unassigned), { lost: null, potential: null, actual: null });
        assert.equal(unassigned.lostRevenueCompleteness[counter], 1);
        assert.equal(unassigned.lostRevenueCompleteness.status, "partial-prices");
        assert.equal(unassigned.potentialRevenueCompleteness.status, "partial-prices");
        assert.equal(unassigned.actualRevenueCompleteness.complete, true);

        const assigned = revenueUnit([required(sCode, title, true)]);
        assert.deepEqual(revenueValues(assigned), { lost: null, potential: null, actual: null });
        assert.equal(assigned.actualRevenueCompleteness[counter], 1);
        assert.equal(assigned.actualRevenueCompleteness.status, "partial-prices");
        assert.equal(assigned.potentialRevenueCompleteness.status, "partial-prices");
        assert.equal(assigned.lostRevenueCompleteness.complete, true);
    }
});

test("zero revenue stays zero only without unknown prices of available measures", () => {
    const assigned = required("A01", "Лицевая дуга", true);
    const absent = required("X99", "Нет в прайсе");
    const unknown = required("C01", "Конфликт A");

    const clean = revenueUnit([assigned, absent]);
    assert.equal(clean.metrics[METRIC_LOST_REVENUE], 0);

    const incomplete = revenueUnit([assigned, absent, unknown]);
    assert.equal(incomplete.metrics[METRIC_LOST_REVENUE], null);
    assert.equal(incomplete.lostRevenueCompleteness.knownSum, 0);
    assert.equal(incomplete.lostRevenueCompleteness.status, "partial-prices");
    assert.equal(incomplete.metrics[METRIC_POTENTIAL_REVENUE], 1300);
    assertKnownRevenueIdentity(incomplete);

    const excluded = revenueUnit([absent]);
    assert.deepEqual(aggregateUnits([clean, excluded]), { lost: 0, potential: 1300, actual: 1300 });
    assert.deepEqual(aggregateUnits([excluded, excluded]), {
        lost: null,
        potential: null,
        actual: null,
    });
    assert.equal(aggregateUnits([clean, excluded, revenueUnit([unknown])]).lost, null);
    assert.equal(aggregateUnits([clean, incomplete]).lost, null);

    const unassignedOnly = revenueUnit([required("A02", "Тонометрия")]);
    assert.deepEqual(aggregateUnits([unassignedOnly, excluded]), {
        lost: 800,
        potential: 800,
        actual: 0,
    });
    assert.deepEqual(aggregateUnits([clean, unassignedOnly, excluded]), {
        lost: 800,
        potential: 2100,
        actual: 1300,
    });
});

test("revenue uses the catalog of the visit clinic and ignores non-required measures", () => {
    const measures = [
        required("A01", "Лицевая дуга"),
        required("A02", "Тонометрия"),
        { ...required("A01", "По показаниям"), section: "indicated-diagnostics" },
        { ...required("A01", "Лечение"), section: "other" },
    ];
    assert.deepEqual(revenueValues(revenueUnit(measures, "organization1")), {
        lost: 2100,
        potential: 2100,
        actual: 0,
    });
    const other = revenueUnit(measures, "organization2");
    assert.deepEqual(revenueValues(other), { lost: 4000, potential: 4000, actual: 0 });
    assert.equal(other.lostRevenueCompleteness.noMatch, 1);
    assert.equal(other.lostRevenueCompleteness.complete, true);
});

test("catalog availability does not change OUKR count or assignability", () => {
    const run = (organizationKey) =>
        processVisitMkb({
            visitId: "org1:oukr",
            mkbCode: "K07",
            visitType: "primary",
            visitServices: [
                visitService("s1", "A01", { name: "Лицевая дуга" }),
                visitService("s2", "X01", { name: "Сверх КР" }),
            ],
            krStatus: "ok",
            organizationKey,
            candidates: [
                candidate("cr", "K07", [
                    measure("m1", "Лицевая дуга", "A01"),
                    measure("m2", "Тонометрия", "A02"),
                    measure("m3", "Нет в прайсе", "X99"),
                    measure("m4", "Нулевая услуга", "Z00", "indicated-diagnostics"),
                ]),
            ],
        });

    const org1 = run("organization1");
    const org2 = run("organization2");
    assert.equal(org1.oukr, 3);
    assert.equal(org2.oukr, 3);
    assert.equal(org1.matchedRequired, 1);
    assert.equal(org2.matchedRequired, 1);
    assert.equal(org1.appointmentOukrPercent, org2.appointmentOukrPercent);
    assert.deepEqual(revenueValues(org1), { lost: 800, potential: 2100, actual: 1300 });
    assert.deepEqual(revenueValues(org2), { lost: 0, potential: 4000, actual: 4000 });
});

test("financial metrics stay consistent across all page groupings", () => {
    registerLostRevenueMetric();

    const pages = [
        ["../../../components/MetricCardsWrapper.tsx", "none", "visit"],
        ["../../../app/doctors/page.tsx", "doctor", "visit"],
        ["../../../app/specialties/page.tsx", "specialty", "visit"],
        ["../../../app/nosologies/page.tsx", "nosology", "visit-mkb"],
        ["../../../app/nosologies/[id]/page.tsx", "doctor-within-nosology", "visit-mkb"],
        ["../../../app/appointments/AppointmentsPageInner.tsx", "visit", "visit"],
    ];
    for (const [file, groupBy, grain] of pages) {
        const source = readFileSync(new URL(file, import.meta.url), "utf8");
        assert.match(source, /pollOukrEnrichment\(/, file);
        assert.match(source, /readOukrFields\(/, file);
        assert.match(source, new RegExp(`groupBy: "${groupBy}",\\s*grain: "${grain}"`), file);
        for (const metricId of REVENUE_METRICS) {
            assert.match(source, new RegExp(`fields\\.${metricId}\\b`), file);
        }
    }
    const enrichment = readFileSync(new URL("../client/oukrEnrichment.ts", import.meta.url), "utf8");
    for (const name of ["METRIC_LOST_REVENUE", "METRIC_POTENTIAL_REVENUE", "METRIC_ACTUAL_REVENUE"]) {
        assert.ok(enrichment.includes(`\${${name}}`), name);
        assert.ok(enrichment.includes(`group.metrics[${name}]`), name);
    }

    const krByMkb = {
        A: {
            status: "ok",
            candidates: [
                candidate("cr-a", "A", [
                    measure("a1", "Лицевая дуга", "A01"),
                    measure("a2", "Тонометрия", "A02"),
                ]),
            ],
        },
        B: {
            status: "ok",
            candidates: [candidate("cr-b", "B", [measure("b1", "Нет в прайсе", "X99")])],
        },
        C: {
            status: "ok",
            candidates: [candidate("cr-c", "C", [measure("c1", "Лицевая дуга", "A01")])],
        },
    };
    const visits = [
        visit({ id: "p1", employeeId: "doc1", specialty: "Терапевт", mkbCodes: ["A", "C"] }),
        visit({
            id: "p2",
            employeeId: "doc1",
            specialty: "Терапевт",
            mkbCodes: ["C"],
            services: [visitService("s1", "A01", { name: "Лицевая дуга" })],
        }),
        visit({ id: "p3", employeeId: "doc1", specialty: "Терапевт", mkbCodes: ["B"] }),
        visit({
            id: "p4",
            employeeId: "doc2",
            specialty: "Хирург",
            organizationKey: "organization2",
            mkbCodes: ["A"],
        }),
        visit({ id: "p5", employeeId: "doc3", specialty: "Педиатр", mkbCodes: ["B"] }),
    ];
    const processed = new Map(visits.map((item) => [item.id, processVisit({ visit: item, krByMkb })]));

    const results = {};
    for (const [, groupBy, grain] of pages) {
        const units = buildAggregateUnits(visits, {
            grain,
            lookupVisit: (visitId) => processed.get(visitId),
            lookupVisitMkb: (visitId, mkbCode) =>
                processed.get(visitId).diagnoses.find((item) => item.mkbCode === mkbCode),
        });
        const rows = aggregateAnalyticalUnits(units, { groupBy, metrics: REVENUE_METRICS, grain });
        for (const row of rows) {
            const { lost, potential, actual } = revenueValues(row);
            if (potential == null) {
                assert.equal(lost, null);
                assert.equal(actual, null);
            } else {
                assert.equal(potential, actual + lost);
            }
        }
        results[groupBy] = rows;
    }

    const total = revenueValues(results.none[0]);
    assert.deepEqual(total, { lost: 6100, potential: 7400, actual: 1300 });
    const sumOf = (rows) => ({
        lost: rows.reduce((sum, row) => sum + (row.metrics[METRIC_LOST_REVENUE] ?? 0), 0),
        potential: rows.reduce((sum, row) => sum + (row.metrics[METRIC_POTENTIAL_REVENUE] ?? 0), 0),
        actual: rows.reduce((sum, row) => sum + (row.metrics[METRIC_ACTUAL_REVENUE] ?? 0), 0),
    });
    for (const groupBy of ["doctor", "specialty", "visit"]) {
        assert.deepEqual(sumOf(results[groupBy]), total, groupBy);
    }
    for (const row of results.nosology) {
        const doctors = results["doctor-within-nosology"].filter(
            (item) => item.labels.mkbCode === row.labels.mkbCode
        );
        assert.deepEqual(sumOf(doctors), sumOf([row]), row.key);
    }

    const find = (groupBy, key) => revenueValues(results[groupBy].find((row) => row.key === key));
    assert.deepEqual(find("doctor", "doc3"), { lost: null, potential: null, actual: null });
    assert.deepEqual(find("visit", "p2"), { lost: 0, potential: 1300, actual: 1300 });
    assert.deepEqual(find("visit", "p4"), { lost: 4000, potential: 4000, actual: 0 });
    assert.deepEqual(find("nosology", "B"), { lost: null, potential: null, actual: null });
});