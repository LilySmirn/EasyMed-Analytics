import {
    formatDisplayNumber,
    formatDisplayPercent,
} from "../formulas/formatDisplayPercent.js";
import { LOST_REVENUE_HINT } from "../formulas/lostRevenue.js";

const POTENTIAL_REVENUE_HINT =
    "Стоимость всех обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены";
const ACTUAL_REVENUE_HINT =
    "Стоимость назначенных обязательных мероприятий КР, рассчитанная по известным ценам прайса клиники. Мероприятия без однозначно определённой стоимости не включены";

/**
 * @param {string} [subject]
 * @returns {string}
 */
function moneyMetricHint(subject) {
    if (subject === "Потенциальная выручка") return POTENTIAL_REVENUE_HINT;
    if (subject === "Выручка" || subject === "Фактическая выручка") return ACTUAL_REVENUE_HINT;
    return LOST_REVENUE_HINT;
}

/** @typedef {"ok"|"pending"|"partial"|"missing-kr"|"error"|"empty"|null|undefined} AnalyticalDisplayStatus */

/**
 * @typedef {{
 *   ready: number,
 *   total: number,
 *   missingKr?: number,
 *   error?: number,
 *   pending?: number,
 *   fallback?: number,
 *   calculated?: number,
 *   incomplete?: number,
 *   grain?: "visit"|"visit-mkb",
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
 * Successful calculations for a metric. `ready` includes missing-kr and error,
 * so it must not be used as the completeness numerator.
 *
 * @param {AnalyticalDisplayCoverage|null|undefined} coverage
 * @returns {number|null}
 */
export function calculatedCoverageCount(coverage) {
    if (!coverage) return null;
    if (Number.isFinite(coverage.calculated)) return coverage.calculated;
    if (!Number.isFinite(coverage.ready)) return null;
    const missingKr = Number.isFinite(coverage.missingKr) ? coverage.missingKr : 0;
    const error = Number.isFinite(coverage.error) ? coverage.error : 0;
    const incomplete = Number.isFinite(coverage.incomplete) ? coverage.incomplete : 0;
    return Math.max(0, coverage.ready - missingKr - error - incomplete);
}

/**
 * @param {AnalyticalDisplayCoverage|null|undefined} coverage
 * @returns {boolean}
 */
export function isCoverageIncomplete(coverage) {
    if (!coverage || !Number.isFinite(coverage.total)) return false;
    const pending = Number.isFinite(coverage.pending) ? coverage.pending : 0;
    if (pending > 0) return false;
    const calculated = calculatedCoverageCount(coverage);
    if (calculated == null) return false;
    return calculated < coverage.total;
}

function pluralRu(count, one, few, many) {
    const n = Math.abs(Number(count) || 0) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 === 1) return one;
    if (n1 >= 2 && n1 <= 4) return few;
    return many;
}

function unitNoun(coverage, count) {
    if (coverage?.grain === "visit-mkb") {
        return `${pluralRu(count, "пары", "пар", "пар")} приём × МКБ`;
    }
    return pluralRu(count, "приёма", "приёмов", "приёмов");
}

/**
 * @param {AnalyticalDisplayCoverage|null|undefined} coverage
 * @param {"oukr"|"percent"} metric
 * @param {string} [subject]
 * @returns {string}
 */
