"use client";

import { useEffect, useRef, useState } from "react";
import { MetricCard } from "./MetricCard";
import { useRouter } from "next/navigation";
import { useFilters } from "@/context/FiltersContext";

import { buildMetricCardData } from "@/app/metric-domain/builders/buildMetricCardData";
import { buildExcelMetricCardData } from "@/app/metric-domain/builders/buildExcelMetricCardData";

// конфиги карточек
import { visitsCardConfig } from "@/app/metric-config/cards/visits.config";
import { averageVisitRevenueCardConfig } from "@/app/metric-config/cards/averageVisitRevenue.config";
import { oukrCardConfig } from "@/app/metric-config/cards/oukr.config";
import { fulfillmentCardConfig } from "@/app/metric-config/cards/fulfillment.config";
import { appointmentfulfillmentCardConfig } from "@/app/metric-config/cards/appointmentFulfillment.config";
import { lostRevenueCardConfig } from "@/app/metric-config/cards/lostRevenue.config";
import { potentialRevenueCardConfig } from "@/app/metric-config/cards/potentialRevenue.config";
import { revenueCardConfig } from "@/app/metric-config/cards/revenue.config";
import { repeatVisitsCardConfig } from "@/app/metric-config/cards/repeatVisits.config";

import { mockRawCardsData, mockLFL } from "@/app/data/mockMetrics";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import {
    dataGateway,
    type ExcelHomeMetricsResponse,
    type MockHomeMetricsResponse,
} from "@/lib/dataGateway";
import type { MetricCardData } from "@/app/types/MetricTypes";
import type { MetricCardConfig } from "@/app/metric-config/metricCardConfig";
import { MISSING_DATA_LABEL } from "@/lib/excelDataset/types";
import {
    pollOukrEnrichment,
    readOukrFields,
} from "@/lib/analytics/client/oukrEnrichment";
import type {
    AnalyticalDisplayCoverage,
    AnalyticalDisplayStatus,
} from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";
import { normalizeAnalyticalDisplayStatus } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

const LOADING_HINT = "Загрузка показателей…";
const OUKR_CARD_TITLE = "Соблюдение ОУКР";
const LOST_REVENUE_CARD_TITLE = "Потерянная выручка";
const POTENTIAL_REVENUE_CARD_TITLE = "Потенциальная выручка";
const ACTUAL_REVENUE_CARD_TITLE = "Выручка";
const OUKR_PENDING_DISPLAY = "…";

const PROGRESSIVE_CARD_TITLES = new Set([
    OUKR_CARD_TITLE,
    LOST_REVENUE_CARD_TITLE,
    POTENTIAL_REVENUE_CARD_TITLE,
    ACTUAL_REVENUE_CARD_TITLE,
]);

const PROGRESSIVE_MONEY_CARD_TITLES = new Set([
    LOST_REVENUE_CARD_TITLE,
    POTENTIAL_REVENUE_CARD_TITLE,
    ACTUAL_REVENUE_CARD_TITLE,
]);

type ProgressiveMoneyState = {
    value: number | null;
    status: AnalyticalDisplayStatus;
    coverage: AnalyticalDisplayCoverage | null;
};

const PENDING_MONEY: ProgressiveMoneyState = {
    value: null,
    status: "pending",
    coverage: null,
};

const cardConfigs: MetricCardConfig[] = [
    visitsCardConfig,
    averageVisitRevenueCardConfig,
    oukrCardConfig,
    fulfillmentCardConfig,
    appointmentfulfillmentCardConfig,
    lostRevenueCardConfig,
    potentialRevenueCardConfig,
    revenueCardConfig,
    repeatVisitsCardConfig,
];

const isExcelClient =
    (process.env.NEXT_PUBLIC_DATA_SOURCE ?? process.env.DATA_SOURCE ?? "mock")
        .trim()
        .toLowerCase() === "excel";

function factValueForCard(
    title: string,
    totals: ExcelHomeMetricsResponse["totals"],
    oukrAssignability: number | null = null,
    lostRevenue: number | null = null,
    potentialRevenue: number | null = null,
    actualRevenue: number | null = null
): number | null {
    switch (title) {
        case "Приёмы":
            return totals.visits;
        case "Ср.чек приема":
            return totals.averageCheck;
        case ACTUAL_REVENUE_CARD_TITLE:
            return actualRevenue;
        case "Повторные приёмы":
            return totals.repeatedVisits;
        case OUKR_CARD_TITLE:
            return oukrAssignability;
        case LOST_REVENUE_CARD_TITLE:
            return lostRevenue;
        case POTENTIAL_REVENUE_CARD_TITLE:
            return potentialRevenue;
        default:
            return null;
    }
}

