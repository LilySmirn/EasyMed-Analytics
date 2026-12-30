import type { MetricCardConfig } from "@/app/metric-config/metricCardConfig";
import type { MetricCardData, Metric, MetricFilterData } from "@/app/types/MetricTypes";
import { MISSING_DATA_HINT, MISSING_DATA_LABEL } from "@/lib/excelDataset/types";
import { formatMoney } from "@/lib/excelDataset/format";
import { formatDisplayNumber } from "@/lib/analytics/formulas/formatDisplayPercent.js";
import type { HomeLflMetric } from "@/lib/dataGateway";
import { formatLflPercentLabel, roundLflPercent } from "@/utils/formatLflPercent";
import { formatAnalyticalMetricDisplay } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";
import type {
    AnalyticalDisplayCoverage,
    AnalyticalDisplayStatus,
} from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

function formatCount(value: number): string {
    return Math.round(value)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatAverageCheck(value: number | null): string {
    if (value == null || !Number.isFinite(value)) {
        return MISSING_DATA_LABEL;
    }

    return formatMoney(value) ?? MISSING_DATA_LABEL;
}

function formatIsoRu(iso: string | null | undefined): string {
    if (!iso) return MISSING_DATA_LABEL;
    const [year, month, day] = iso.split("-");
    if (!year || !month || !day) return iso;
    return `${day}.${month}.${year}`;
}

function formatPeriodRu(period: { from: string; to: string } | null | undefined): string {
    if (!period) return MISSING_DATA_LABEL;
    return `${formatIsoRu(period.from)}–${formatIsoRu(period.to)}`;
}

function formatMetricValueForHint(title: string, value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
        return MISSING_DATA_LABEL;
    }

    switch (title) {
        case "Приёмы":
        case "Повторные приёмы":
            return formatCount(value);
        case "Ср.чек приема":
        case "Выручка":
        case "Потерянная выручка":
        case "Потенциальная выручка":
            return formatMoney(value) ?? MISSING_DATA_LABEL;
        case "Ср. назначаемость на прием":
            return formatDisplayNumber(value);
        default:
            return String(value);
    }
}

function lflVariant(
    percent: number | null | undefined,
    polarity: "normal" | "inverted" = "normal"
): Metric["variant"] {
    if (percent == null || !Number.isFinite(percent)) return "neutral";
    const signed = polarity === "inverted" ? -percent : percent;
    if (signed > 0) return "success";
    if (signed < 0) return "error";
    return "neutral";
}

function buildLflHint(title: string, lfl: HomeLflMetric | undefined): string {
    if (!lfl) {
        return "LFL недоступен.";
    }

    const lines = [
        `Текущий период: ${formatPeriodRu(lfl.currentPeriod)}`,
        `Период сравнения: ${formatPeriodRu(lfl.previousPeriod)}`,
        `Текущее значение: ${formatMetricValueForHint(title, lfl.currentValue)}`,
        `Предыдущее значение: ${formatMetricValueForHint(title, lfl.previousValue)}`,
    ];

    if (lfl.available && lfl.percent != null && lfl.absoluteChange != null) {
        lines.push(`Абсолютное изменение: ${formatMetricValueForHint(title, lfl.absoluteChange)}`);
        lines.push(`Процентное изменение: ${formatLflPercentLabel(lfl.percent)}`);
    } else {
        lines.push(
            `Причина: ${lfl.reasonText ?? "Недостаточно данных для расчёта LFL."}`
        );
    }

    return lines.join("\n");
}

function missingFilter(label: string): MetricFilterData {
    return {
        label,
        value: 0,
        missing: true,
        variant: "neutral",
    };
}

