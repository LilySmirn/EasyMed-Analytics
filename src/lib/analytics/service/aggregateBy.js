import { arithmeticMean } from "../aggregation/arithmeticMean.js";
import { aggregateMetricValues, metricRegistry } from "../metrics/registry.js";
import { normalizeMkbCode } from "../../clinicalRecommendations/normalizeText.js";
import { defaultGrainForGroupBy } from "./dependencies.js";
import "../metrics/definitions/assignments.js";
import "../metrics/definitions/assignedBeyondKr.js";
import "../metrics/definitions/oukrDeviation.js";
import "../metrics/definitions/lostRevenue.js";

/**
 * @typedef {import("./types.ts").AnalyticalGroupBy} AnalyticalGroupBy
 * @typedef {import("./types.ts").AnalyticalGrain} AnalyticalGrain
 * @typedef {import("./types.ts").AnalyticalGroupRow} AnalyticalGroupRow
 * @typedef {import("./types.ts").AnalyticalCoverage} AnalyticalCoverage
 * @typedef {import("../process/types.ts").ProcessedVisitMkb} ProcessedVisitMkb
 * @typedef {import("../process/types.ts").ProcessedVisit} ProcessedVisit
 * @typedef {import("../types.ts").AnalyticalVisit} AnalyticalVisit
 */

/**
 * @typedef {{
 *   visit: AnalyticalVisit,
 *   mkbCode?: string,
 *   displayMkbCode?: string,
 *   unit: ProcessedVisitMkb | ProcessedVisit | null,
 *   status: string,
 * }} AggregateUnit
 */

/**
 * Build aggregation units for the selected grain.
 * Missing processed units are represented with status pending.
 *
 * @param {AnalyticalVisit[]} visits
 * @param {{
 *   grain: AnalyticalGrain,
 *   lookupVisitMkb: (visitId: string, mkbCode: string) => ProcessedVisitMkb | null,
 *   lookupVisit: (visitId: string) => ProcessedVisit | null,
 *   restrictMkbCodes?: string[] | null,
 * }} options
 * @returns {AggregateUnit[]}
 */
export function buildAggregateUnits(visits, options) {
    /** @type {AggregateUnit[]} */
    const units = [];
    const restrict = (options.restrictMkbCodes ?? [])
        .map((code) => normalizeMkbCode(code) || String(code || "").trim())
        .filter(Boolean);
    const restrictSet = restrict.length > 0 ? new Set(restrict) : null;

    if (options.grain === "visit") {
        for (const visit of visits) {
            const processed = options.lookupVisit(visit.id);
            units.push({
                visit,
                unit: processed,
                status: processed?.status ?? "pending",
            });
        }
        return units;
    }

    for (const visit of visits) {
        const codes = uniqueDisplayMkbCodes(visit.mkbCodes ?? []);
        for (const displayCode of codes) {
            const normalized = normalizeMkbCode(displayCode) || displayCode;
            if (restrictSet && !restrictSet.has(normalized)) continue;

            const processed = options.lookupVisitMkb(visit.id, displayCode);
            units.push({
                visit,
                mkbCode: normalized,
                displayMkbCode: displayCode,
                unit: processed,
                status: processed?.status ?? "pending",
            });
        }
    }
    return units;
}

/**
 * Group processed units and aggregate metrics via metricRegistry.
 *
 * @param {AggregateUnit[]} units
 * @param {{
 *   groupBy: AnalyticalGroupBy,
 *   metrics: string[],
 *   grain?: AnalyticalGrain,
 * }} options
 * @returns {AnalyticalGroupRow[]}
 */