function isoPeriodToDateRange(period: { from: string; to: string } | null | undefined) {
    if (!period?.from || !period?.to) return undefined;
    const [fromYear, fromMonth, fromDay] = period.from.split("-").map(Number);
    const [toYear, toMonth, toDay] = period.to.split("-").map(Number);
    if (!fromYear || !fromMonth || !fromDay || !toYear || !toMonth || !toDay) return undefined;
    return {
        from: new Date(fromYear, fromMonth - 1, fromDay),
        to: new Date(toYear, toMonth - 1, toDay),
    };
}

function buildProgressiveMoneyLfl(
    currentValue: number | null,
    previousValue: number | null,
    currentPeriod: { from: string; to: string } | null,
    previousPeriod: { from: string; to: string } | null,
    metricTitle: string
): ExcelHomeMetricsResponse["lfl"][string] {
    if (
        currentValue == null ||
        !Number.isFinite(currentValue) ||
        previousValue == null ||
        !Number.isFinite(previousValue)
    ) {
        return {
            available: false,
            percent: null,
            currentValue,
            previousValue,
            absoluteChange: null,
            currentPeriod,
            previousPeriod,
            reason: "previous_value_zero_or_missing",
            reasonText: `Недостаточно значений для расчёта динамики: ${metricTitle}.`,
        };
    }
    if (previousValue === 0) {
        return {
            available: false,
            percent: null,
            currentValue,
            previousValue,
            absoluteChange: currentValue - previousValue,
            currentPeriod,
            previousPeriod,
            reason: "previous_value_zero_or_missing",
            reasonText: "Предыдущее значение равно нулю — процент LFL не рассчитывается.",
        };
    }
    const percent = ((currentValue - previousValue) / previousValue) * 100;
    return {
        available: Number.isFinite(percent),
        percent: Number.isFinite(percent) ? percent : null,
        currentValue,
        previousValue,
        absoluteChange: currentValue - previousValue,
        currentPeriod,
        previousPeriod,
        reason: null,
        reasonText: null,
    };
}

function buildMockCards(selectedFiltersKey: string): MetricCardData[] {
    return cardConfigs.map((config) => {
        const rawData = mockRawCardsData[config.title];

        if (!rawData) {
            console.warn(`Нет raw-данных для карточки "${config.title}"`);
            return {
                title: config.title,
                metrics: [],
            };
        }

        return buildMetricCardData(config, rawData, {
            selectedFilters: selectedFiltersKey,
            lflMock: mockLFL,
        });
    });
}

/** Neutral placeholders that preserve card layout while excel metrics load. */
function buildExcelLoadingCards(): MetricCardData[] {
    return cardConfigs.map((config) => {
        const leftTitle = config.filters.left?.title ?? "LFL (фильтр)";
        const rightTitle = config.filters.right?.title ?? "План/факт";
        const centralValueOnly =
            config.factDisplay.valuePosition === "center" ||
            (config.referenceType === "none" && !config.bars.fact?.enabled);
        const isProgressive = PROGRESSIVE_CARD_TITLES.has(config.title);
        const pendingOrMissing = isProgressive ? OUKR_PENDING_DISPLAY : MISSING_DATA_LABEL;

        const metrics = [];
        if (config.bars.fact?.enabled || centralValueOnly) {
            metrics.push({
                label: "Факт",
                value: 0,
                variant: "neutral" as const,
                displayValue: centralValueOnly
                    ? pendingOrMissing
                    : `Факт ${pendingOrMissing}`,
            });
        }
        if (config.bars.lfl?.enabled) {
            metrics.push({
                label: config.bars.lfl.label ?? "LFL (к пред. месяцу)",
                value: 0,
                variant: "neutral" as const,
                displayValue: MISSING_DATA_LABEL,
            });
        }

        return {
            title: config.title,
            metrics,
            centralValueOnly,
            unit: config.unit,
            factDisplay: centralValueOnly ? undefined : pendingOrMissing,
            planDisplay: centralValueOnly ? undefined : MISSING_DATA_LABEL,
            filters: {
                left: config.filters.left
                    ? { label: leftTitle, value: 0, missing: true, variant: "neutral" as const }
                    : undefined,
                right: config.filters.right?.enabled
                    ? { label: rightTitle, value: 0, missing: true, variant: "neutral" as const }
                    : undefined,
            },
            description: LOADING_HINT,
        };
    });
}

function moneyStateForTitle(
    title: string,
    lostRevenue: ProgressiveMoneyState,
    potentialRevenue: ProgressiveMoneyState,
    actualRevenue: ProgressiveMoneyState
): ProgressiveMoneyState | null {
    if (title === LOST_REVENUE_CARD_TITLE) return lostRevenue;
    if (title === POTENTIAL_REVENUE_CARD_TITLE) return potentialRevenue;
    if (title === ACTUAL_REVENUE_CARD_TITLE) return actualRevenue;
    return null;
}

