import { ProgressBar } from "@/components/ProgressBar";
import { CellLoadingSpinner } from "@/components/CellLoadingSpinner";
import type { Metric } from "@/app/types/MetricTypes";

type MetricBarProps = {
    metric: Metric;
    total?: number;
    centralValueOnly?: boolean;
    unit?: string;
    description?: string;
    factDisplay?: string;
    factPending?: boolean;
    factHint?: string;
    planDisplay?: string;
};

function getVariantByValue(value?: number) {
    if (value == null || Number.isNaN(value)) return "neutral";
    if (value <= 79.9) return "error";
    if (value <= 89.9) return "warning";
    return "default";
}

export function MetricBar({
    metric,
    total,
    centralValueOnly = false,
    unit,
    factDisplay,
    factPending = false,
    factHint,
    planDisplay,
}: MetricBarProps) {
    const factCount = total ? Math.round((metric.value / 100) * total) : metric.value;
    const variant = metric.variant ?? getVariantByValue(metric.value);
    const unitText = unit ? ` ${unit}` : "";
    const centralValue =
        metric.displayValue ??
        (unit ? `${metric.value}${unit === "%" ? "%" : ` ${unit}`}` : `${metric.value}%`);
    const hasExplicitPlanRow = factDisplay != null || planDisplay != null;
    const shouldShowProgressBar = !(centralValueOnly && total == null && !hasExplicitPlanRow);

    return (
        <div>
            {centralValueOnly ? (
                <div className="text-center font-bold text-[27px] mb-[0.225rem]">
                    {factPending ? (
                        <CellLoadingSpinner
                            title={factHint}
                            className="w-auto min-w-[1.25em] overflow-visible"
                        />
                    ) : (
                        centralValue
                    )}
                </div>
            ) : hasExplicitPlanRow ? (
                <div className="flex justify-between font-bold text-[27px] mb-[0.225rem]">
                    <span title={factHint}>
                        {factPending ? (
                            <CellLoadingSpinner
                                title={factHint}
                                className="w-auto min-w-[1.25em] overflow-visible"
                            />
                        ) : (
                            factDisplay ?? ""
                        )}
                    </span>
                    <span>{planDisplay ?? ""}</span>
                </div>
            ) : total ? (
                <div className="flex justify-between font-bold text-[27px] mb-[0.225rem]">
                    <span>
                        {factCount}
                        {unitText}
                    </span>
                    <span>
                        {total}
                        {unitText}
                    </span>
                </div>
            ) : null}

            {shouldShowProgressBar && (
                <ProgressBar
                    value={metric.value}
                    label={metric.displayValue ?? `${metric.label} ${metric.value}%`}
                    variant={variant}
                />
            )}
        </div>
    );
}