function buildMissingBars(config: MetricCardConfig, centralValueOnly: boolean): Metric[] {
    const metrics: Metric[] = [];

    if (config.bars.fact?.enabled || config.factDisplay.valuePosition === "center") {
        metrics.push({
            label: "Факт",
            value: 0,
            variant: "neutral",
            // Center cards show "—" as the main value; bar cards keep a neutral caption.
            displayValue: centralValueOnly ? MISSING_DATA_LABEL : `Факт ${MISSING_DATA_LABEL}`,
        });
    }

    if (config.bars.lfl?.enabled) {
        metrics.push({
            label: config.bars.lfl.label ?? "LFL (к пред. месяцу)",
            value: 0,
            variant: "neutral",
            displayValue: MISSING_DATA_LABEL,
            hint: "Нет данных в текущей выгрузке.",
        });
    }

    return metrics;
}

function buildLflAbsoluteCountDisplay(
    title: string,
    absoluteChange: number | null | undefined
): string | undefined {
    if (absoluteChange == null || !Number.isFinite(absoluteChange)) {
        return undefined;
    }

    switch (title) {
        case "Приёмы":
        case "Повторные приёмы": {
            const rounded = Math.round(absoluteChange);
            const signed = rounded > 0 ? `+${formatCount(rounded)}` : formatCount(rounded);
            return ` (${signed})`;
        }
        case "Ср.чек приема":
        case "Выручка":
        case "Потерянная выручка":
        case "Потенциальная выручка": {
            const money = formatMoney(absoluteChange);
            if (!money) return undefined;
            const signed = absoluteChange > 0 && !money.startsWith("-") ? `+${money}` : money;
            return ` (${signed})`;
        }
        default:
            return undefined;
    }
}

/**
 * Builds home KPI card data for excel mode:
 * - available cards show real fact values and LFL vs previous comparable month;
 * - plan bars stay unavailable (no plan in Excel export);
 * - unavailable cards show dashes and a missing-data hint.
 */
