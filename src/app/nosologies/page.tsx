'use client';

import { useEffect, useRef, useState } from "react";
import { BackButton } from "@/components/BackButton";
import { StickyPageHeader } from "@/components/StickyPageHeader";
import {
    NosologiesTable,
    Nosology,
    type NosologyOukrStatus,
} from "@/components/NosologiesTable/NosologiesTable";
import { useInlineDrawer } from "@/context/InlineDrawerContext";
import { useFilters } from "@/context/FiltersContext";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway } from "@/lib/dataGateway";
import {
    pollOukrEnrichment,
    readOukrFields,
} from "@/lib/analytics/client/oukrEnrichment";
import type { AnalyticalGroupRow } from "@/lib/analytics/service/types";
import { normalizeAnalyticalDisplayStatus } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

function mapGroupStatus(status: AnalyticalGroupRow["status"]): NosologyOukrStatus {
    return normalizeAnalyticalDisplayStatus(status) ?? "pending";
}

function mergeOukrMetrics(rows: Nosology[], groups: AnalyticalGroupRow[]): Nosology[] {
    if (groups.length === 0) return rows;

    const byCode = new Map<string, AnalyticalGroupRow>();
    for (const group of groups) {
        const code = (group.labels.mkbCode || group.key || "").trim();
        if (!code) continue;
        byCode.set(code, group);
        byCode.set(code.toUpperCase(), group);
    }

    return rows.map((row) => {
        const group = byCode.get(row.id) ?? byCode.get(row.id.trim()) ?? null;
        if (!group) return row;
        const fields = readOukrFields(group);
        return {
            ...row,
            oukr: fields.oukr,
            oukrStatus: mapGroupStatus(fields.status),
            oukrCoverage: fields.coverage,
            assignedOUKRAvg: fields.assignability,
            overKR: fields.assignedBeyondKr,
            revenue: fields.actualRevenue,
            potentialRevenue: fields.potentialRevenue,
            revenueStatus:
                normalizeAnalyticalDisplayStatus(fields.actualRevenueStatus) ?? "pending",
            potentialRevenueStatus:
                normalizeAnalyticalDisplayStatus(fields.potentialRevenueStatus) ?? "pending",
            revenueCoverage: fields.actualRevenueCoverage,
            potentialRevenueCoverage: fields.potentialRevenueCoverage,
            lostOUKRRevenue: fields.lostRevenue,
            lostRevenueStatus:
                normalizeAnalyticalDisplayStatus(fields.lostRevenueStatus) ?? "pending",
            lostRevenueCoverage: fields.lostRevenueCoverage,
        };
    });
}

function finalizeUnresolvedOukr(rows: Nosology[]): Nosology[] {
    return rows.map((row) => {
        if (row.oukrStatus !== "pending") return row;
        return {
            ...row,
            oukr: null,
            oukrStatus: "error",
            oukrCoverage: row.oukrCoverage ?? null,
            assignedOUKRAvg: null,
            overKR: null,
            revenue: null,
            potentialRevenue: null,
            revenueStatus: row.revenueStatus === "pending" ? "error" : row.revenueStatus,
            potentialRevenueStatus:
                row.potentialRevenueStatus === "pending" ? "error" : row.potentialRevenueStatus,
            lostOUKRRevenue: null,
            lostRevenueStatus:
                row.lostRevenueStatus === "pending" ? "error" : row.lostRevenueStatus,
        };
    });
}

export default function NosologiesPage() {
    const [nosologies, setNosologies] = useState<Nosology[]>([]);
    const [loading, setLoading] = useState(true);
    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady } = useFilters();
    const requestIdRef = useRef(0);

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;
        const requestId = ++requestIdRef.current;

        async function loadNosologies() {
            setLoading(true);

            try {
                const data = await dataGateway.getNosologies(
                    buildUrlWithTopFilters("/api/nosologies", filters, { dateRange })
                );
                if (cancelled || requestId !== requestIdRef.current) return;
                setNosologies(data);
                setLoading(false);

                const needsOukr = data.some((row) => row.oukrStatus === "pending");
                if (needsOukr) {
                    const priority = data.slice(0, 40).map((row) => row.id);

                    const pollResult = await pollOukrEnrichment({
                        filters,
                        dateRange,
                        groupBy: "nosology",
                        grain: "visit-mkb",
                        priority,
                        onChunk: (payload) => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setNosologies((prev) => mergeOukrMetrics(prev, payload.groups));
                        },
                        onGiveUp: () => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setNosologies((prev) => finalizeUnresolvedOukr(prev));
                        },
                        shouldCancel: () =>
                            cancelled || requestId !== requestIdRef.current,
                        maxRounds: 60,
                        maxStallRounds: 4,
                        maxFingerprintResets: 6,
                    });

                    if (
                        pollResult !== "cancelled" &&
                        !cancelled &&
                        requestId === requestIdRef.current
                    ) {
                        setNosologies((prev) => finalizeUnresolvedOukr(prev));
                    }
                }
            } catch (error) {
                console.error("[NosologiesPage] Failed to load nosologies", error);
                if (!cancelled && requestId === requestIdRef.current) {
                    setNosologies([]);
                    setLoading(false);
                }
            }
        }

        void loadNosologies();

        return () => {
            cancelled = true;
        };
    }, [filters, dateRange, filtersReady]);

    useEffect(() => {
        setItems([]);
        setCurrentId(null);
    }, [setCurrentId, setItems]);

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <StickyPageHeader>
                <div className="flex items-center gap-2">
                    <BackButton />
                    <h1 className="text-2xl font-bold">Нозологии</h1>
                </div>
            </StickyPageHeader>
            <p className="mb-4 text-sm text-gray-600">
                Один приём может содержать несколько диагнозов, поэтому сумма приёмов по
                нозологиям может превышать общее количество уникальных приёмов.
            </p>
            <NosologiesTable data={nosologies} loading={loading || !filtersReady} />
        </div>
    );
}
