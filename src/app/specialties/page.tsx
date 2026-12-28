'use client';

import { useEffect, useRef, useState } from "react";
import { BackButton } from "@/components/BackButton";
import { StickyPageHeader } from "@/components/StickyPageHeader";
import { SpecialtiesTable, Specialty } from "@/components/SpecialtiesTable/SpecialtiesTable";
import { useInlineDrawer } from "@/context/InlineDrawerContext";
import { useFilters } from "@/context/FiltersContext";
import { dataGateway } from "@/lib/dataGateway";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import {
    pollOukrEnrichment,
    readOukrFields,
} from "@/lib/analytics/client/oukrEnrichment";
import type { AnalyticalGroupRow } from "@/lib/analytics/service/types";
import { normalizeAnalyticalDisplayStatus } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

function mergeSpecialtyOukr(rows: Specialty[], groups: AnalyticalGroupRow[]): Specialty[] {
    if (groups.length === 0) return rows;
    const byKey = new Map<string, AnalyticalGroupRow>();
    for (const group of groups) {
        byKey.set(group.key.toLowerCase(), group);
        const label = group.labels.specialty?.trim();
        if (label) byKey.set(label.toLowerCase(), group);
    }

    return rows.map((row) => {
        const group =
            byKey.get(row.id.toLowerCase()) ??
            byKey.get(row.name?.toLowerCase?.() ?? "") ??
            null;
        if (!group) return row;
        const fields = readOukrFields(group);
        const status = normalizeAnalyticalDisplayStatus(fields.status);
        const revenuePatch = {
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
        if (
            status === "pending" &&
            fields.oukr == null &&
            fields.assignability == null &&
            fields.assignedBeyondKr == null &&
            fields.oukrDeviation == null
        ) {
            return {
                ...row,
                ...revenuePatch,
                oukrStatus: "pending",
                oukrCoverage: fields.coverage,
            };
        }
        return {
            ...row,
            ...revenuePatch,
            requiredKR: fields.oukr,
            assignedOUKRAvg: fields.assignability,
            avgOUKRAssign: fields.assignability,
            overKR: fields.assignedBeyondKr,
            deviationOUKRPercent: fields.oukrDeviation,
            oukrStatus: status ?? "pending",
            oukrCoverage: fields.coverage,
        };
    });
}

function finalizeUnresolvedSpecialtyOukr(rows: Specialty[]): Specialty[] {
    return rows.map((row) => {
        if (row.oukrStatus !== "pending") return row;
        return {
            ...row,
            requiredKR: null,
            assignedOUKRAvg: null,
            avgOUKRAssign: null,
            overKR: null,
            deviationOUKRPercent: null,
            revenue: null,
            potentialRevenue: null,
            revenueStatus: row.revenueStatus === "pending" ? "error" : row.revenueStatus,
            potentialRevenueStatus:
                row.potentialRevenueStatus === "pending" ? "error" : row.potentialRevenueStatus,
            lostOUKRRevenue: null,
            lostRevenueStatus:
                row.lostRevenueStatus === "pending" ? "error" : row.lostRevenueStatus,
            oukrStatus: "error",
            oukrCoverage: row.oukrCoverage ?? null,
        };
    });
}

export default function SpecialtiesPage() {
    const [specialties, setSpecialties] = useState<Specialty[]>([]);
    const [loading, setLoading] = useState(true);
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());
    const requestIdRef = useRef(0);
    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady } = useFilters();

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;
        const requestId = ++requestIdRef.current;

        async function fetchSpecialties() {
            setLoading(true);

            const url = buildUrlWithTopFilters("/api/specialities", filters, { dateRange });

            try {
                const data = await dataGateway.getSpecialties(url);
                if (cancelled || requestId !== requestIdRef.current) return;
                setSpecialties(data);
                setLoading(false);

                if (dataSource === "excel" && data.length > 0) {
                    const pollResult = await pollOukrEnrichment({
                        filters,
                        dateRange,
                        groupBy: "specialty",
                        grain: "visit",
                        onChunk: (payload) => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setSpecialties((prev) => mergeSpecialtyOukr(prev, payload.groups));
                        },
                        onGiveUp: () => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setSpecialties((prev) => finalizeUnresolvedSpecialtyOukr(prev));
                        },
                        shouldCancel: () =>
                            cancelled || requestId !== requestIdRef.current,
                    });

                    if (
                        pollResult !== "cancelled" &&
                        !cancelled &&
                        requestId === requestIdRef.current
                    ) {
                        setSpecialties((prev) => finalizeUnresolvedSpecialtyOukr(prev));
                    }
                }
            } catch (err) {
                console.error("[SpecialtiesPage] Не удалось загрузить специальности", err);
                if (!cancelled && requestId === requestIdRef.current) {
                    setSpecialties([]);
                    setLoading(false);
                }
            }
        }

        void fetchSpecialties();

        return () => {
            cancelled = true;
        };
    }, [dataSource, filters, dateRange, filtersReady]);

    useEffect(() => {
        setItems([]);
        setCurrentId(null);
    }, [setCurrentId, setItems]);

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <StickyPageHeader>
                <div className="flex items-center gap-2">
                    <BackButton />
                    <h1 className="text-2xl font-bold">Специальности</h1>
                </div>
            </StickyPageHeader>

            <SpecialtiesTable data={specialties} loading={loading || !filtersReady} />
        </div>
    );
}
