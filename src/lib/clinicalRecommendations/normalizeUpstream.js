import {
    appointmentMatchesVisit,
    classifyUpstreamAppointment,
} from "./classifyMeasure.js";
import {
    asTrimmedString,
    normalizeMkbCode,
    normalizeSmnnCodes,
} from "./normalizeText.js";

/**
 * @param {unknown} value
 * @param {string} [fallback]
 */
function getString(value, fallback = "—") {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/**
 * @param {unknown} value
 */
function getStringOrEmpty(value) {
    return typeof value === "string" && value.trim() ? value.trim() : "";
}

/**
 * @param {unknown} value
 */
function getBoolean(value) {
    return value === true || value === 1 || value === "1" || value === "true";
}

/**
 * @param {unknown} value
 */
function toNumber(value) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * @param {string} value
 * @param {string} fallback
 */
export function slugify(value, fallback) {
    const slug = value
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, "-")
        .replace(/^-+|-+$/g, "");
    return slug || fallback;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function getMkbCodes(value) {
    if (!Array.isArray(value)) return [];
    return value.filter((item) => typeof item === "string" && item.trim().length > 0);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isRecord(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/**
 * @param {unknown} branch
 */
function getStandards(branch) {
    if (!isRecord(branch) || !Array.isArray(branch.standards)) {
        return [];
    }
    return branch.standards;
}

/**
 * @param {Record<string, unknown> | null | undefined} pers
 */
function getEvidenceCode(pers) {
    if (!pers || typeof pers !== "object") return "";
    const recommendationLevel = getStringOrEmpty(pers["уур"]);
    const evidenceLevel = getStringOrEmpty(pers["удд"]);
    return recommendationLevel || evidenceLevel
        ? `${recommendationLevel}${evidenceLevel}`
        : "";
}

/**
 * @param {Record<string, unknown>} appointment
 * @param {number} index
 * @param {"examination" | "treatment"} source
 */
function normalizeMeasure(appointment, index, source) {
    const title = getString(appointment.name, "Назначение");
    const crDbId = getStringOrEmpty(appointment.cr_db_id) || null;
    const classification = classifyUpstreamAppointment(appointment, source);
    const sCode = getStringOrEmpty(appointment.S_CODE) || null;
    const smnnCodes = normalizeSmnnCodes(appointment.SMNN_CODE);
    const stageValue = toNumber(appointment.stage);
    const stage = stageValue === 1 || stageValue === 2 ? stageValue : null;
    const categoryName = getStringOrEmpty(appointment.category_name) || null;
    const appointmentType = getStringOrEmpty(appointment.type) || null;
    const ageLabel = getStringOrEmpty(appointment.age) || null;
    const groupId =
        appointment.group_id == null || appointment.group_id === ""
            ? null
            : String(appointment.group_id);

    return {
        id: `${source}-${index}-${slugify(crDbId ?? "", "cr")}-${slugify(title, "item")}`,
        title,
        sCode,
        smnnCodes,
        evidenceCode: getEvidenceCode(
            /** @type {Record<string, unknown> | null} */ (appointment.pers ?? null)
        ),
        categoryId: classification.categoryId,
        categoryTitle: classification.categoryTitle,
        isRequired: classification.isRequired,
        source,
        crDbId,
        stage,
        isStationary: toNumber(appointment.is_stationary) === 1,
        comment: getStringOrEmpty(appointment.comment),
        plan: getStringOrEmpty(appointment.plan),
        duration: getStringOrEmpty(appointment.duration),
        categoryName,
        appointmentType,
        ageLabel,
        groupId,
        isOfflabel: getBoolean(appointment.is_offlabel),
    };
}

/**
 * @param {Record<string, unknown>} standard
 * @param {"primary" | "repeat" | "inpatient"} visit
 */
function collectMeasuresForVisit(standard, visit) {
    const sourceItems = [
        ...(Array.isArray(standard.examinations) ? standard.examinations : []).map(
            (item, index) => ({
                item,
                source: /** @type {"examination"} */ ("examination"),
                index,
            })
        ),
        ...(Array.isArray(standard.treatments) ? standard.treatments : []).map(
            (item, index) => ({
                item,
                source: /** @type {"treatment"} */ ("treatment"),
                index,
            })
        ),
    ].filter(({ item, source }) =>
        appointmentMatchesVisit(
            /** @type {Record<string, unknown>} */ (item),
            visit,
            source
        )
    );

    return sourceItems.map(({ item, source, index }) =>
        normalizeMeasure(/** @type {Record<string, unknown>} */ (item), index, source)
    );
}

/**
 * Expand upstream get-mkb.php payload into separate candidates per age × visit.
 * Candidates are kept separate (not merged). Source measures are not collapsed here.
 *
 * @param {unknown} upstream
 * @param {string} mkbCode
 * @returns {import("./types.ts").ClinicalRecommendationCandidate[]}
 */
export function normalizeUpstreamRecommendations(upstream, mkbCode) {
    const normalizedCode = normalizeMkbCode(mkbCode);
    if (!isRecord(upstream)) return [];

    /** @type {Array<{ age: "adult" | "child", branch: unknown }>} */
    const branches = [
        { age: "adult", branch: upstream.grownup },
        { age: "child", branch: upstream.child },
    ];

    /** @type {import("./types.ts").ClinicalVisitType[]} */
    const visitTypes = ["primary", "repeat", "inpatient"];
    /** @type {import("./types.ts").ClinicalRecommendationCandidate[]} */
    const candidates = [];
    const seen = new Set();

    for (const { age, branch } of branches) {
        const standards = getStandards(branch);

        for (const standard of standards) {
            if (!isRecord(standard)) continue;

            for (const visitType of visitTypes) {
                const measures = collectMeasuresForVisit(standard, visitType);
                if (measures.length === 0) continue;

                const id = getString(standard.cr_m_id, "");
                const title = getString(standard.name, "Клиническая рекомендация");
                const dedupeKey = `${id}:${title}:${age}:${visitType}`.toLowerCase();
                if (seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);

                candidates.push({
                    id,
                    title,
                    mkbCode: normalizedCode,
                    ageCategory: age,
                    visitType,
                    status: getString(standard.status),
                    source: getString(standard.cr_source),
                    mkbCodes: getMkbCodes(standard.mkb_codes),
                    dateApprovement: getString(standard.date_approvement, "—"),
                    dateReview: getString(standard.date_review, "—"),
                    measures,
                });
            }
        }
    }

    return candidates;
}

/**
 * @param {unknown} value
 */
export function isValidMkbCodeParam(value) {
    const code = asTrimmedString(value);
    return code.length > 0;
}

export { normalizeSmnnCodes };