export function aggregateAnalyticalUnits(units, options) {
    const metricIds = options.metrics ?? [];
    const grain = options.grain ?? inferGrain(units);
    /** @type {Map<string, {
     *   key: string,
     *   labels: AnalyticalGroupRow["labels"],
     *   coverage: AnalyticalCoverage,
     *   metricCoverage: Map<string, AnalyticalCoverage>,
     *   valuesByMetric: Map<string, Array<number | null>>,
     *   unitsForMetric: Map<string, unknown[]>,
     *   seen: Set<string>,
     * }>} */
    const buckets = new Map();

    for (const item of units) {
        const group = resolveGroup(item, options.groupBy);
        if (!group) continue;

        let bucket = buckets.get(group.key);
        if (!bucket) {
            bucket = {
                key: group.key,
                labels: group.labels,
                coverage: emptyCoverage(grain),
                metricCoverage: new Map(metricIds.map((id) => [id, emptyCoverage(grain)])),
                valuesByMetric: new Map(metricIds.map((id) => [id, []])),
                unitsForMetric: new Map(metricIds.map((id) => [id, []])),
                seen: new Set(),
            };
            buckets.set(group.key, bucket);
        }

        const dedupeKey = group.dedupeKey;
        if (bucket.seen.has(dedupeKey)) continue;
        bucket.seen.add(dedupeKey);
        bucket.coverage.total += 1;

        const unitAvailability = classifyUnitAvailability(item);
        applyProcessingCoverage(bucket.coverage, unitAvailability, item);

        for (const metricId of metricIds) {
            const metricCoverage = bucket.metricCoverage.get(metricId);
            if (!metricCoverage) continue;
            metricCoverage.total += 1;
            applyMetricCoverage(metricCoverage, metricId, unitAvailability);
        }

        pushMetricValues(bucket, metricIds, item, { unitAvailability });
    }

    return Array.from(buckets.values()).map((bucket) => {
        /** @type {Record<string, number | null>} */
        const metrics = {};
        /** @type {Record<string, AnalyticalGroupRow["status"]>} */
        const metricStatuses = {};
        /** @type {Record<string, AnalyticalCoverage>} */
        const metricCoverage = {};
        for (const metricId of metricIds) {
            const values = bucket.valuesByMetric.get(metricId) ?? [];
            const unitList = bucket.unitsForMetric.get(metricId) ?? [];
            try {
                metrics[metricId] = aggregateMetricValues(metricId, values, unitList);
            } catch {
                // Fallback for metrics not yet registered with custom aggregators.
                metrics[metricId] = arithmeticMean(values.filter((v) => v != null && Number.isFinite(v)));
            }
            const coverage = bucket.metricCoverage.get(metricId) ?? emptyCoverage(grain);
            metricCoverage[metricId] = { ...coverage };
            metricStatuses[metricId] = resolveMetricStatus(coverage);
        }

        const coverage = { ...bucket.coverage };
        return {
            key: bucket.key,
            labels: bucket.labels,
            metrics,
            status: resolveGroupStatus(coverage, metricIds, metricStatuses),
            coverage,
            metricStatuses,
            metricCoverage,
        };
    });
}

/**
 * Convenience: build units + aggregate in one step.
 */
export function aggregateProcessedSelection(input) {
    const grain = input.grain ?? defaultGrainForGroupBy(input.groupBy);
    const units = buildAggregateUnits(input.visits, {
        grain,
        lookupVisitMkb: input.lookupVisitMkb,
        lookupVisit: input.lookupVisit,
        restrictMkbCodes: input.restrictMkbCodes,
    });
    return aggregateAnalyticalUnits(units, {
        groupBy: input.groupBy ?? "none",
        metrics: input.metrics,
        grain,
    });
}

/**
 * @param {AggregateUnit} item
 * @param {AnalyticalGroupBy} groupBy
 */
function resolveGroup(item, groupBy) {
    const visit = item.visit;
    switch (groupBy) {
        case "nosology": {
            const mkb = item.mkbCode || normalizeMkbCode(item.displayMkbCode) || "";
            if (!mkb) return null;
            return {
                key: mkb,
                labels: { mkbCode: item.displayMkbCode || mkb },
                dedupeKey: `${visit.id}||${mkb}`,
            };
        }
        case "doctor": {
            const doctorId = visit.employeeId || "unknown";
            return {
                key: doctorId,
                labels: { doctorId },
                dedupeKey: visit.id,
            };
        }
        case "specialty": {
            const specialty = (visit.specialty || "unknown").trim() || "unknown";
            return {
                key: specialty.toLowerCase(),
                labels: { specialty },
                dedupeKey: visit.id,
            };
        }
        case "doctor-within-nosology": {
            const mkb = item.mkbCode || normalizeMkbCode(item.displayMkbCode) || "";
            const doctorId = visit.employeeId || "unknown";
            if (!mkb) return null;
            return {
                key: `${mkb}||${doctorId}`,
                labels: { mkbCode: item.displayMkbCode || mkb, doctorId },
                dedupeKey: `${visit.id}||${mkb}`,
            };
        }
        case "visit": {
            return {
                key: visit.id,
                labels: { visitId: visit.id },
                dedupeKey: visit.id,
            };
        }
        case "none":
        default:
            return {
                key: "all",
                labels: {},
                dedupeKey: item.mkbCode ? `${visit.id}||${item.mkbCode}` : visit.id,
            };
    }
}