export function buildExcelMetricCardData(
    config: MetricCardConfig,
    options: {
        available: boolean;
        factValue?: number | null;
        /** Progressive status for connected OUKR card only. */
        factStatus?: AnalyticalDisplayStatus;
        factCoverage?: AnalyticalDisplayCoverage | null;
        /** Hide intermediate fact values until the current-period calculation finishes. */
        factPending?: boolean;
        description?: string;
        lfl?: HomeLflMetric;
        /** Hide LFL until the previous-period calculation finishes. */
        lflPending?: boolean;
    }
): MetricCardData {
    const description = options.description ?? (options.available ? undefined : MISSING_DATA_HINT);
    const leftTitle = config.filters.left?.title ?? "LFL (фильтр)";
    const rightTitle = config.filters.right?.title ?? "План/факт";

    if (!options.available) {
        const centralValueOnly =
            config.factDisplay.valuePosition === "center" ||
            (config.referenceType === "none" && !config.bars.fact?.enabled);

        return {
            title: config.title,
            metrics: buildMissingBars(config, centralValueOnly),
            centralValueOnly,
            unit: config.unit,
            factDisplay: centralValueOnly ? undefined : MISSING_DATA_LABEL,
            planDisplay: centralValueOnly ? undefined : MISSING_DATA_LABEL,
            dataUnavailable: true,
            filters: {
                left: config.filters.left ? missingFilter(leftTitle) : undefined,
                right: config.filters.right?.enabled ? missingFilter(rightTitle) : undefined,
            },
            description,
        };
    }

    const factValue = options.factValue;
    let factDisplay: string;
    let factHint: string | undefined;

    switch (config.title) {
        case "Приёмы":
        case "Повторные приёмы":
            factDisplay = `${formatCount(factValue ?? 0)}${config.unit ? ` ${config.unit}` : ""}`;
            break;
        case "Ср.чек приема":
            factDisplay = formatAverageCheck(factValue ?? null);
            break;
        case "Выручка":
        case "Потерянная выручка":
        case "Потенциальная выручка": {
            const status = options.factStatus ?? (factValue == null ? "pending" : "ok");
            const moneyDisplay = formatAnalyticalMetricDisplay({
                value: factValue,
                status,
                coverage: options.factCoverage,
                kind: "money",
                pendingLabel: `Расчёт: ${config.title}…`,
                subject: config.title,
            });
            factDisplay = moneyDisplay.text;
            factHint = moneyDisplay.title;
            break;
        }
        case "Соблюдение ОУКР": {
            const status = options.factStatus ?? (factValue == null ? "pending" : "ok");
            const oukrDisplay = formatAnalyticalMetricDisplay({
                value: factValue,
                status,
                coverage: options.factCoverage,
                kind: "percent",
                pendingLabel: "Расчёт соблюдения ОУКР…",
                subject: "Соблюдение ОУКР",
            });
            factDisplay = oukrDisplay.text;
            factHint = oukrDisplay.title;
            break;
        }
        case "Ср. назначаемость на прием":
            factDisplay =
                factValue == null || !Number.isFinite(factValue)
                    ? MISSING_DATA_LABEL
                    : formatDisplayNumber(factValue);
            break;
        default:
            factDisplay =
                factValue == null || !Number.isFinite(factValue)
                    ? MISSING_DATA_LABEL
                    : String(factValue);
    }

    const metrics: Metric[] = [
        {
            label: "Факт",
            value: 0,
            variant: "neutral",
            displayValue: `Факт ${MISSING_DATA_LABEL}`,
        },
    ];

    const lfl = options.lfl;
    let leftFilter: MetricFilterData | undefined;
    const factPending = Boolean(options.factPending);
    const lflPending = Boolean(options.lflPending);

    if (config.bars.lfl?.enabled) {
        const lflLabel = config.bars.lfl.label ?? "LFL (к пред. месяцу)";
        const hint = lflPending ? "Расчёт LFL…" : buildLflHint(config.title, lfl);

        if (lflPending) {
            metrics.push({
                label: lflLabel,
                value: 0,
                variant: "neutral",
                displayValue: "…",
                hint,
                pending: true,
            });

            if (config.filters.left) {
                leftFilter = {
                    label: leftTitle,
                    value: 0,
                    missing: false,
                    pending: true,
                    variant: "neutral",
                };
            }
        } else if (lfl?.available && lfl.percent != null && Number.isFinite(lfl.percent)) {
            const displayPercent = roundLflPercent(lfl.percent);
            const variant = lflVariant(
                displayPercent,
                config.title === "Потерянная выручка" ? "inverted" : "normal"
            );
            metrics.push({
                label: lflLabel,
                value: displayPercent,
                variant,
                displayValue: formatLflPercentLabel(lfl.percent),
                hint,
            });

            if (config.filters.left) {
                leftFilter = {
                    label: leftTitle,
                    value: displayPercent,
                    variant,
                    missing: false,
                    countDisplay: config.filters.left.showCount
                        ? buildLflAbsoluteCountDisplay(config.title, lfl.absoluteChange)
                        : undefined,
                };
            }
        } else {
            metrics.push({
                label: lflLabel,
                value: 0,
                variant: "neutral",
                displayValue: MISSING_DATA_LABEL,
                hint,
            });

            if (config.filters.left) {
                leftFilter = missingFilter(leftTitle);
            }
        }
    } else if (config.filters.left) {
        leftFilter = missingFilter(leftTitle);
    }

    return {
        title: config.title,
        metrics,
        // No plan in excel export — keep layout with dashes instead of inventing targets.
        factDisplay,
        factPending,
        factHint: factPending
            ? options.factStatus === "pending" || options.factStatus == null
                ? `Расчёт: ${config.title}…`
                : factHint
            : factHint,
        planDisplay: MISSING_DATA_LABEL,
        centralValueOnly: false,
        unit: config.unit,
        dataUnavailable: false,
        filters: {
            left: leftFilter,
            right: config.filters.right?.enabled ? missingFilter(rightTitle) : undefined,
        },
        description,
    };
}
