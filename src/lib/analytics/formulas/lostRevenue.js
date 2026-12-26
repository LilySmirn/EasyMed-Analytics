import {
    isKnownCatalogPriceStatus,
    lookupMeasureCatalogPrice,
    PRICE_STATUS,
} from "../finance/organizationPriceCatalog.js";

/**
 * KR revenue of required measures, priced from the clinic catalog.
 *
 * potentialRevenue — all required measures.
 * actualRevenue — assigned required measures.
 * lostRevenue — unassigned required measures.
 *
 * Unknown prices are not treated as zero. Discounts and visit-line prices are ignored.
 * A calculated 0 means either no measures in scope, or every known price is 0.
 */

export const METRIC_LOST_REVENUE = "lostRevenue";
export const METRIC_POTENTIAL_REVENUE = "potentialRevenue";
export const METRIC_ACTUAL_REVENUE = "actualRevenue";

export const LOST_REVENUE_HINT =
    "Стоимость неназначенных обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены";

/**
 * @typedef {{
 *   knownSum: number | null,
 *   unassigned: number,
 *   priced: number,
 *   noMatch: number,
 *   priceConflict: number,
 *   invalidPrice: number,
 *   krStatus: "ready" | "pending" | "missing" | "error" | "partial" | "not-required",
 *   complete: boolean,
 *   status: "complete" | "partial-prices" | "partial-kr" | "missing-kr" | "pending" | "error" | "empty",
 * }} LostRevenueCompleteness
 *
 * `unassigned` is the in-scope measure count for the metric:
 * lost — unassigned required, actual — assigned required, potential — all required.
 */

/**
 * @typedef {{
 *   value: number | null,
 *   completeness: LostRevenueCompleteness,
 * }} KrRevenueMetricResult
 */

/**
 * @typedef {{
 *   lostRevenue: KrRevenueMetricResult,
 *   actualRevenue: KrRevenueMetricResult,
 *   potentialRevenue: KrRevenueMetricResult,
 * }} KrRevenueComputation
 */

const COMPLETENESS_FIELD = {
    [METRIC_LOST_REVENUE]: "lostRevenueCompleteness",
    [METRIC_POTENTIAL_REVENUE]: "potentialRevenueCompleteness",
    [METRIC_ACTUAL_REVENUE]: "actualRevenueCompleteness",
};

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}

