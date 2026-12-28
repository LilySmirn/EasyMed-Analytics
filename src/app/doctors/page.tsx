'use client';

import { useEffect, useMemo, useRef, useState } from "react";
import { DoctorsTable, Doctor } from "@/components/DoctorsTable/DoctorsTable";
import { useFilters } from "@/context/FiltersContext";
import { applyFilters, FilterValue } from "@/utils/applyFilters";
import { BackButton } from "@/components/BackButton";
import { StickyPageHeader } from "@/components/StickyPageHeader";
import { dataGateway } from "@/lib/dataGateway";
import { useInlineDrawer } from "@/context/InlineDrawerContext";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import {
    pollOukrEnrichment,
    readOukrFields,
} from "@/lib/analytics/client/oukrEnrichment";
import type { AnalyticalGroupRow } from "@/lib/analytics/service/types";
import { normalizeAnalyticalDisplayStatus } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

function mergeDoctorOukr(rows: Doctor[], groups: AnalyticalGroupRow[]): Doctor[] {
    if (groups.length === 0) return rows;
    const byDoctor = new Map<string, AnalyticalGroupRow>();
    for (const group of groups) {
        const id = group.labels.doctorId || group.key;
        if (!id) continue;
        byDoctor.set(id, group);
    }

    return rows.map((row) => {
        const group = byDoctor.get(row.id);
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
            fields.assignedBeyondKr == null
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
            overKR: fields.assignedBeyondKr,
            oukrStatus: status ?? "pending",
            oukrCoverage: fields.coverage,
        };
    });
}

function finalizeUnresolvedDoctorOukr(rows: Doctor[]): Doctor[] {
    return rows.map((row) => {
        if (row.oukrStatus !== "pending") return row;
        return {
            ...row,
            requiredKR: null,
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
            oukrStatus: "error",
            oukrCoverage: row.oukrCoverage ?? null,
        };
    });
}

export default function DoctorsPage() {
    const [doctors, setDoctors] = useState<Doctor[]>([]);
    const [loading, setLoading] = useState(true);
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());
    const requestIdRef = useRef(0);

    const { filters, dateRange, filtersReady } = useFilters();
    const { setItems, setCurrentId } = useInlineDrawer();

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;
        const requestId = ++requestIdRef.current;

        async function loadDoctors() {
            setLoading(true);

            const url = buildUrlWithTopFilters("/api/doctors", filters, { dateRange });

            try {
                const data = await dataGateway.getDoctors(url);

                if (cancelled || requestId !== requestIdRef.current) return;

                setDoctors(data);
                setLoading(false);

                if (dataSource === "excel" && data.length > 0) {
                    const pollResult = await pollOukrEnrichment({
                        filters,
                        dateRange,
                        groupBy: "doctor",
                        grain: "visit",
                        responseKeys: data.map((row) => row.id),
                        onChunk: (payload) => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setDoctors((prev) => mergeDoctorOukr(prev, payload.groups));
                        },
                        onGiveUp: () => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setDoctors((prev) => finalizeUnresolvedDoctorOukr(prev));
                        },
                        shouldCancel: () =>
                            cancelled || requestId !== requestIdRef.current,
                    });

                    if (
                        pollResult !== "cancelled" &&
                        !cancelled &&
                        requestId === requestIdRef.current
                    ) {
                        setDoctors((prev) => finalizeUnresolvedDoctorOukr(prev));
                    }
                }
            } catch (error) {
                if (!cancelled && requestId === requestIdRef.current) {
                    console.error("[DoctorsPage] Не удалось загрузить докторов", error);
                    setDoctors([]);
                    setLoading(false);
                }
            }
        }

        void loadDoctors();

        return () => {
            cancelled = true;
        };
    }, [dataSource, filters, dateRange, filtersReady]);

    useEffect(() => {
        setItems([]);
        setCurrentId(null);
    }, [setCurrentId, setItems]);

    // Excel API already applies top filters; keep client-side filtering for mock mode only.
    const filteredDoctors = useMemo(() => {
        if (dataSource === "excel") {
            return doctors;
        }

        return applyFilters<Doctor>(doctors, filters, {
            specialty: { field: "profession" },
            doctor: { field: "id" },
            type: {
                custom: (item: Doctor, value: FilterValue) => {
                    if (value === "first") return item.primary > 0;
                    if (value === "second") return item.appointments - item.primary > 0;
                    return true;
                },
            },
        });
    }, [dataSource, doctors, filters]);

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <StickyPageHeader>
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <BackButton />
                        <h1 className="text-2xl font-bold">Доктора</h1>
                    </div>
                </div>
            </StickyPageHeader>

            <DoctorsTable data={filteredDoctors} loading={loading || !filtersReady} />
        </div>
    );
}
