/**
 * Stage 3: OUKR individual + aggregate parity via ProcessedVisitMkb path
 * (same domain process the shared service caches).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { aggregateOukrByNosology } from "../oukr/aggregate.js";
import { computeOukrContribution } from "../oukr/computeContribution.js";
import { processVisitMkb } from "../process/processVisitMkb.js";
import { METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY } from "../metrics/definitions/oukr.js";
import { aggregateAnalyticalUnits, buildAggregateUnits } from "./aggregateBy.js";

function candidate(measures) {
    return {
        id: "cr-1",
        title: "KR",
        mkbCode: "K07",
        ageCategory: "adult",
        visitType: "primary",
        status: "active",
        source: "test",
        mkbCodes: ["K07"],
        dateApprovement: "",
        dateReview: "",
        measures,
    };
}

function required(id, title, sCode) {
    return {
        id,
        title,
        sCode,
        smnnCodes: [],
        evidenceCode: "",
        categoryId: "required-diagnostics",
        categoryTitle: "Диагностика обязательная",
        isRequired: true,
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

test("ProcessedVisitMkb path matches legacy OukrContribution for the same inputs", () => {
    const measures = [
        required("m1", "ОАК", "A01"),
        required("m2", "ЭКГ", "A02"),
        required("m3", "УЗИ", "A03"),
        required("m4", "Рентген", "A04"),
    ];
    const visitServices = [
        {
            id: "s1",
            serviceId: "svc1",
            code: "A01",
            name: "ОАК",
            originalName: "ОАК",
            normalizedName: "оак",
            newName: "",
            price: null,
        },
        {
            id: "s2",
            serviceId: "svc2",
            code: "A02",
            name: "ЭКГ",
            originalName: "ЭКГ",
            normalizedName: "экг",
            newName: "",
            price: null,
        },
    ];

    const processed = processVisitMkb({
        visitId: "org1:1",
        mkbCode: "k07",
        visitType: "primary",
        visitServices,
        krStatus: "ok",
        candidates: [candidate(measures)],
    });

    const contribution = computeOukrContribution({
        visitId: "org1:1",
        mkbCode: "k07",
        visitType: "primary",
        visitServices,
        krStatus: "ok",
        candidates: [candidate(measures)],
    });

    assert.equal(processed.oukr, contribution.oukr);
    assert.equal(processed.matchedRequired, contribution.matchedRequired);
    assert.equal(processed.appointmentOukrPercent, contribution.appointmentOukrPercent);
    assert.equal(processed.mkbCode, "K07");
});

test("aggregateAnalyticalUnits nosology OUKR matches aggregateOukrByNosology", () => {
    const visits = [
        { id: "v1", mkbCodes: ["K07"], employeeId: "org1:1", specialty: "Терапевт" },
        { id: "v2", mkbCodes: ["K07"], employeeId: "org1:2", specialty: "Хирург" },
        { id: "v3", mkbCodes: ["I11.9"], employeeId: "org1:1", specialty: "Терапевт" },
    ];

    /** @type {Map<string, import("../oukr/types.ts").OukrContribution>} */
    const contributions = new Map([
        [
            "v1||K07",
            {
                status: "ok",
                value: 4,
                oukr: 4,
                matchedRequired: 1,
                appointmentOukrPercent: 25,
                selectedViaFallback: false,
                fallbackReason: null,
                recommendationId: "r",
                recommendationTitle: "r",
            },
        ],
        [
            "v2||K07",
            {
                status: "ok",
                value: 2,
                oukr: 2,
                matchedRequired: 1,
                appointmentOukrPercent: 50,
                selectedViaFallback: false,
                fallbackReason: null,
                recommendationId: "r",
                recommendationTitle: "r",
            },
        ],
        [
            "v3||I11.9",
            {
                status: "ok",
                value: 8,
                oukr: 8,
                matchedRequired: 8,
                appointmentOukrPercent: 100,
                selectedViaFallback: true,
                fallbackReason: "no-matches",
                recommendationId: "r",
                recommendationTitle: "r",
            },
        ],
    ]);

    const legacy = aggregateOukrByNosology(visits, (visitId, mkbCode) =>
        contributions.get(`${visitId}||${String(mkbCode).toUpperCase()}`)
    );

    const units = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) => {
            const contribution = contributions.get(
                `${visitId}||${String(mkbCode).toUpperCase()}`
            );
            if (!contribution) return null;
            return {
                visitId,
                mkbCode: String(mkbCode).toUpperCase(),
                status: contribution.status,
                selectedViaFallback: contribution.selectedViaFallback,
                fallbackReason: contribution.fallbackReason,
                recommendationId: contribution.recommendationId,
                recommendationTitle: contribution.recommendationTitle,
                selection: null,
                measures: [],
                unmatchedVisitServices: [],
                metrics: {
                    [METRIC_OUKR]: contribution.oukr,
                    [METRIC_OUKR_ASSIGNABILITY]: contribution.appointmentOukrPercent,
                },
                oukr: contribution.oukr,
                matchedRequired: contribution.matchedRequired,
                appointmentOukrPercent: contribution.appointmentOukrPercent,
                availability: [],
            };
        },
        lookupVisit: () => null,
    });

    const modern = aggregateAnalyticalUnits(units, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
    });

    for (const row of legacy) {
        const modernRow = modern.find(
            (item) => item.key === String(row.mkbCode).toUpperCase()
        );
        assert.ok(modernRow, `missing ${row.mkbCode}`);
        assert.equal(modernRow.metrics[METRIC_OUKR], row.oukr);
        assert.equal(modernRow.metrics[METRIC_OUKR_ASSIGNABILITY], row.assignedOUKRAvg);
    }
});
