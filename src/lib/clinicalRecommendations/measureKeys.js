import {
    normalizeServiceCode,
    normalizeServiceName,
    smnnCodesFingerprint,
} from "./normalizeText.js";

/**
 * @param {{ categoryId?: string | null }} measure
 * @returns {boolean}
 */
export function isMedicationMeasure(measure) {
    return measure.categoryId === "medications";
}

/**
 * Non-empty SMNN fingerprints present among variants.
 * @param {Array<{ smnnCodes?: string[] | null }>} variants
 * @returns {string[]}
 */
export function collectNonEmptySmnnFingerprints(variants) {
    const fingerprints = new Set();
    for (const variant of variants) {
        const fingerprint = smnnCodesFingerprint(variant.smnnCodes);
        if (fingerprint) fingerprints.add(fingerprint);
    }
    return Array.from(fingerprints);
}

/**
 * Two medication SMNN sets are compatible when:
 * - either side is empty, or
 * - both non-empty fingerprints are equal.
 * Differing non-empty sets are not equivalent without explicit confirmation.
 *
 * @param {string[] | null | undefined} left
 * @param {string[] | null | undefined} right
 */
export function areSmnnSetsCompatible(left, right) {
    const leftKey = smnnCodesFingerprint(left);
    const rightKey = smnnCodesFingerprint(right);
    if (!leftKey || !rightKey) return true;
    return leftKey === rightKey;
}

/**
 * Whether a medication measure can join an aggregated group of medication variants.
 * @param {Array<{ smnnCodes?: string[] | null }>} existingVariants
 * @param {{ smnnCodes?: string[] | null }} measure
 */
export function canMergeMedicationIntoGroup(existingVariants, measure) {
    const incoming = smnnCodesFingerprint(measure.smnnCodes);
    const existing = collectNonEmptySmnnFingerprints(existingVariants);
    if (!incoming) return true;
    if (existing.length === 0) return true;
    return existing.length === 1 && existing[0] === incoming;
}

/**
 * Aggregated table-row identity.
 * - Services: normalized S_CODE, else normalized title (kind=service).
 * - Medications: MNN + medication kind; SMNN compatibility checked at merge time.
 * Medications and non-medications with the same title never share a key.
 *
 * @param {{
 *   title: string,
 *   sCode?: string | null,
 *   categoryId?: string | null,
 *   smnnCodes?: string[] | null,
 * }} measure
 * @returns {string}
 */
export function aggregateRowKey(measure) {
    if (isMedicationMeasure(measure)) {
        const name = normalizeServiceName(measure.title) || "medication";
        return `med:name:${name}`;
    }

    const code = normalizeServiceCode(measure.sCode);
    if (code) return `service:code:${code}`;
    return `service:name:${normalizeServiceName(measure.title) || "service"}`;
}

/**
 * Match-unit identity for scoring (unique matches / measureCount).
 * Multiple source variants of the same logical measure share one unit.
 * Medications are keyed by MNN (and incompatible non-empty SMNN sets stay distinct
 * only at aggregation time; for scoring, empty+filled same MNN count as one unit).
 *
 * @param {{
 *   title: string,
 *   sCode?: string | null,
 *   categoryId?: string | null,
 *   smnnCodes?: string[] | null,
 * }} measure
 * @returns {string}
 */
export function matchUnitKey(measure) {
    if (isMedicationMeasure(measure)) {
        const name = normalizeServiceName(measure.title) || "medication";
        return `med:name:${name}`;
    }

    const code = normalizeServiceCode(measure.sCode);
    if (code) return `service:code:${code}`;
    return `service:name:${normalizeServiceName(measure.title) || "service"}`;
}

/**
 * @deprecated Prefer aggregateRowKey. Kept for older call sites/tests.
 * @param {{ sCode?: string | null, title: string, categoryId?: string | null }} measure
 */
export function measureIdentityKey(measure) {
    return aggregateRowKey(measure);
}