function roundMoney(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * @param {string | null | undefined} status
 * @returns {LostRevenueCompleteness["krStatus"]}
 */
export function krAvailabilityFromProcessStatus(status) {
    if (status === "ok") return "ready";
    if (status === "pending") return "pending";
    if (status === "partial") return "partial";
    if (status === "missing-kr" || status === "empty") return "missing";
    if (status === "error") return "error";
    return "missing";
}

/**
 * @param {string | null | undefined} processStatus
 * @returns {LostRevenueCompleteness}
 */
export function emptyLostRevenueCompleteness(processStatus) {
    const krStatus = krAvailabilityFromProcessStatus(processStatus);
    const status =
        processStatus === "pending"
            ? "pending"
            : processStatus === "error"
              ? "error"
              : processStatus === "empty"
                ? "empty"
                : processStatus === "partial"
                  ? "partial-kr"
                  : "missing-kr";
    return {
        knownSum: null,
        unassigned: 0,
        priced: 0,
        noMatch: 0,
        priceConflict: 0,
        invalidPrice: 0,
        krStatus,
        complete: false,
        status,
    };
}

function emptyRevenueBucket() {
    return {
        count: 0,
        priced: 0,
        noMatch: 0,
        priceConflict: 0,
        invalidPrice: 0,
        knownSum: 0,
    };
}

/**
 * @param {{ count: number, priced: number, noMatch: number, priceConflict: number, invalidPrice: number, knownSum: number }} bucket
 * @param {{ status: string, price: number | null }} lookup
 */
function addPricedMeasure(bucket, lookup) {
    bucket.count += 1;
    if (isKnownCatalogPriceStatus(lookup.status) && isFiniteNumber(lookup.price)) {
        bucket.priced += 1;
        bucket.knownSum += lookup.price;
        return;
    }
    if (lookup.status === PRICE_STATUS.AMBIGUOUS) bucket.priceConflict += 1;
    else if (lookup.status === PRICE_STATUS.MISSING_PRICE) bucket.invalidPrice += 1;
    else bucket.noMatch += 1;
}

/**
 * @param {{ count: number, priced: number, noMatch: number, priceConflict: number, invalidPrice: number, knownSum: number }} bucket
 * @param {boolean} krPartial
 * @returns {KrRevenueMetricResult}
 */
function finishRevenueBucket(bucket, krPartial) {
    const unknown = bucket.count - bucket.priced;
    const pricesComplete = unknown === 0;
    const complete = pricesComplete && !krPartial;
    const completenessStatus = krPartial
        ? "partial-kr"
        : pricesComplete
          ? "complete"
          : "partial-prices";

    /** @type {number | null} */
    let value = null;
    if (bucket.count === 0) {
        value = 0;
    } else if (bucket.priced > 0) {
        value = roundMoney(bucket.knownSum);
    } else {
        value = null;
    }

    return {
        value,
        completeness: {
            knownSum: bucket.priced > 0 || bucket.count === 0 ? roundMoney(bucket.knownSum) : null,
            unassigned: bucket.count,
            priced: bucket.priced,
            noMatch: bucket.noMatch,
            priceConflict: bucket.priceConflict,
            invalidPrice: bucket.invalidPrice,
            krStatus: krPartial ? "partial" : "ready",
            complete,
            status: completenessStatus,
        },
    };
}

/**
 * Price already-deduplicated required measures. Does not rematch visit assignments.
 *
 * @param {Array<{ section?: string, matchedVisitServiceId?: string | null, title?: string | null, sCode?: string | null }>} measures
 * @param {string | null | undefined} organizationKey
 * @param {{ processStatus?: string | null, krPartial?: boolean }} [options]
 * @returns {KrRevenueComputation}
 */
export function computeKrRevenueFromMeasures(measures, organizationKey, options = {}) {
    const processStatus = options.processStatus ?? "ok";
    const krPartial = Boolean(options.krPartial) || processStatus === "partial";

    if (
        processStatus === "pending" ||
        processStatus === "missing-kr" ||
        processStatus === "error" ||
        processStatus === "empty"
    ) {
        const completeness = emptyLostRevenueCompleteness(processStatus);
        const empty = { value: null, completeness };
        return {
            lostRevenue: empty,
            actualRevenue: empty,
            potentialRevenue: empty,
        };
    }

    const lost = emptyRevenueBucket();
    const actual = emptyRevenueBucket();
    const potential = emptyRevenueBucket();

    for (const measure of measures ?? []) {
        if (!measure || measure.section !== "required-diagnostics") continue;

        const lookup = lookupMeasureCatalogPrice(measure, organizationKey);
        addPricedMeasure(potential, lookup);
        if (measure.matchedVisitServiceId) addPricedMeasure(actual, lookup);
        else addPricedMeasure(lost, lookup);
    }

    return {
        lostRevenue: finishRevenueBucket(lost, krPartial),
        actualRevenue: finishRevenueBucket(actual, krPartial),
        potentialRevenue: finishRevenueBucket(potential, krPartial),
    };
}

/**
 * Price already-deduplicated required measures. Does not rematch visit assignments.
 *
 * @param {Array<{ section?: string, matchedVisitServiceId?: string | null, title?: string | null, sCode?: string | null }>} measures
 * @param {string | null | undefined} organizationKey
 * @param {{ processStatus?: string | null, krPartial?: boolean }} [options]
 * @returns {{ value: number | null, completeness: LostRevenueCompleteness }}
 */
export function computeLostRevenueFromMeasures(measures, organizationKey, options = {}) {
    return computeKrRevenueFromMeasures(measures, organizationKey, options).lostRevenue;
}

/**
 * Attach KR revenue metrics + completeness to a processed visit×MKB or visit unit.
 *
 * @param {Record<string, unknown>} unit
 * @param {string | null | undefined} organizationKey
 * @param {{ krPartial?: boolean }} [options]
 */
export function attachLostRevenue(unit, organizationKey, options = {}) {
    if (!unit || typeof unit !== "object") return unit;
    const processStatus = typeof unit.status === "string" ? unit.status : "ok";
    const computed = computeKrRevenueFromMeasures(
        Array.isArray(unit.measures) ? unit.measures : [],
        organizationKey,
        {
            processStatus,
            krPartial: options.krPartial,
        }
    );
    if (!unit.metrics || typeof unit.metrics !== "object") {
        unit.metrics = {};
    }
    unit.metrics[METRIC_LOST_REVENUE] = computed.lostRevenue.value;
    unit.metrics[METRIC_POTENTIAL_REVENUE] = computed.potentialRevenue.value;
    unit.metrics[METRIC_ACTUAL_REVENUE] = computed.actualRevenue.value;
    unit.lostRevenueCompleteness = computed.lostRevenue.completeness;
    unit.potentialRevenueCompleteness = computed.potentialRevenue.completeness;
    unit.actualRevenueCompleteness = computed.actualRevenue.completeness;
    return unit;
}

/**
 * @param {unknown} unit
 * @returns {string | null}
 */
function organizationKeyFromUnit(unit) {
    if (!unit || typeof unit !== "object") return null;
    const record = /** @type {Record<string, unknown>} */ (unit);
    return (
        record.organizationKey ||
        (record.source && typeof record.source === "object"
            ? /** @type {{ organizationKey?: string | null }} */ (record.source).organizationKey
            : null) ||
        (record.visit && typeof record.visit === "object"
            ? /** @type {{ organizationKey?: string | null }} */ (record.visit).organizationKey
            : null) ||
        null
    );
}

/**
 * Individual KR revenue for aggregation units, including compact stubs.
 *
 * @param {unknown} unit
 * @param {string} metricId
 * @param {"lostRevenue" | "potentialRevenue" | "actualRevenue"} resultKey
 * @returns {number | null}
 */
function computeKrRevenueIndividual(unit, metricId, resultKey) {
    if (!unit || typeof unit !== "object") return null;
    const record = /** @type {Record<string, unknown>} */ (unit);
    const metrics = record.metrics;
    if (metrics && typeof metrics === "object" && metricId in metrics) {
        const stored = /** @type {Record<string, unknown>} */ (metrics)[metricId];
        return isFiniteNumber(stored) ? stored : null;
    }

    const status = typeof record.status === "string" ? record.status : null;
    if (status && status !== "ok" && status !== "partial") return null;
    if (!Array.isArray(record.measures) || record.measures.length === 0) {
        if (status === "ok" || status === "partial") {
            return computeKrRevenueFromMeasures([], organizationKeyFromUnit(record), {
                processStatus: status,
                krPartial: status === "partial",
            })[resultKey].value;
        }
        return null;
    }

    return computeKrRevenueFromMeasures(record.measures, organizationKeyFromUnit(record), {
        processStatus: status ?? "ok",
        krPartial: status === "partial",
    })[resultKey].value;
}

/**
 * Individual lost revenue for aggregation units, including compact stubs.
 *
 * @param {unknown} unit
 * @returns {number | null}
 */
export function computeLostRevenueIndividual(unit) {
    return computeKrRevenueIndividual(unit, METRIC_LOST_REVENUE, "lostRevenue");
}

/**
 * @param {unknown} unit
 * @returns {number | null}
 */
export function computePotentialRevenueIndividual(unit) {
    return computeKrRevenueIndividual(unit, METRIC_POTENTIAL_REVENUE, "potentialRevenue");
}

/**
 * @param {unknown} unit
 * @returns {number | null}
 */
export function computeActualRevenueIndividual(unit) {
    return computeKrRevenueIndividual(unit, METRIC_ACTUAL_REVENUE, "actualRevenue");
}

/**
 * @param {unknown} unit
 * @param {string} field
 * @returns {LostRevenueCompleteness | null}
 */
function readRevenueCompleteness(unit, field) {
    if (!unit || typeof unit !== "object") return null;
    const completeness = /** @type {Record<string, unknown>} */ (unit)[field];
    if (!completeness || typeof completeness !== "object") return null;
    return /** @type {LostRevenueCompleteness} */ (completeness);
}

/**
 * A unit is a finished KR-revenue calculation only when KR is available
 * and every in-scope required measure has a known price.
 * Numeric 0 with incomplete coverage is not treated as a reliable zero.
 *
 * @param {unknown} unit
 * @param {number | null | undefined} value
 * @param {string} [completenessField]
 * @returns {boolean}
 */
function isLostRevenueUnitComplete(unit, value, completenessField = "lostRevenueCompleteness") {
    if (!isFiniteNumber(value)) return false;

    const completeness = readRevenueCompleteness(unit, completenessField);
    if (completeness) {
        if (completeness.complete !== true) return false;
        if (
            completeness.krStatus &&
            completeness.krStatus !== "ready" &&
            completeness.krStatus !== "not-required"
        ) {
            return false;
        }
        const unassigned = completeness.unassigned ?? 0;
        const priced = completeness.priced ?? 0;
        if (priced < unassigned) return false;
        if (completeness.status && completeness.status !== "complete") {
            return false;
        }
        return true;
    }

    const status =
        unit &&
        typeof unit === "object" &&
        typeof (/** @type {{ status?: unknown }} */ (unit).status) === "string"
            ? /** @type {{ status: string }} */ (unit).status
            : null;
    if (status && status !== "ok") return false;
    return true;
}

/**
 * Aggregate KR revenue across calculation units.
 *
 * Known positive amounts stay visible even when coverage is incomplete.
 * A zero total is returned only when every unit is a complete calculation.
 * Unknown cost, unavailable KR, or an incomplete numeric 0 yields null.
 * No calculated values yields null. Pending / loading status is unchanged
 * by this aggregator and remains the caller's coverage status.
 *
 * @param {Array<number | null | undefined>} values
 * @param {unknown[]} [units]
 * @param {string} [completenessField]
 * @returns {number | null}
 */
function aggregateKrRevenueValues(values, units, completenessField = "lostRevenueCompleteness") {
    const list = Array.isArray(values) ? values : [];
    let knownSum = 0;
    let knownCount = 0;
    for (const value of list) {
        if (!isFiniteNumber(value)) continue;
        knownSum += value;
        knownCount += 1;
    }
    if (knownCount === 0) return null;

    const total = roundMoney(knownSum);
    if (total > 0) return total;

    const unitList = Array.isArray(units) ? units : null;
    if (!unitList) {
        return list.every((value) => value === 0) ? 0 : null;
    }

    if (unitList.length !== list.length) return null;

    const completenessItems = unitList.map((unit) =>
        readRevenueCompleteness(unit, completenessField)
    );
    const aggregatedCompleteness = aggregateLostRevenueCompleteness(completenessItems);
    if (aggregatedCompleteness && aggregatedCompleteness.complete !== true) {
        return null;
    }

    for (let i = 0; i < list.length; i += 1) {
        if (!isLostRevenueUnitComplete(unitList[i], list[i], completenessField)) return null;
    }
    return 0;
}

/**
 * Aggregate lost revenue across calculation units.
 *
 * @param {Array<number | null | undefined>} values
 * @param {unknown[]} [units]
 * @returns {number | null}
 */
export function aggregateLostRevenueValues(values, units) {
    return aggregateKrRevenueValues(values, units, COMPLETENESS_FIELD[METRIC_LOST_REVENUE]);
}

/**
 * @param {Array<number | null | undefined>} values
 * @param {unknown[]} [units]
 * @returns {number | null}
 */
export function aggregatePotentialRevenueValues(values, units) {
    return aggregateKrRevenueValues(values, units, COMPLETENESS_FIELD[METRIC_POTENTIAL_REVENUE]);
}

/**
 * @param {Array<number | null | undefined>} values
 * @param {unknown[]} [units]
 * @returns {number | null}
 */
export function aggregateActualRevenueValues(values, units) {
    return aggregateKrRevenueValues(values, units, COMPLETENESS_FIELD[METRIC_ACTUAL_REVENUE]);
}

/**
 * Sum available completeness counters. Missing units are skipped.
 *
 * @param {Array<LostRevenueCompleteness | null | undefined>} items
 * @returns {LostRevenueCompleteness | null}
 */
export function aggregateLostRevenueCompleteness(items) {
    const present = (items ?? []).filter(Boolean);
    if (present.length === 0) return null;

    /** @type {LostRevenueCompleteness} */
    const result = {
        knownSum: null,
        unassigned: 0,
        priced: 0,
        noMatch: 0,
        priceConflict: 0,
        invalidPrice: 0,
        krStatus: "ready",
        complete: true,
        status: "complete",
    };

    let knownSum = 0;
    let hasKnown = false;
    let sawPartialKr = false;
    let sawMissingKr = false;
    let sawPending = false;
    let sawError = false;
    let sawPartialPrices = false;

    for (const item of present) {
        result.unassigned += item.unassigned ?? 0;
        result.priced += item.priced ?? 0;
        result.noMatch += item.noMatch ?? 0;
        result.priceConflict += item.priceConflict ?? 0;
        result.invalidPrice += item.invalidPrice ?? 0;
        if (isFiniteNumber(item.knownSum)) {
            knownSum += item.knownSum;
            hasKnown = true;
        }
        if (item.krStatus === "partial" || item.status === "partial-kr") sawPartialKr = true;
        if (item.krStatus === "missing" || item.status === "missing-kr") sawMissingKr = true;
        if (item.krStatus === "pending" || item.status === "pending") sawPending = true;
        if (item.krStatus === "error" || item.status === "error") sawError = true;
        if (item.status === "partial-prices" || item.complete === false) sawPartialPrices = true;
        if (item.complete !== true) result.complete = false;
    }

    result.knownSum = hasKnown ? roundMoney(knownSum) : null;
    if (sawPending) {
        result.krStatus = "pending";
        result.status = "pending";
    } else if (sawError && !hasKnown && result.unassigned === 0) {
        result.krStatus = "error";
        result.status = "error";
    } else if (sawMissingKr && !hasKnown && result.priced === 0 && result.unassigned === 0) {
        result.krStatus = "missing";
        result.status = "missing-kr";
    } else if (sawPartialKr || sawMissingKr || sawError) {
        result.krStatus = "partial";
        result.status = "partial-kr";
        result.complete = false;
    } else if (sawPartialPrices || result.priced < result.unassigned) {
        result.status = "partial-prices";
        result.complete = false;
    }

    return result;
}