function coverageHint(coverage, metric, subject) {
    const calculated = calculatedCoverageCount(coverage);
    const parts = [];
    const totalNoun = unitNoun(coverage, coverage?.total);

    if (coverage && calculated != null && Number.isFinite(coverage.total)) {
        if (subject) {
            parts.push(
                `Показатель «${subject}» рассчитан для ${calculated} из ${coverage.total} ${totalNoun}.`
            );
        } else if (metric === "oukr") {
            parts.push(`ОУКР рассчитан для ${calculated} из ${coverage.total} ${totalNoun}.`);
        } else {
            parts.push(`Показатель рассчитан для ${calculated} из ${coverage.total} ${totalNoun}.`);
        }
    } else if (subject) {
        parts.push(`Частичный расчёт: ${subject}.`);
    } else {
        parts.push(
            metric === "oukr"
                ? "Частичный расчёт ОУКР."
                : "Частичный расчёт средней назначаемости ОУКР."
        );
    }

    const missingKr = coverage && Number.isFinite(coverage.missingKr) ? coverage.missingKr : 0;
    const error = coverage && Number.isFinite(coverage.error) ? coverage.error : 0;
    const incomplete = coverage && Number.isFinite(coverage.incomplete) ? coverage.incomplete : 0;
    const pending = coverage && Number.isFinite(coverage.pending) ? coverage.pending : 0;

    if (missingKr > 0) {
        parts.push(
            `Для ${missingKr} ${unitNoun(coverage, missingKr)} клинические рекомендации недоступны.`
        );
    }
    if (error > 0) {
        parts.push(
            `Для ${error} ${unitNoun(coverage, error)} ошибки загрузки клинических рекомендаций.`
        );
    }
    if (incomplete > 0) {
        parts.push(`Для ${incomplete} ${unitNoun(coverage, incomplete)} покрытие диагнозов неполное.`);
    }
    if (pending > 0) {
        parts.push(`Для ${pending} ${unitNoun(coverage, pending)} расчёт ещё не завершён.`);
    }

    return parts.join(" ");
}

/**
 * Unified display rules for connected OUKR / assignability cells.
 *
 * @param {{
 *   value: number|null|undefined,
 *   status?: AnalyticalDisplayStatus,
 *   coverage?: AnalyticalDisplayCoverage|null,
 *   kind: "count"|"percent"|"money",
 *   pendingLabel?: string,
 *   subject?: string,
 * }} input
 * @returns {AnalyticalDisplayResult}
 */
export function formatAnalyticalMetricDisplay(input) {
    const coverage = input.coverage ?? null;
    let status = normalizeAnalyticalDisplayStatus(input.status);
    if (status === "ok" && isCoverageIncomplete(coverage)) {
        status = "partial";
    }
    const metric = input.kind === "percent" ? "percent" : input.kind === "money" ? "money" : "oukr";
    const value = input.value;
    const hasValue = value != null && Number.isFinite(value);

    // Pending: never substitute with a dash. Keep an already calculated value visible.
    if ((status === "pending" || status == null) && !hasValue) {
        return {
            text: "…",
            title:
                input.pendingLabel ??
                (input.subject
                    ? `Расчёт: ${input.subject}…`
                    : metric === "oukr"
                      ? "Расчёт ОУКР…"
                      : metric === "money"
                        ? "Расчёт потерянной выручки…"
                        : "Расчёт средней назначаемости ОУКР…"),
            pending: true,
        };
    }

    if (status === "missing-kr") {
        return {
            text: MISSING,
            title: coverage
                ? coverageHint(coverage, metric, input.subject)
                : "Клинические рекомендации отсутствуют",
        };
    }

    if (status === "error") {
        return {
            text: MISSING,
            title: coverage
                ? coverageHint(coverage, metric, input.subject)
                : "Ошибка загрузки клинических рекомендаций",
        };
    }

    if (status === "partial") {
        const hint = [input.kind === "money" ? moneyMetricHint(input.subject) : null, coverageHint(coverage, metric, input.subject)]
            .filter(Boolean)
            .join(" ");
        if (!hasValue) {
            return {
                text: MISSING,
                title: hint,
            };
        }
        const formatted = formatMetricValue(value, input.kind);
        return {
            text: formatted,
            title: hint,
        };
    }

    // ready / ok / explicit status with value
    if (!hasValue) {
        return {
            text: MISSING,
            title: "Показатель неприменим: недостаточно исходных значений для расчёта",
        };
    }

    if (input.kind === "percent") {
        return { text: formatDisplayPercent(value) };
    }

    const fallbackHint =
        coverage && coverage.fallback > 0 ? `fallback: ${coverage.fallback}` : undefined;
    return {
        text: formatMetricValue(value, input.kind),
        title: input.kind === "money" ? moneyMetricHint(input.subject) : fallbackHint,
    };
}

function formatMetricValue(value, kind) {
    if (kind === "percent") return formatDisplayPercent(value);
    if (kind === "money") return formatMoneyDisplay(value);
    return formatDisplayNumber(value);
}

function formatMoneyDisplay(value) {
    if (!Number.isFinite(value)) return "—";
    const rounded = Math.round(value);
    const formatted = Math.abs(rounded)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return `${rounded < 0 ? "-" : ""}${formatted} ₽`;
}
