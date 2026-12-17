const GENERIC_CATEGORY_TITLES = new Set([
    "Диагностика обязательная",
    "Диагностика по показаниям",
    "Лечение",
]);

/**
 * Compact condition blocks for one appointment-table row.
 * Identical visible conditions collapse into one block; source variants stay on it.
 * Internal ids are kept on the variants and are not part of the visible lines.
 *
 * @param {Array<import("./types.ts").MeasureVariant> | null | undefined} variants
 * @returns {{
 *   blocks: Array<{ lines: Array<{ label: string, text: string }>, variants: import("./types.ts").MeasureVariant[] }>,
 *   label: string | null,
 * }}
 */
export function buildConditionView(variants) {
    const list = Array.isArray(variants) ? variants : [];
    const diagnoses = new Set(list.map((variant) => text(variant.mkbCode)).filter(Boolean));
    const recommendations = new Set(
        list
            .map((variant) => text(variant.recommendationId) || text(variant.recommendationTitle))
            .filter(Boolean)
    );
    const context = {
        showDiagnosis: diagnoses.size > 1,
        showRecommendation: recommendations.size > 1,
    };

    /** @type {Map<string, { lines: Array<{ label: string, text: string }>, variants: import("./types.ts").MeasureVariant[] }>} */
    const groups = new Map();

    for (const variant of list) {
        const lines = visibleLines(variant, context);
        if (lines.length === 0) continue;
        const signature = lines.map((line) => `${line.label}\u0000${line.text}`).join("\u0001");
        const existing = groups.get(signature);
        if (existing) {
            existing.variants.push(variant);
            continue;
        }
        groups.set(signature, { lines, variants: [variant] });
    }

    const blocks = [...groups.values()];
    return {
        blocks,
        label: labelFor(blocks.length),
    };
}

/**
 * @param {number} count
 * @returns {string | null}
 */
function labelFor(count) {
    if (count <= 0) return null;
    if (count === 1) return "Условия";
    return `${count} условий`;
}

/**
 * @param {import("./types.ts").MeasureVariant} variant
 * @param {{ showDiagnosis: boolean, showRecommendation: boolean }} context
 */
function visibleLines(variant, context) {
    /** @type {Array<{ label: string, text: string }>} */
    const lines = [];
    const comment = text(variant.comment);
    const plan = text(variant.plan);
    const duration = text(variant.duration);
    const subsection = subsectionOf(variant);
    const evidence = text(variant.evidenceCode);

    if (comment) lines.push({ label: "Условие назначения", text: comment });
    if (plan) lines.push({ label: "План, схема и дозировка", text: plan });
    if (duration) lines.push({ label: "Длительность", text: duration });
    if (subsection) lines.push({ label: "Подраздел", text: subsection });
    if (evidence) lines.push({ label: "Уровень доказательности", text: evidence });
    if (context.showDiagnosis && text(variant.mkbCode)) {
        lines.push({ label: "Диагноз", text: text(variant.mkbCode) });
    }
    if (context.showRecommendation && text(variant.recommendationTitle)) {
        lines.push({
            label: "Клиническая рекомендация",
            text: text(variant.recommendationTitle),
        });
    }
    return lines;
}

/**
 * @param {{ categoryName?: string | null, categoryTitle?: string | null }} variant
 */
function subsectionOf(variant) {
    const categoryName = text(variant.categoryName);
    if (categoryName) return categoryName;
    const categoryTitle = text(variant.categoryTitle);
    if (!categoryTitle || GENERIC_CATEGORY_TITLES.has(categoryTitle)) return "";
    return categoryTitle;
}

/**
 * @param {unknown} value
 */
function text(value) {
    return typeof value === "string" ? value.trim() : "";
}