function buildExcelCards(
    payload: ExcelHomeMetricsResponse,
    oukrAssignability: number | null = null,
    oukrStatus: AnalyticalDisplayStatus = "pending",
    oukrCoverage: AnalyticalDisplayCoverage | null = null,
    lostRevenue: ProgressiveMoneyState = PENDING_MONEY,
    potentialRevenue: ProgressiveMoneyState = PENDING_MONEY,
    actualRevenue: ProgressiveMoneyState = PENDING_MONEY,
    progressiveLfl?: Partial<Record<string, ExcelHomeMetricsResponse["lfl"][string]>>
): MetricCardData[] {
    const available = new Set(payload.availableCardTitles);

    return cardConfigs.map((config) => {
        const moneyState = moneyStateForTitle(
            config.title,
            lostRevenue,
            potentialRevenue,
            actualRevenue
        );
        return buildExcelMetricCardData(config, {
            available: available.has(config.title),
            factValue: factValueForCard(
                config.title,
                payload.totals,
                oukrAssignability,
                lostRevenue.value,
                potentialRevenue.value,
                actualRevenue.value
            ),
            factStatus:
                config.title === OUKR_CARD_TITLE
                    ? normalizeAnalyticalDisplayStatus(oukrStatus) ?? "pending"
                    : moneyState
                      ? normalizeAnalyticalDisplayStatus(moneyState.status) ?? "pending"
                      : undefined,
            factCoverage:
                config.title === OUKR_CARD_TITLE
                    ? oukrCoverage
                    : moneyState
                      ? moneyState.coverage
                      : undefined,
            description: payload.descriptions[config.title],
            lfl: PROGRESSIVE_MONEY_CARD_TITLES.has(config.title)
                ? progressiveLfl?.[config.title]
                : payload.lfl?.[config.title],
        });
    });
}

