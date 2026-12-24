import {
    collectServiceNameKeys,
    isMeasureMatchedToService,
} from "../../clinicalRecommendations/matchServices.js";
import {
    normalizeServiceCode,
    normalizeServiceName,
} from "../../clinicalRecommendations/normalizeText.js";

/**
 * Organization price-list index for lost-revenue lookup.
 * Matching of KR measures to catalog rows reuses exact KR ↔ service rules.
 * Catalogs are stored once per organization — never copied into visit cache records.
 */

const GLOBAL_KEY = "__easymedOrganizationPriceCatalogs__";

/**
 * @typedef {{
 *   id: string,
 *   code?: string | null,
 *   name?: string | null,
 *   originalName?: string | null,
 *   normalizedName?: string | null,
 *   newName?: string | null,
 *   displayName?: string | null,
 *   price?: number | string | null,
 * }} CatalogService
 *
 * @typedef {{
 *   organizationKey: string,
 *   fingerprint: string,
 *   services: CatalogService[],
 *   byCode: Map<string, CatalogService[]>,
 *   withoutCode: CatalogService[],
 *   byName: Map<string, CatalogService[]>,
 * }} OrganizationPriceIndex
 */

function getState() {
    const globalStore = /** @type {typeof globalThis & { [GLOBAL_KEY]?: Map<string, OrganizationPriceIndex> }} */ (
        globalThis
    );
    if (!globalStore[GLOBAL_KEY]) {
        globalStore[GLOBAL_KEY] = new Map();
    }
    return globalStore[GLOBAL_KEY];
}

const lookupCache = new Map();

function hashString(value) {
    let hash = 2166136261;
    const text = String(value ?? "");
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
}

/**
 * Stable fingerprint of an organization price list (ids, codes, names, prices).
 * @param {CatalogService[]} services
 * @returns {string}
 */
export function fingerprintPriceCatalog(services) {
    const parts = (services ?? [])
        .map((service) =>
            [
                service.id ?? "",
                service.code ?? "",
                service.name ?? "",
                service.originalName ?? "",
                service.normalizedName ?? "",
                service.newName ?? "",
                service.price == null ? "" : String(service.price),
            ].join("\u001f")
        )
        .sort();
    return `price:${parts.length}:${hashString(parts.join("\u001e"))}`;
}

/**
 * @param {CatalogService[]} services
 * @returns {Pick<OrganizationPriceIndex, "byCode" | "withoutCode" | "byName" | "services">}
 */
export function buildOrganizationPriceIndexMaps(services) {
    /** @type {Map<string, CatalogService[]>} */
    const byCode = new Map();
    /** @type {CatalogService[]} */
    const withoutCode = [];
    /** @type {Map<string, CatalogService[]>} */
    const byName = new Map();

    for (const service of services ?? []) {
        const code = normalizeServiceCode(service.code);
        if (code) {
            if (!byCode.has(code)) byCode.set(code, []);
            byCode.get(code).push(service);
        } else {
            withoutCode.push(service);
        }
        for (const key of collectServiceNameKeys(service)) {
            if (!byName.has(key)) byName.set(key, []);
            byName.get(key).push(service);
        }
    }

    return { services: services ?? [], byCode, withoutCode, byName };
}

/**
 * @param {string} organizationKey
 * @param {CatalogService[]} services
 * @param {string} [fingerprint]
 */
export function setOrganizationPriceCatalog(organizationKey, services, fingerprint) {
    const key = String(organizationKey || "").trim();
    if (!key) return;
    const maps = buildOrganizationPriceIndexMaps(services);
    const nextFingerprint = fingerprint || fingerprintPriceCatalog(maps.services);
    getState().set(key, {
        organizationKey: key,
        fingerprint: nextFingerprint,
        ...maps,
    });
    clearLookupCacheForOrganization(key);
}

/**
 * @param {string | null | undefined} organizationKey
 * @returns {OrganizationPriceIndex | null}
 */
export function getOrganizationPriceIndex(organizationKey) {
    const key = String(organizationKey || "").trim();
    if (!key) return null;
    return getState().get(key) ?? null;
}

/**
 * @param {string | null | undefined} organizationKey
 * @returns {string}
 */
export function getOrganizationPriceFingerprint(organizationKey) {
    return getOrganizationPriceIndex(organizationKey)?.fingerprint ?? "price:missing";
}

export function getCombinedPriceFingerprint() {
    const entries = Array.from(getState().values())
        .map((item) => `${item.organizationKey}:${item.fingerprint}`)
        .sort();
    return entries.join("|") || "price:none";
}

