import { computeAppointmentOukrPercent } from "../../formulas/appointmentOukrPercent.js";
import { metricRegistry } from "../registry.js";

export const METRIC_OUKR = "oukr";
export const METRIC_MATCHED_REQUIRED = "matchedRequired";
export const METRIC_OUKR_ASSIGNABILITY = "oukrAssignability";

/**
 * Individual OUKR count for visit×MKB or visit-level processed units.
 * @param {{ oukr?: number | null, measures?: Array<{ section: string }> }} unit
 * @returns {number | null}
 */
export function computeOukrIndividual(unit) {
    if (unit && typeof unit.oukr === "number") {
        return unit.oukr;
    }
    if (!unit?.measures) return null;
    return unit.measures.filter((measure) => measure.section === "required-diagnostics").length;
}

/**
 * @param {{ matchedRequired?: number | null, measures?: Array<{ section: string, matchedVisitServiceId?: string | null }> }} unit
 * @returns {number | null}
 */
export function computeMatchedRequiredIndividual(unit) {
    if (unit && typeof unit.matchedRequired === "number") {
        return unit.matchedRequired;
    }
    if (!unit?.measures) return null;
    let matched = 0;
    for (const measure of unit.measures) {
        if (measure.section === "required-diagnostics" && measure.matchedVisitServiceId) {
            matched += 1;
        }
    }
    return matched;
}

/**
 * @param {{
 *   appointmentOukrPercent?: number | null,
 *   oukr?: number | null,
 *   matchedRequired?: number | null,
 *   status?: string,
 * }} unit
 * @returns {number | null}
 */
export function computeOukrAssignabilityIndividual(unit) {
    if (unit?.appointmentOukrPercent != null && Number.isFinite(unit.appointmentOukrPercent)) {
        return unit.appointmentOukrPercent;
    }
    if (unit?.status && unit.status !== "ok" && unit.status !== "partial") {
        return null;
    }
    return computeAppointmentOukrPercent(unit?.matchedRequired ?? 0, unit?.oukr ?? 0);
}

/**
 * Register OUKR-related metrics on the shared registry.
 * Safe to call multiple times (idempotent overwrite).
 */
export function registerOukrMetrics(registry = metricRegistry) {
    registry.register({
        id: METRIC_OUKR,
        label: "ОУКР",
        level: "visit-mkb",
        requires: ["visit", "diagnoses", "assignments", "clinicalRecommendations", "matching"],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: {
            requiredDependencies: ["clinicalRecommendations", "matching"],
        },
        computeIndividual: computeOukrIndividual,
    });

    registry.register({
        id: METRIC_MATCHED_REQUIRED,
        label: "Назначено обязательных",
        level: "visit-mkb",
        requires: ["visit", "diagnoses", "assignments", "clinicalRecommendations", "matching"],
        aggregation: "sum",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: {
            requiredDependencies: ["clinicalRecommendations", "matching"],
        },
        computeIndividual: computeMatchedRequiredIndividual,
    });

    registry.register({
        id: METRIC_OUKR_ASSIGNABILITY,
        label: "Назначаемость ОУКР",
        level: "visit-mkb",
        requires: ["visit", "diagnoses", "assignments", "clinicalRecommendations", "matching"],
        aggregation: "arithmeticMean",
        nullPolicy: { excludeNullFromAggregate: true, includeZero: true },
        completeness: {
            requiredDependencies: ["clinicalRecommendations", "matching"],
        },
        computeIndividual: computeOukrAssignabilityIndividual,
    });
}

registerOukrMetrics();
