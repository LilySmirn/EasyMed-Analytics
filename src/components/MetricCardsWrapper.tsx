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
const OUKR_PENDING_DISPLAY = "…";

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
    oukrAssignability: number | null = null
): number | null {
    switch (title) {
        case "Приёмы":
            return totals.visits;
        case "Ср.чек приема":
            return totals.averageCheck;
        case "Выручка":
            return totals.revenue;
        case "Повторные приёмы":
            return totals.repeatedVisits;
        case OUKR_CARD_TITLE:
            return oukrAssignability;
        default:
            return null;
    }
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
        const isOukr = config.title === OUKR_CARD_TITLE;
        const pendingOrMissing = isOukr ? OUKR_PENDING_DISPLAY : MISSING_DATA_LABEL;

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

function buildExcelCards(
    payload: ExcelHomeMetricsResponse,
    oukrAssignability: number | null = null,
    oukrStatus: AnalyticalDisplayStatus = "pending",
    oukrCoverage: AnalyticalDisplayCoverage | null = null
): MetricCardData[] {
    const available = new Set(payload.availableCardTitles);

    return cardConfigs.map((config) =>
        buildExcelMetricCardData(config, {
            available: available.has(config.title),
            factValue: factValueForCard(config.title, payload.totals, oukrAssignability),
            factStatus:
                config.title === OUKR_CARD_TITLE
                    ? normalizeAnalyticalDisplayStatus(oukrStatus) ?? "pending"
                    : undefined,
            factCoverage: config.title === OUKR_CARD_TITLE ? oukrCoverage : undefined,
            description: payload.descriptions[config.title],
            lfl: payload.lfl?.[config.title],
        })
    );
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

                    // Progressive OUKR: mean of individual visit assignability (not ratio of sums).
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
                            if (fields.assignability == null && fields.status === "pending") {
                                setCardsData(buildExcelCards(payload, null, "pending", fields.coverage));
                                return;
                            }
                            setCardsData(
                                buildExcelCards(
                                    payload,
                                    fields.assignability,
                                    fields.status,
                                    fields.coverage
                                )
                            );
                        },
                        shouldCancel: () =>
                            cancelled || requestId !== requestIdRef.current,
                    });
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
