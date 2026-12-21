import { arithmeticMean } from "../aggregation/arithmeticMean.js";
import { aggregateMetricValues, metricRegistry } from "../metrics/registry.js";
import { normalizeMkbCode } from "../../clinicalRecommendations/normalizeText.js";
import { defaultGrainForGroupBy } from "./dependencies.js";
import "../metrics/definitions/assignments.js";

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
 * }} options
 * @returns {AnalyticalGroupRow[]}
 */
export function aggregateAnalyticalUnits(units, options) {
    const metricIds = options.metrics ?? [];
    /** @type {Map<string, {
     *   key: string,
     *   labels: AnalyticalGroupRow["labels"],
     *   coverage: { ready: number, total: number, missingKr: number, error: number, pending: number, fallback: number },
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
                coverage: {
                    ready: 0,
                    total: 0,
                    missingKr: 0,
                    error: 0,
                    pending: 0,
                    fallback: 0,
                },
                valuesByMetric: new Map(metricIds.map((id) => [id, []])),
                unitsForMetric: new Map(metricIds.map((id) => [id, []])),
                seen: new Set(),
            };
            buckets.set(group.key, bucket);
        }

        const dedupeKey = group.dedupeKey;
        if (bucket.seen.has(dedupeKey)) continue;
        bucket.seen.add(dedupeKey);
        bucket.total += 1;
        bucket.coverage.total += 1;

        const status = item.status || "pending";
        if (status === "pending") {
            bucket.coverage.pending += 1;
            pushMetricValues(bucket, metricIds, item, { krReady: false });
            continue;
        }

        if (status === "missing-kr") {
            bucket.coverage.missingKr += 1;
            bucket.coverage.ready += 1;
            pushMetricValues(bucket, metricIds, item, { krReady: false });
            continue;
        }

        if (status === "error") {
            bucket.coverage.error += 1;
            bucket.coverage.ready += 1;
            pushMetricValues(bucket, metricIds, item, { krReady: false });
            continue;
        }

        // ok / partial / empty — extract individual metric values when unit present
        bucket.coverage.ready += 1;
        if (item.unit && "selectedViaFallback" in item.unit && item.unit.selectedViaFallback) {
            bucket.coverage.fallback += 1;
        } else if (
            item.unit &&
            "coverage" in item.unit &&
            item.unit.coverage?.fallback
        ) {
            bucket.coverage.fallback += item.unit.coverage.fallback;
        }

        pushMetricValues(bucket, metricIds, item, { krReady: true });
    }

    return Array.from(buckets.values()).map((bucket) => {
        /** @type {Record<string, number | null>} */
        const metrics = {};
        for (const metricId of metricIds) {
            const values = bucket.valuesByMetric.get(metricId) ?? [];
            const unitList = bucket.unitsForMetric.get(metricId) ?? [];
            try {
                metrics[metricId] = aggregateMetricValues(metricId, values, unitList);
            } catch {
                // Fallback for metrics not yet registered with custom aggregators.
                metrics[metricId] = arithmeticMean(values.filter((v) => v != null && Number.isFinite(v)));
            }
        }

        return {
            key: bucket.key,
            labels: bucket.labels,
            metrics,
            status: resolveGroupStatus(bucket.coverage),
            coverage: { ...bucket.coverage },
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
 * @param {AnalyticalCoverage & { total: number }} coverage
 */
function resolveGroupStatus(coverage) {
    if (coverage.total === 0) return "empty";
    if (coverage.pending === coverage.total) return "pending";
    if (coverage.pending > 0) return "partial";
    if (coverage.ready === coverage.missingKr && coverage.error === 0) return "missing-kr";
    if (coverage.error === coverage.ready && coverage.missingKr === 0 && coverage.error > 0) {
        return "error";
    }
    if (coverage.missingKr > 0 || coverage.error > 0) {
        // Some ready numeric data may still exist — treat as ok when any non-null path existed.
        // Callers looking at metric nulls can distinguish.
        return "ok";
    }
    return "ok";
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

function computeMetricValue(item, metricId, krReady) {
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
        values.push(computeMetricValue(item, metricId, options.krReady));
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
