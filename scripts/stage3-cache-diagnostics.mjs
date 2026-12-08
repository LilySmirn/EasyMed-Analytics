/**
 * Stage 3 cold/warm + regrouping diagnostics (no upstream KR, no PHI logs).
 * Usage: `node scripts/stage3-cache-diagnostics.mjs`
 */
import { processVisitMkb } from "../src/lib/analytics/process/processVisitMkb.js";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../src/lib/analytics/service/aggregateBy.js";
import { METRIC_OUKR } from "../src/lib/analytics/metrics/definitions/oukr.js";
import { METRIC_VISIT_COUNT } from "../src/lib/analytics/service/visitCountMetric.js";
import { resolveMetricDependencies } from "../src/lib/analytics/service/dependencies.js";
import { estimateProcessCacheMemory } from "../src/lib/analytics/service/memoryEstimate.js";
import { matchesMkbCodes } from "../src/lib/analytics/filters/primitives.js";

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

function candidate(mkb, measures) {
    return {
        id: `cr-${mkb}`,
        title: `KR ${mkb}`,
        mkbCode: mkb,
        ageCategory: "adult",
        visitType: "primary",
        status: "active",
        source: "test",
        mkbCodes: [mkb],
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

const visits = [
    {
        id: "org1:1",
        visitType: "primary",
        employeeId: "org1:10",
        specialty: "Терапевт",
        mkbCodes: ["K07", "K05.0"],
        services: [service("s1", "A01", "ОАК")],
    },
    {
        id: "org1:2",
        visitType: "primary",
        employeeId: "org1:20",
        specialty: "Хирург",
        mkbCodes: ["K07"],
        services: [service("s2", "A01", "ОАК"), service("s3", "A02", "ЭКГ")],
    },
    {
        id: "org2:1",
        visitType: "repeated",
        employeeId: "org2:10",
        specialty: "Терапевт",
        mkbCodes: ["I11.9"],
        services: [],
    },
];

const krByMkb = {
    K07: {
        status: "ok",
        candidates: [
            candidate("K07", [
                required("m1", "ОАК", "A01"),
                required("m2", "ЭКГ", "A02"),
            ]),
        ],
    },
    "K05.0": {
        status: "ok",
        candidates: [
            candidate("K05.0", [
                required("m3", "ОАК", "A01"),
                required("m4", "УЗИ", "A03"),
            ]),
        ],
    },
    "I11.9": {
        status: "ok",
        candidates: [
            candidate("I11.9", [required("m5", "Холтер", "A05")]),
        ],
    },
};

/** Simple process cache simulator */
const visitMkbCache = new Map();
let matchingRuns = 0;
let cacheHits = 0;
let cacheMisses = 0;

function getOrProcess(visit, mkbCode) {
    const key = `${visit.id}||${mkbCode.toUpperCase()}`;
    if (visitMkbCache.has(key)) {
        cacheHits += 1;
        return visitMkbCache.get(key);
    }
    cacheMisses += 1;
    matchingRuns += 1;
    const kr = krByMkb[mkbCode.toUpperCase()] ?? krByMkb[mkbCode];
    const processed = processVisitMkb({
        visitId: visit.id,
        mkbCode,
        visitType: visit.visitType,
        visitServices: visit.services,
        krStatus: kr?.status ?? "empty",
        candidates: kr?.candidates ?? [],
    });
    visitMkbCache.set(key, processed);
    return processed;
}

function resetCounters() {
    matchingRuns = 0;
    cacheHits = 0;
    cacheMisses = 0;
}

// Cold pass — nosology grain
resetCounters();
for (const visit of visits) {
    for (const mkb of visit.mkbCodes) getOrProcess(visit, mkb);
}
const cold = { matchingRuns, cacheHits, cacheMisses, cacheSize: visitMkbCache.size };

// Warm pass — same pairs
resetCounters();
for (const visit of visits) {
    for (const mkb of visit.mkbCodes) getOrProcess(visit, mkb);
}
const warm = { matchingRuns, cacheHits, cacheMisses, cacheSize: visitMkbCache.size };

// Regroup by doctor using cached visit×MKB → visit rollup without new matching
resetCounters();
const visitCache = new Map();
for (const visit of visits) {
    const diagnoses = visit.mkbCodes.map((mkb) => getOrProcess(visit, mkb));
    const processed = processVisit({ visit, diagnoses, krByMkb });
    visitCache.set(visit.id, processed);
}
const afterRegroup = {
    matchingRuns,
    cacheHits,
    cacheMisses,
    visitRollups: visitCache.size,
};

const unitsMkb = buildAggregateUnits(visits, {
    grain: "visit-mkb",
    lookupVisitMkb: (id, mkb) => visitMkbCache.get(`${id}||${String(mkb).toUpperCase()}`) ?? null,
    lookupVisit: () => null,
});
const byNosology = aggregateAnalyticalUnits(unitsMkb, {
    groupBy: "nosology",
    metrics: [METRIC_OUKR],
});

const unitsVisit = buildAggregateUnits(visits, {
    grain: "visit",
    lookupVisitMkb: () => null,
    lookupVisit: (id) => visitCache.get(id) ?? null,
});
const byDoctor = aggregateAnalyticalUnits(unitsVisit, {
    groupBy: "doctor",
    metrics: [METRIC_OUKR],
});
const bySpecialty = aggregateAnalyticalUnits(unitsVisit, {
    groupBy: "specialty",
    metrics: [METRIC_OUKR],
});

const visitCountDeps = resolveMetricDependencies([METRIC_VISIT_COUNT]);
const memory = estimateProcessCacheMemory({
    visitMkbEntries: 30_567, // ~20378 * 1.5
    visitEntries: 20_378,
});

const report = {
    cold,
    warm,
    afterRegroup,
    byNosology: byNosology.map((r) => ({ key: r.key, oukr: r.metrics[METRIC_OUKR] })),
    byDoctor: byDoctor.map((r) => ({ key: r.key, oukr: r.metrics[METRIC_OUKR] })),
    bySpecialty: bySpecialty.map((r) => ({
        specialty: r.labels.specialty,
        oukr: r.metrics[METRIC_OUKR],
    })),
    visitCountNeedsKr: visitCountDeps.needsClinicalRecommendations,
    mkbCaseOk: matchesMkbCodes(["k07"], ["K07"]),
    memoryEstimateMiB: memory.totalMiB,
    memory,
};

console.log(JSON.stringify(report, null, 2));