/**
 * Processing completeness: missing KR / load errors finish the attempt,
 * but they are not successful metric calculations.
 *
 * @param {AnalyticalCoverage} coverage
 * @returns {import("./types.ts").AnalyticalGroupMetricStatus}
 */
function resolveMetricStatus(coverage) {
    if (coverage.total === 0) return "empty";
    if (coverage.pending === coverage.total) return "pending";
    if (coverage.pending > 0) return "partial";

    const calculated = coverage.calculated ?? 0;
    const incomplete = coverage.incomplete ?? 0;
    if (calculated === 0) {
        if (coverage.missingKr > 0 && coverage.error === 0 && incomplete === 0) {
            return "missing-kr";
        }
        if (coverage.error > 0 && coverage.missingKr === 0 && incomplete === 0) {
            return "error";
        }
        return "partial";
    }
    if (calculated < coverage.total || coverage.missingKr > 0 || coverage.error > 0 || incomplete > 0) {
        return "partial";
    }
    return "ok";
}

/**
 * Group status follows KR-dependent metrics when they are requested.
 * KR-independent metrics must not inherit incompleteness from missing KR.
 *
 * @param {AnalyticalCoverage} coverage
 * @param {string[]} metricIds
 * @param {Record<string, import("./types.ts").AnalyticalGroupMetricStatus>} metricStatuses
 */
function resolveGroupStatus(coverage, metricIds, metricStatuses) {
    if (coverage.total === 0) return "empty";

    const krMetricIds = metricIds.filter((id) =>
        metricNeedsClinicalRecommendations(metricRegistry.get(id))
    );
    if (krMetricIds.length === 0) {
        if (coverage.pending === coverage.total) return "pending";
        if (coverage.pending > 0) return "partial";
        return "ok";
    }

    const statuses = krMetricIds.map((id) => metricStatuses[id]).filter(Boolean);
    if (statuses.includes("pending") && statuses.every((status) => status === "pending")) {
        return "pending";
    }
    if (statuses.includes("pending") || statuses.includes("partial")) return "partial";
    if (statuses.every((status) => status === "missing-kr")) return "missing-kr";
    if (statuses.every((status) => status === "error")) return "error";
    if (statuses.some((status) => status === "missing-kr" || status === "error")) {
        return "partial";
    }
    return statuses[0] ?? resolveMetricStatus(coverage);
}

function emptyCoverage(grain) {
    return {
        ready: 0,
        total: 0,
        missingKr: 0,
        error: 0,
        pending: 0,
        fallback: 0,
        calculated: 0,
        incomplete: 0,
        grain,
    };
}

/**
 * Unit availability for KR-dependent metrics.
 * Null metric values after a successful KR match (e.g. assignability with OUKR=0)
 * stay "calculated": they are inapplicable, not missing data.
 *
 * @param {AggregateUnit} item
 * @returns {"pending"|"missing-kr"|"error"|"incomplete"|"calculated"}
 */
function classifyUnitAvailability(item) {
    const status = item.status || "pending";
    if (status === "pending") return "pending";
    if (status === "missing-kr" || status === "empty") return "missing-kr";
    if (status === "error") return "error";
    if (status === "partial") return "incomplete";
    return "calculated";
}

