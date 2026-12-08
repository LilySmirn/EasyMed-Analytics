/**
 * Stage 3 control snapshot: domain process + aggregation parity fixtures.
 * Does not call upstream KR API. Usage: `node scripts/capture-stage3-service-baseline.mjs`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { processVisitMkb } from "../src/lib/analytics/process/processVisitMkb.js";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import { aggregateOukrByNosology } from "../src/lib/analytics/oukr/aggregate.js";
import {
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "../src/lib/analytics/metrics/definitions/oukr.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../src/lib/analytics/service/aggregateBy.js";
import { resolveMetricDependencies } from "../src/lib/analytics/service/dependencies.js";
import { METRIC_VISIT_COUNT } from "../src/lib/analytics/service/visitCountMetric.js";
import { matchesMkbCodes } from "../src/lib/analytics/filters/primitives.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outPath = path.join(root, "tmp", "stage3-service-baseline.json");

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

function candidate(mkbCode, measures) {
    return {
        id: `cr-${mkbCode}`,
        title: `KR ${mkbCode}`,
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

function service(id, code, name) {
    return {
        id,
        serviceId: id,
        code,
        name,
        originalName: name,
        normalizedName: name.toLowerCase(),
        newName: "",
        price: null,
    };
}

const visitMulti = {
    id: "org1:100",
    visitType: "primary",
    dateIso: "2026-10-10",
    employeeId: "org1:1",
    organizationKey: "organization1",
    specialty: "Терапевт",
    mkbCodes: ["K07", "K05.0"],
    services: [service("s1", "A01", "ОАК")],
};

const krA = {
    status: "ok",
    candidates: [
        candidate("K07", [
            required("m1", "ОАК", "A01"),
            required("m2", "ЭКГ", "A02"),
        ]),
    ],
};
const krB = {
    status: "ok",
    candidates: [
        candidate("K05.0", [
            required("m3", "ОАК", "A01"),
            required("m4", "УЗИ", "A03"),
        ]),
    ],
};

const processedVisit = processVisit({
    visit: visitMulti,
    krByMkb: { K07: krA, "K05.0": krB },
});

const mkbA = processVisitMkb({
    visitId: visitMulti.id,
    mkbCode: "k07",
    visitType: visitMulti.visitType,
    visitServices: visitMulti.services,
    krStatus: "ok",
    candidates: krA.candidates,
});

const visits = [
    { id: "v1", mkbCodes: ["K07"], employeeId: "org1:1", specialty: "Терапевт" },
    { id: "v2", mkbCodes: ["K07"], employeeId: "org1:2", specialty: "Хирург" },
];

const contrib = {
    v1: {
        status: "ok",
        value: 8,
        oukr: 8,
        matchedRequired: 4,
        appointmentOukrPercent: 50,
        selectedViaFallback: false,
        fallbackReason: null,
        recommendationId: "r",
        recommendationTitle: "r",
    },
    v2: {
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
};

const legacy = aggregateOukrByNosology(visits, (visitId) => contrib[visitId]);

const units = buildAggregateUnits(visits, {
    grain: "visit-mkb",
    lookupVisitMkb: (visitId) => {
        const c = contrib[visitId];
        return {
            visitId,
            mkbCode: "K07",
            status: "ok",
            selectedViaFallback: false,
            fallbackReason: null,
            recommendationId: "r",
            recommendationTitle: "r",
            selection: null,
            measures: [],
            unmatchedVisitServices: [],
            metrics: {
                [METRIC_OUKR]: c.oukr,
                [METRIC_OUKR_ASSIGNABILITY]: c.appointmentOukrPercent,
            },
            oukr: c.oukr,
            matchedRequired: c.matchedRequired,
            appointmentOukrPercent: c.appointmentOukrPercent,
            availability: [],
        };
    },
    lookupVisit: () => null,
});

const modern = aggregateAnalyticalUnits(units, {
    groupBy: "nosology",
    metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
});

const visitCountDeps = resolveMetricDependencies([METRIC_VISIT_COUNT]);
const oukrDeps = resolveMetricDependencies([METRIC_OUKR]);

const baseline = {
    capturedAt: new Date().toISOString(),
    multiMkb: {
        visitOukr: processedVisit.oukr,
        visitMatched: processedVisit.matchedRequired,
        visitPercent: processedVisit.appointmentOukrPercent,
        mkbA: { oukr: mkbA.oukr, matched: mkbA.matchedRequired, percent: mkbA.appointmentOukrPercent, mkbCode: mkbA.mkbCode },
        diagnoses: processedVisit.diagnoses.map((d) => ({
            mkbCode: d.mkbCode,
            oukr: d.oukr,
            matched: d.matchedRequired,
        })),
    },
    nosologyAggregate: {
        legacy: legacy.map((row) => ({
            mkbCode: row.mkbCode,
            oukr: row.oukr,
            assignedOUKRAvg: row.assignedOUKRAvg,
        })),
        modern: modern.map((row) => ({
            key: row.key,
            oukr: row.metrics[METRIC_OUKR],
            assignedOUKRAvg: row.metrics[METRIC_OUKR_ASSIGNABILITY],
        })),
    },
    dependencies: {
        visitCountNeedsKr: visitCountDeps.needsClinicalRecommendations,
        oukrNeedsKr: oukrDeps.needsClinicalRecommendations,
    },
    mkbCase: {
        matchesLowerFilter: matchesMkbCodes(["K07.1"], ["k07.1"]),
        matchesMixedVisit: matchesMkbCodes(["k07.1"], ["K07.1"]),
    },
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(baseline, null, 2), "utf8");
console.log(`Wrote ${outPath}`);
console.log(JSON.stringify(baseline, null, 2));
