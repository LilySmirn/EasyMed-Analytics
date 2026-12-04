import { matchUnitKey } from "./measureKeys.js";
import {
    normalizeServiceCode,
    normalizeServiceName,
} from "./normalizeText.js";

/**
 * @typedef {{
 *   id: string,
 *   code?: string | null,
 *   name?: string | null,
 *   originalName?: string | null,
 *   normalizedName?: string | null,
 *   newName?: string | null,
 * }} VisitServiceLike
 *
 * @typedef {{
 *   id: string,
 *   title: string,
 *   sCode?: string | null,
 *   categoryId?: string | null,
 *   smnnCodes?: string[] | null,
 * }} MeasureLike
 */

/**
 * Collect normalized name variants for a visit service.
 * @param {VisitServiceLike} service
 * @returns {Set<string>}
 */
export function collectServiceNameKeys(service) {
    const keys = new Set();
    for (const value of [
        service.name,
        service.originalName,
        service.normalizedName,
        service.newName,
    ]) {
        const key = normalizeServiceName(value);
        if (key) keys.add(key);
    }
    return keys;
}

/**
 * Exact match priority:
 * 1) normalized S_CODE ↔ service code
 * 2) normalized title ↔ any Excel name variant, only when either side lacks a code
 *
 * If both sides have codes and they differ — not a match (even if names equal).
 *
 * @param {MeasureLike} measure
 * @param {VisitServiceLike} service
 * @returns {boolean}
 */
export function isMeasureMatchedToService(measure, service) {
    const measureCode = normalizeServiceCode(measure.sCode);
    const serviceCode = normalizeServiceCode(service.code);

    if (measureCode && serviceCode) {
        return measureCode === serviceCode;
    }

    if (measureCode || serviceCode) {
        // One side has a code, the other does not — code match is impossible;
        // fall back to exact normalized name.
    }

    const measureName = normalizeServiceName(measure.title);
    if (!measureName) return false;

    return collectServiceNameKeys(service).has(measureName);
}

/**
 * Unique match-unit keys represented by a measure list.
 * @param {MeasureLike[]} measures
 * @returns {string[]}
 */
export function collectMatchUnitKeys(measures) {
    const keys = new Set();
    for (const measure of measures) {
        keys.add(matchUnitKey(measure));
    }
    return Array.from(keys);
}

/**
 * Match candidate measures against visit services.
 *
 * Matching pairs attach individual source measures to visit services (for prices).
 * matchCount counts unique match-units that matched at least one visit service,
 * so repeated variants of the same logical measure do not inflate the score.
 * Each visit service is used at most once (no duplicated factual cost linkage).
 *
 * @param {MeasureLike[]} measures
 * @param {VisitServiceLike[]} visitServices
 * @returns {{
 *   matchCount: number,
 *   measureCount: number,
 *   matchedMeasureIds: string[],
 *   matchedVisitServiceIds: string[],
 *   matchedMatchUnitKeys: string[],
 *   pairs: Array<{ measureId: string, visitServiceId: string }>
 * }}
 */
export function matchMeasuresToVisitServices(measures, visitServices) {
    /** @type {Map<string, string>} measureId → visitServiceId */
    const measureToService = new Map();
    const usedVisitServiceIds = new Set();
    /** @type {Set<string>} */
    const matchedUnits = new Set();
    /** @type {Set<string>} */
    const claimedUnits = new Set();

    for (const measure of measures) {
        if (measureToService.has(measure.id)) continue;

        const unit = matchUnitKey(measure);

        for (const service of visitServices) {
            if (usedVisitServiceIds.has(service.id)) continue;
            if (!isMeasureMatchedToService(measure, service)) continue;

            measureToService.set(measure.id, service.id);
            usedVisitServiceIds.add(service.id);
            matchedUnits.add(unit);
            claimedUnits.add(unit);
            break;
        }
    }

    // Additional source variants of an already-matched unit do not consume extra
    // visit services or increase matchCount.
    for (const measure of measures) {
        if (measureToService.has(measure.id)) continue;
        const unit = matchUnitKey(measure);
        if (!claimedUnits.has(unit)) continue;
        // Mark as conceptually matched via unit, but do not bind another service.
    }

    const pairs = Array.from(measureToService.entries()).map(([measureId, visitServiceId]) => ({
        measureId,
        visitServiceId,
    }));

    const measureCount = collectMatchUnitKeys(measures).length;

    return {
        matchCount: matchedUnits.size,
        measureCount,
        matchedMeasureIds: Array.from(measureToService.keys()),
        matchedVisitServiceIds: Array.from(usedVisitServiceIds),
        matchedMatchUnitKeys: Array.from(matchedUnits),
        pairs,
    };
}