function clearLookupCacheForOrganization(organizationKey) {
    const prefix = `${organizationKey}|`;
    for (const cacheKey of lookupCache.keys()) {
        if (cacheKey.startsWith(prefix)) lookupCache.delete(cacheKey);
    }
}

export function clearOrganizationPriceCatalogsForTests() {
    getState().clear();
    lookupCache.clear();
}

/**
 * Candidate catalog rows for a KR measure using the researched exact index.
 * @param {{ title?: string | null, sCode?: string | null }} measure
 * @param {OrganizationPriceIndex} index
 * @returns {CatalogService[]}
 */
export function findCatalogMatches(measure, index) {
    const hits = [];
    const seen = new Set();
    const pushIfMatch = (service) => {
        if (!service?.id || seen.has(service.id)) return;
        if (!isMeasureMatchedToService(measure, service)) return;
        seen.add(service.id);
        hits.push(service);
    };

    const measureCode = normalizeServiceCode(measure?.sCode);
    if (measureCode) {
        for (const service of index.byCode.get(measureCode) ?? []) pushIfMatch(service);
        for (const service of index.withoutCode) pushIfMatch(service);
        return hits;
    }

    const measureName = normalizeServiceName(measure?.title);
    if (!measureName) return hits;
    for (const service of index.byName.get(measureName) ?? []) pushIfMatch(service);
    return hits;
}

export const PRICE_STATUS = {
    UNIQUE: "unique-price",
    SAME: "same-price-multiple",
    AMBIGUOUS: "ambiguous-price",
    NO_MATCH: "no-match",
    MISSING_PRICE: "missing-or-invalid-price",
    ZERO: "zero-price",
};

/**
 * @param {unknown} price
 * @returns {{ kind: "missing" | "invalid" | "zero" | "positive", value: number | null }}
 */
export function classifyCatalogPrice(price) {
    if (price == null || price === "") return { kind: "missing", value: null };
    const numeric =
        typeof price === "number"
            ? price
            : Number(String(price).replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(numeric) || numeric < 0) return { kind: "invalid", value: null };
    if (numeric === 0) return { kind: "zero", value: 0 };
    return { kind: "positive", value: numeric };
}

/**
 * Classify catalog price for one unassigned required measure.
 * Does not pick min / max / average when prices conflict.
 *
 * @param {{ title?: string | null, sCode?: string | null }} measure
 * @param {string | null | undefined} organizationKey
 * @returns {{
 *   status: string,
 *   price: number | null,
 *   matchCount: number,
 * }}
 */
export function lookupMeasureCatalogPrice(measure, organizationKey) {
    const index = getOrganizationPriceIndex(organizationKey);
    const fingerprint = index?.fingerprint ?? "price:missing";
    const cacheKey = [
        organizationKey || "",
        fingerprint,
        normalizeServiceCode(measure?.sCode),
        normalizeServiceName(measure?.title),
    ].join("|");

    if (lookupCache.has(cacheKey)) {
        return lookupCache.get(cacheKey);
    }

    if (!index) {
        const missing = { status: PRICE_STATUS.NO_MATCH, price: null, matchCount: 0 };
        lookupCache.set(cacheKey, missing);
        return missing;
    }

    const hits = findCatalogMatches(
        { title: measure?.title ?? "", sCode: measure?.sCode ?? null },
        index
    );

    let status = PRICE_STATUS.NO_MATCH;
    let price = null;

    if (hits.length === 0) {
        status = PRICE_STATUS.NO_MATCH;
    } else {
        const kinds = hits.map((item) => classifyCatalogPrice(item.price));
        const hasMissing = kinds.some((item) => item.kind === "missing" || item.kind === "invalid");
        const numeric = kinds.filter((item) => item.kind === "positive" || item.kind === "zero");
        const uniqueNumeric = [...new Set(numeric.map((item) => item.value))];

        if (hasMissing) {
            status = PRICE_STATUS.MISSING_PRICE;
        } else if (uniqueNumeric.length > 1) {
            status = PRICE_STATUS.AMBIGUOUS;
        } else if (uniqueNumeric.length === 1 && uniqueNumeric[0] === 0) {
            status = PRICE_STATUS.ZERO;
            price = 0;
        } else if (hits.length === 1) {
            status = PRICE_STATUS.UNIQUE;
            price = uniqueNumeric[0];
        } else {
            status = PRICE_STATUS.SAME;
            price = uniqueNumeric[0];
        }
    }

    const result = { status, price, matchCount: hits.length };
    lookupCache.set(cacheKey, result);
    return result;
}

export function isKnownCatalogPriceStatus(status) {
    return (
        status === PRICE_STATUS.UNIQUE ||
        status === PRICE_STATUS.SAME ||
        status === PRICE_STATUS.ZERO
    );
}