export function MetricCardsWrapper() {
    const { filters, dateRange, filtersReady } = useFilters();
    const router = useRouter();
    const [isLoading, setIsLoading] = useState(true);
    const [cardsData, setCardsData] = useState<MetricCardData[]>(() =>
        isExcelClient ? buildExcelLoadingCards() : buildMockCards("all_all_all")
    );
    const requestIdRef = useRef(0);

    const formatFilterValue = (value: string | string[] | undefined) =>
        Array.isArray(value) ? (value.length > 0 ? value.join("|") : "all") : value || "all";

    const selectedFiltersKey = `${formatFilterValue(filters.specialty)}_${formatFilterValue(
        filters.type
    )}_${formatFilterValue(filters.branch)}`;

    useEffect(() => {
        if (!filtersReady) {
            if (isExcelClient) {
                setCardsData(buildExcelLoadingCards());
                setIsLoading(true);
            }
            return;
        }

        const requestId = ++requestIdRef.current;
        let cancelled = false;

        async function loadCards() {
            setIsLoading(true);
            if (isExcelClient) {
                setCardsData(buildExcelLoadingCards());
            }

            try {
                const url = buildUrlWithTopFilters("/api/metrics", filters, { dateRange });
                const payload = await dataGateway.getHomeMetrics(url);

                if (cancelled || requestId !== requestIdRef.current) return;

                if (payload.source === "excel") {
                    setCardsData(buildExcelCards(payload, null, "pending"));

                    let currentLostRevenue: ProgressiveMoneyState = { ...PENDING_MONEY };
                    let currentPotentialRevenue: ProgressiveMoneyState = { ...PENDING_MONEY };
                    let currentActualRevenue: ProgressiveMoneyState = { ...PENDING_MONEY };
                    let previousLostRevenue: number | null = null;
                    let previousPotentialRevenue: number | null = null;
                    let previousActualRevenue: number | null = null;
                    let oukrAssignability: number | null = null;
                    let oukrStatus: AnalyticalDisplayStatus = "pending";
                    let oukrCoverage: AnalyticalDisplayCoverage | null = null;
                    let previousRevenueReady = !payload.previousPeriod;

                    const publishCards = () => {
                        const progressiveLfl = previousRevenueReady
                            ? {
                                  [LOST_REVENUE_CARD_TITLE]: buildProgressiveMoneyLfl(
                                      currentLostRevenue.value,
                                      previousLostRevenue,
                                      payload.currentPeriod,
                                      payload.previousPeriod,
                                      LOST_REVENUE_CARD_TITLE
                                  ),
                                  [POTENTIAL_REVENUE_CARD_TITLE]: buildProgressiveMoneyLfl(
                                      currentPotentialRevenue.value,
                                      previousPotentialRevenue,
                                      payload.currentPeriod,
                                      payload.previousPeriod,
                                      POTENTIAL_REVENUE_CARD_TITLE
                                  ),
                                  [ACTUAL_REVENUE_CARD_TITLE]: buildProgressiveMoneyLfl(
                                      currentActualRevenue.value,
                                      previousActualRevenue,
                                      payload.currentPeriod,
                                      payload.previousPeriod,
                                      ACTUAL_REVENUE_CARD_TITLE
                                  ),
                              }
                            : undefined;
                        setCardsData(
                            buildExcelCards(
                                payload,
                                oukrAssignability,
                                oukrStatus,
                                oukrCoverage,
                                currentLostRevenue,
                                currentPotentialRevenue,
                                currentActualRevenue,
                                progressiveLfl
                            )
                        );
                    };

                    // Progressive OUKR + KR revenue: visit-level analytics, shared polling.
                    void pollOukrEnrichment({
                        filters,
                        dateRange,
                        groupBy: "none",
                        grain: "visit",
                        onChunk: (chunk) => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            const group = chunk.groups.find((item) => item.key === "all") ??
                                chunk.groups[0];
                            if (!group) return;
                            const fields = readOukrFields(group);
                            oukrAssignability = fields.assignability;
                            oukrStatus = fields.status;
                            oukrCoverage = fields.coverage;
                            currentLostRevenue = {
                                value: fields.lostRevenue,
                                status: fields.lostRevenueStatus,
                                coverage: fields.lostRevenueCoverage,
                            };
                            currentPotentialRevenue = {
                                value: fields.potentialRevenue,
                                status: fields.potentialRevenueStatus,
                                coverage: fields.potentialRevenueCoverage,
                            };
                            currentActualRevenue = {
                                value: fields.actualRevenue,
                                status: fields.actualRevenueStatus,
                                coverage: fields.actualRevenueCoverage,
                            };
                            publishCards();
                        },
                        shouldCancel: () =>
                            cancelled || requestId !== requestIdRef.current,
                    });

                    const previousRange = isoPeriodToDateRange(payload.previousPeriod);
                    if (previousRange) {
                        void pollOukrEnrichment({
                            filters,
                            dateRange: previousRange,
                            groupBy: "none",
                            grain: "visit",
                            onChunk: (chunk) => {
                                if (cancelled || requestId !== requestIdRef.current) return;
                                if (!chunk.progress.done) return;
                                const group = chunk.groups.find((item) => item.key === "all") ??
                                    chunk.groups[0];
                                const previousFields = group ? readOukrFields(group) : null;
                                previousLostRevenue = previousFields?.lostRevenue ?? null;
                                previousPotentialRevenue = previousFields?.potentialRevenue ?? null;
                                previousActualRevenue = previousFields?.actualRevenue ?? null;
                                previousRevenueReady = true;
                                publishCards();
                            },
                            shouldCancel: () =>
                                cancelled || requestId !== requestIdRef.current,
                        });
                    }
                } else {
                    const mockPayload = payload as MockHomeMetricsResponse;
                    setCardsData(
                        cardConfigs.map((config) => {
                            const rawData =
                                mockPayload.rawCards[config.title] ?? mockRawCardsData[config.title];
                            if (!rawData) {
                                return { title: config.title, metrics: [] };
                            }
                            return buildMetricCardData(config, rawData, {
                                selectedFilters: selectedFiltersKey,
                                lflMock: mockPayload.lfl ?? mockLFL,
                            });
                        })
                    );
                }

                if (isExcelClient && payload.source !== "excel") {
                    console.warn(
                        "[MetricCardsWrapper] NEXT_PUBLIC_DATA_SOURCE=excel, but /api/metrics returned mock payload"
                    );
                }
            } catch (error) {
                console.error("[MetricCardsWrapper] Не удалось загрузить показатели", error);
                // Keep neutral placeholders in excel mode; never fall back to mock values.
                if (!cancelled && requestId === requestIdRef.current && isExcelClient) {
                    setCardsData(buildExcelLoadingCards());
                }
            } finally {
                if (!cancelled && requestId === requestIdRef.current) {
                    setIsLoading(false);
                }
            }
        }

        void loadCards();

        return () => {
            cancelled = true;
        };
    }, [filters, dateRange, filtersReady, selectedFiltersKey]);

    return (
        <div className="w-full">
            <div
                className="grid w-full gap-6 auto-rows-fr
      [grid-template-columns:repeat(auto-fit,minmax(440px,1fr))]"
            >
                {cardsData.map((cardData, index) => (
                    <div
                        key={cardData.title ?? index}
                        role="button"
                        tabIndex={0}
                        onClick={() => router.push("/nosologies")}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                router.push("/nosologies");
                            }
                        }}
                        className="h-full cursor-pointer transition-transform duration-200 hover:scale-[1.02] focus-visible:scale-[1.02] focus-visible:outline-none"
                        aria-label={`Открыть страницу нозологий: ${cardData.title}`}
                    >
                        <MetricCard cardData={cardData} isLoading={isLoading} />
                    </div>
                ))}
            </div>
        </div>
    );
}
