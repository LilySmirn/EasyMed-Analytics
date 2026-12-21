import {
    formatDisplayNumber,
    formatDisplayPercent,
} from "../formulas/formatDisplayPercent.js";

/** @typedef {"ok"|"pending"|"partial"|"missing-kr"|"error"|"empty"|null|undefined} AnalyticalDisplayStatus */

/**
 * @typedef {{
 *   ready: number,
 *   total: number,
 *   missingKr?: number,
 *   error?: number,
 *   pending?: number,
 *   fallback?: number,
 * }} AnalyticalDisplayCoverage
 */

/**
 * @typedef {{
 *   text: string,
 *   title?: string,
 *   pending?: boolean,
 * }} AnalyticalDisplayResult
 */

const MISSING = "—";

/**
 * Normalize group/process statuses for UI cells.
 * @param {AnalyticalDisplayStatus} status
 * @returns {"ok"|"pending"|"partial"|"missing-kr"|"error"|null}
 */
export function normalizeAnalyticalDisplayStatus(status) {
    if (
        status === "ok" ||
        status === "pending" ||
        status === "partial" ||
        status === "missing-kr" ||
        status === "error"
    ) {
        return status;
    }
    if (status === "empty") return "missing-kr";
    return null;
}

/**
 * @param {AnalyticalDisplayCoverage|null|undefined} coverage
 * @param {"oukr"|"percent"} metric
 * @returns {string}
 */
function coverageHint(coverage, metric) {
    if (coverage && Number.isFinite(coverage.ready) && Number.isFinite(coverage.total)) {
        const noun = metric === "oukr" ? "ОУКР" : "Показатель";
        return `${noun} рассчитан для ${coverage.ready} из ${coverage.total} приёмов`;
    }
    return metric === "oukr"
        ? "Частичный расчёт ОУКР"
        : "Частичный расчёт средней назначаемости ОУКР";
}

/**
 * Unified display rules for connected OUKR / assignability cells.
 *
 * @param {{
 *   value: number|null|undefined,
 *   status?: AnalyticalDisplayStatus,
 *   coverage?: AnalyticalDisplayCoverage|null,
 *   kind: "count"|"percent",
 *   pendingLabel?: string,
 * }} input
 * @returns {AnalyticalDisplayResult}
 */
export function formatAnalyticalMetricDisplay(input) {
    const status = normalizeAnalyticalDisplayStatus(input.status);
    const coverage = input.coverage ?? null;
    const metric = input.kind === "percent" ? "percent" : "oukr";
    const value = input.value;
    const hasValue = value != null && Number.isFinite(value);

    // Pending: never substitute with a dash. Keep an already calculated value visible.
    if ((status === "pending" || status == null) && !hasValue) {
        return {
            text: "…",
            title: input.pendingLabel ?? (metric === "oukr" ? "Расчёт ОУКР…" : "Расчёт средней назначаемости ОУКР…"),
            pending: true,
        };
    }

    if (status === "missing-kr") {
        return {
            text: MISSING,
            title: "Клинические рекомендации отсутствуют",
        };
    }

    if (status === "error") {
        return {
            text: MISSING,
            title: "Ошибка загрузки клинических рекомендаций",
        };
    }

    if (status === "partial") {
        const hint = coverageHint(coverage, metric);
        if (!hasValue) {
            return {
                text: `${MISSING}*`,
                title: hint,
            };
        }
        const formatted =
            input.kind === "percent" ? formatDisplayPercent(value) : formatDisplayNumber(value);
        return {
            text: `${formatted}*`,
            title: hint,
        };
    }

    // ready / ok / explicit status with value
    if (!hasValue) {
        return { text: MISSING };
    }

    if (input.kind === "percent") {
        return { text: formatDisplayPercent(value) };
    }

    const fallbackHint =
        coverage && coverage.fallback > 0 ? ` · fallback: ${coverage.fallback}` : "";
    return {
        text: formatDisplayNumber(value),
        title: coverage
            ? `Готово: ${coverage.ready}/${coverage.total}${fallbackHint}`
            : undefined,
    };
}
