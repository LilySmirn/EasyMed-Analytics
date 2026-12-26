import {
    isKnownCatalogPriceStatus,
    lookupMeasureCatalogPrice,
    PRICE_STATUS,
} from "../finance/organizationPriceCatalog.js";

/**
 * Lost revenue of unassigned required KR measures, priced from the clinic catalog.
 *
 * Assigned required measures never contribute. Unknown prices are not treated as zero.
 * A calculated 0 means either no unassigned required measures, or every known price is 0.
 */

export const METRIC_LOST_REVENUE = "lostRevenue";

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
 */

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

/**
 * Price already-deduplicated required measures. Does not rematch visit assignments.
 *
 * @param {Array<{ section?: string, matchedVisitServiceId?: string | null, title?: string | null, sCode?: string | null }>} measures
 * @param {string | null | undefined} organizationKey
 * @param {{ processStatus?: string | null, krPartial?: boolean }} [options]
 * @returns {{ value: number | null, completeness: LostRevenueCompleteness }}
 */
export function computeLostRevenueFromMeasures(measures, organizationKey, options = {}) {
    const processStatus = options.processStatus ?? "ok";
    const krPartial = Boolean(options.krPartial) || processStatus === "partial";

    if (
        processStatus === "pending" ||
        processStatus === "missing-kr" ||
        processStatus === "error" ||
        processStatus === "empty"
    ) {
        return {
            value: null,
            completeness: emptyLostRevenueCompleteness(processStatus),
        };
    }

    let unassigned = 0;
    let priced = 0;
    let noMatch = 0;
    let priceConflict = 0;
    let invalidPrice = 0;
    let knownSum = 0;

    for (const measure of measures ?? []) {
        if (!measure || measure.section !== "required-diagnostics") continue;
        if (measure.matchedVisitServiceId) continue;

        unassigned += 1;
        const lookup = lookupMeasureCatalogPrice(measure, organizationKey);
        if (isKnownCatalogPriceStatus(lookup.status) && isFiniteNumber(lookup.price)) {
            priced += 1;
            knownSum += lookup.price;
            continue;
        }
        if (lookup.status === PRICE_STATUS.AMBIGUOUS) priceConflict += 1;
        else if (lookup.status === PRICE_STATUS.MISSING_PRICE) invalidPrice += 1;
        else noMatch += 1;
    }

    const unknown = unassigned - priced;
    const pricesComplete = unknown === 0;
    const complete = pricesComplete && !krPartial;
    const completenessStatus = krPartial
        ? "partial-kr"
        : pricesComplete
          ? "complete"
          : "partial-prices";

    /** @type {number | null} */
    let value = null;
    if (unassigned === 0) {
        value = 0;
    } else if (priced > 0) {
        value = roundMoney(knownSum);
    } else {
        value = null;
    }

    return {
        value,
        completeness: {
            knownSum: priced > 0 || unassigned === 0 ? roundMoney(knownSum) : null,
            unassigned,
            priced,
            noMatch,
            priceConflict,
            invalidPrice,
            krStatus: krPartial ? "partial" : "ready",
            complete,
            status: completenessStatus,
        },
    };
}

/**
 * Attach lost-revenue metric + completeness to a processed visit×MKB or visit unit.
 *
 * @param {Record<string, unknown>} unit
 * @param {string | null | undefined} organizationKey
 * @param {{ krPartial?: boolean }} [options]
 */
export function attachLostRevenue(unit, organizationKey, options = {}) {
    if (!unit || typeof unit !== "object") return unit;
    const processStatus = typeof unit.status === "string" ? unit.status : "ok";
    const computed = computeLostRevenueFromMeasures(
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
    unit.metrics[METRIC_LOST_REVENUE] = computed.value;
    unit.lostRevenueCompleteness = computed.completeness;
    return unit;
}

/**
 * Individual lost revenue for aggregation units, including compact stubs.
 *
 * @param {unknown} unit
 * @returns {number | null}
 */
export function computeLostRevenueIndividual(unit) {
    if (!unit || typeof unit !== "object") return null;
    const record = /** @type {Record<string, unknown>} */ (unit);
    const metrics = record.metrics;
    if (metrics && typeof metrics === "object" && METRIC_LOST_REVENUE in metrics) {
        const stored = /** @type {Record<string, unknown>} */ (metrics)[METRIC_LOST_REVENUE];
        return isFiniteNumber(stored) ? stored : null;
    }

    const status = typeof record.status === "string" ? record.status : null;
    if (status && status !== "ok" && status !== "partial") return null;
    if (!Array.isArray(record.measures) || record.measures.length === 0) {
        if (status === "ok" || status === "partial") {
            const organizationKey =
                record.organizationKey ||
                (record.source && typeof record.source === "object"
                    ? /** @type {{ organizationKey?: string | null }} */ (record.source)
                          .organizationKey
                    : null) ||
                (record.visit && typeof record.visit === "object"
                    ? /** @type {{ organizationKey?: string | null }} */ (record.visit)
                          .organizationKey
                    : null);
            return computeLostRevenueFromMeasures([], organizationKey, {
                processStatus: status,
                krPartial: status === "partial",
            }).value;
        }
        return null;
    }

    const organizationKey =
        record.organizationKey ||
        (record.source && typeof record.source === "object"
            ? /** @type {{ organizationKey?: string | null }} */ (record.source).organizationKey
            : null) ||
        (record.visit && typeof record.visit === "object"
            ? /** @type {{ organizationKey?: string | null }} */ (record.visit).organizationKey
            : null);

    return computeLostRevenueFromMeasures(record.measures, organizationKey, {
        processStatus: status ?? "ok",
        krPartial: status === "partial",
    }).value;
}

/**
 * @param {unknown} unit
 * @returns {LostRevenueCompleteness | null}
 */
function readLostRevenueCompleteness(unit) {
    if (!unit || typeof unit !== "object") return null;
    const completeness = /** @type {{ lostRevenueCompleteness?: unknown }} */ (unit)
        .lostRevenueCompleteness;
    if (!completeness || typeof completeness !== "object") return null;
    return /** @type {LostRevenueCompleteness} */ (completeness);
}

/**
 * A unit is a finished lost-revenue calculation only when KR is available
 * and every unassigned required measure has a known price.
 * Numeric 0 with incomplete coverage is not treated as a reliable zero.
 *
 * @param {unknown} unit
 * @param {number | null | undefined} value
 * @returns {boolean}
 */
function isLostRevenueUnitComplete(unit, value) {
    if (!isFiniteNumber(value)) return false;

    const completeness = readLostRevenueCompleteness(unit);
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
 * Aggregate lost revenue across calculation units.
 *
 * Known positive amounts stay visible even when coverage is incomplete.
 * A zero total is returned only when every unit is a complete calculation.
 * Unknown cost, unavailable KR, or an incomplete numeric 0 yields null.
 * No calculated values yields null. Pending / loading status is unchanged
 * by this aggregator and remains the caller's coverage status.
 *
 * @param {Array<number | null | undefined>} values
 * @param {unknown[]} [units]
 * @returns {number | null}
 */
export function aggregateLostRevenueValues(values, units) {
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

    const completenessItems = unitList.map((unit) => readLostRevenueCompleteness(unit));
    const aggregatedCompleteness = aggregateLostRevenueCompleteness(completenessItems);
    if (aggregatedCompleteness && aggregatedCompleteness.complete !== true) {
        return null;
    }

    for (let i = 0; i < list.length; i += 1) {
        if (!isLostRevenueUnitComplete(unitList[i], list[i])) return null;
    }
    return 0;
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