function applyProcessingCoverage(coverage, availability, item) {
    if (availability === "pending") {
        coverage.pending += 1;
        return;
    }

    // Attempt finished: success, missing KR, error, or incomplete diagnosis coverage.
    coverage.ready += 1;
    if (availability === "missing-kr") coverage.missingKr += 1;
    else if (availability === "error") coverage.error += 1;
    else if (availability === "incomplete") coverage.incomplete += 1;
    else coverage.calculated += 1;

    if (availability !== "calculated") return;

    if (item.unit && "selectedViaFallback" in item.unit && item.unit.selectedViaFallback) {
        coverage.fallback += 1;
    } else if (item.unit && "coverage" in item.unit && item.unit.coverage?.fallback) {
        coverage.fallback += item.unit.coverage.fallback;
    }
}

function applyMetricCoverage(coverage, metricId, unitAvailability) {
    const definition = metricRegistry.get(metricId);
    if (!metricNeedsClinicalRecommendations(definition)) {
        // Assignment / visit metrics are available from source rows immediately.
        coverage.ready += 1;
        coverage.calculated += 1;
        return;
    }

    if (unitAvailability === "pending") {
        coverage.pending += 1;
        return;
    }

    coverage.ready += 1;
    if (unitAvailability === "missing-kr") coverage.missingKr += 1;
    else if (unitAvailability === "error") coverage.error += 1;
    else if (unitAvailability === "incomplete") coverage.incomplete += 1;
    else coverage.calculated += 1;
}

function inferGrain(units) {
    return units.some((item) => item.mkbCode) ? "visit-mkb" : "visit";
}

function metricNeedsClinicalRecommendations(definition) {
    const requires = definition?.requires ?? [];
    return requires.includes("clinicalRecommendations") || requires.includes("matching");
}

function buildMetricUnit(item) {
    const visit = item.visit ?? null;
    const unit = item.unit && typeof item.unit === "object" ? item.unit : {};
    return {
        ...unit,
        visit,
        services: visit?.services ?? unit.services ?? unit.source?.services ?? [],
        source: unit.source ?? {
            services: visit?.services ?? [],
            mkbCodes: visit?.mkbCodes ?? [],
            dateIso: visit?.dateIso ?? null,
            employeeId: visit?.employeeId ?? null,
            organizationKey: visit?.organizationKey ?? null,
            specialty: visit?.specialty ?? null,
        },
    };
}

function metricAllowsPartialDiagnosisCoverage(definition) {
    return Boolean(definition?.completeness?.allowPartialDiagnosisCoverage);
}

function computeMetricValue(item, metricId, unitAvailability) {
    const definition = metricRegistry.get(metricId);
    if (!definition) {
        if (item.unit?.metrics && metricId in item.unit.metrics) {
            return item.unit.metrics[metricId];
        }
        return null;
    }

    // KR-independent metrics always use visit source fields, even when KR is pending.
    if (!metricNeedsClinicalRecommendations(definition)) {
        return definition.computeIndividual(buildMetricUnit(item));
    }

    const krReady =
        unitAvailability === "calculated" ||
        (unitAvailability === "incomplete" && metricAllowsPartialDiagnosisCoverage(definition));

    if (!krReady || !item.unit) {
        return null;
    }

    if (item.unit.metrics && metricId in item.unit.metrics) {
        return item.unit.metrics[metricId];
    }

    return definition.computeIndividual(item.unit);
}

function pushMetricValues(bucket, metricIds, item, options) {
    for (const metricId of metricIds) {
        const values = bucket.valuesByMetric.get(metricId);
        const unitList = bucket.unitsForMetric.get(metricId);
        if (!values || !unitList) continue;
        values.push(computeMetricValue(item, metricId, options.unitAvailability));
        unitList.push(item.unit ?? item.visit ?? null);
    }
}

/**
 * @param {string[]} codes
 */
function uniqueDisplayMkbCodes(codes) {
    const seen = new Set();
    /** @type {string[]} */
    const result = [];
    for (const raw of codes) {
        const code = String(raw || "").trim();
        if (!code) continue;
        const normalized = normalizeMkbCode(code) || code;
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        result.push(code);
    }
    return result;
}

export { defaultGrainForGroupBy };
