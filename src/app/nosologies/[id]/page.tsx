'use client';

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { NosologyDoctorsTable, NosologyDoctor } from "@/components/NosologyDoctorsTable";
import { BackButton } from "@/components/BackButton";
import { StickyPageHeader } from "@/components/StickyPageHeader";
import { InlineDrawerItem, useInlineDrawer } from "@/context/InlineDrawerContext";
import { Nosology } from "@/components/NosologiesTable/NosologiesTable";
import { useFilters } from "@/context/FiltersContext";
import { applyFilters } from "@/utils/applyFilters";
import { buildDoctorFilterOptions } from "@/utils/doctorFilterOptions";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway } from "@/lib/dataGateway";
import {
    pollOukrEnrichment,
    readOukrFields,
} from "@/lib/analytics/client/oukrEnrichment";
import type { AnalyticalGroupRow } from "@/lib/analytics/service/types";
import { normalizeAnalyticalDisplayStatus } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

function mergeNosologyDoctorOukr(
    rows: NosologyDoctor[],
    groups: AnalyticalGroupRow[]
): NosologyDoctor[] {
    if (groups.length === 0) return rows;
    const byDoctor = new Map<string, AnalyticalGroupRow>();
    for (const group of groups) {
        const doctorId = group.labels.doctorId;
        if (!doctorId) continue;
        byDoctor.set(doctorId, group);
    }

    return rows.map((row) => {
        const group = byDoctor.get(row.id);
        if (!group) return row;
        const fields = readOukrFields(group);
        const status = normalizeAnalyticalDisplayStatus(fields.status);
        const revenuePatch = {
            revenue: null,
            revenueValue: fields.actualRevenue,
            revenueStatus:
                normalizeAnalyticalDisplayStatus(fields.actualRevenueStatus) ?? "pending",
            revenueCoverage: fields.actualRevenueCoverage,
            potentialRevenue: fields.potentialRevenue,
            potentialRevenueStatus:
                normalizeAnalyticalDisplayStatus(fields.potentialRevenueStatus) ?? "pending",
            potentialRevenueCoverage: fields.potentialRevenueCoverage,
            lostRevenue: fields.lostRevenue,
            lostRevenueValue: fields.lostRevenue,
        };
        if (status === "pending" && fields.oukr == null && fields.assignability == null) {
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
            requiredServices: fields.oukr,
            assignPercent: fields.assignability,
            oukrStatus: status ?? "pending",
            oukrCoverage: fields.coverage,
        };
    });
}

function finalizeUnresolvedNosologyDoctorOukr(rows: NosologyDoctor[]): NosologyDoctor[] {
    return rows.map((row) => {
        if (row.oukrStatus !== "pending") return row;
        return {
            ...row,
            requiredServices: null,
            assignPercent: null,
            lostRevenue: null,
            lostRevenueValue: null,
            revenue: null,
            revenueValue: null,
            revenueStatus: row.revenueStatus === "pending" ? "error" : row.revenueStatus,
            potentialRevenue: null,
            potentialRevenueStatus:
                row.potentialRevenueStatus === "pending" ? "error" : row.potentialRevenueStatus,
            oukrStatus: "error",
            oukrCoverage: row.oukrCoverage ?? null,
        };
    });
}

export default function NosologyPage({ params }: { params: { id: string } }) {
    const nosologyId = decodeURIComponent(params.id);
    const [doctors, setDoctors] = useState<NosologyDoctor[]>([]);
    const [loading, setLoading] = useState(true);
    const [resolvedName, setResolvedName] = useState<string | null>(null);
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());
    const requestIdRef = useRef(0);
    const searchParams = useSearchParams();
    const nameFromQuery = searchParams.get("name");

    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady, setDoctorOptions } = useFilters();

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;
        const requestId = ++requestIdRef.current;

        async function loadDoctors() {
            setLoading(true);
            const filtersWithoutDoctor = { ...filters, doctor: [] as string[] };

            try {
                const data = await dataGateway.getNosologyDoctors(
                    encodeURIComponent(nosologyId),
                    buildUrlWithTopFilters(
                        `/api/nosologies/${encodeURIComponent(nosologyId)}/doctors`,
                        filtersWithoutDoctor,
                        { dateRange }
                    )
                );

                if (cancelled || requestId !== requestIdRef.current) return;

                setDoctors(data);
                setDoctorOptions(buildDoctorFilterOptions(data, (doctor) => doctor.name));
                setLoading(false);

                if (dataSource === "excel" && data.length > 0) {
                    const pollResult = await pollOukrEnrichment({
                        filters: filtersWithoutDoctor,
                        dateRange,
                        groupBy: "doctor-within-nosology",
                        grain: "visit-mkb",
                        priority: [nosologyId],
                        contextNosology: nosologyId,
                        responseKeys: data.map((row) => row.id),
                        onChunk: (payload) => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setDoctors((prev) => mergeNosologyDoctorOukr(prev, payload.groups));
                        },
                        onGiveUp: () => {
                            if (cancelled || requestId !== requestIdRef.current) return;
                            setDoctors((prev) => finalizeUnresolvedNosologyDoctorOukr(prev));
                        },
                        shouldCancel: () =>
                            cancelled || requestId !== requestIdRef.current,
                    });

                    if (
                        pollResult !== "cancelled" &&
                        !cancelled &&
                        requestId === requestIdRef.current
                    ) {
                        setDoctors((prev) => finalizeUnresolvedNosologyDoctorOukr(prev));
                    }
                }
            } catch (error) {
                console.error("[NosologyPage] Failed to load doctors", error);
                if (!cancelled && requestId === requestIdRef.current) {
                    setDoctors([]);
                    setDoctorOptions([]);
                    setLoading(false);
                }
            }
        }

        void loadDoctors();

        return () => {
            cancelled = true;
        };
    }, [dataSource, dateRange, filters, filtersReady, nosologyId, setDoctorOptions]);

    useEffect(() => {
        setCurrentId(nosologyId);
    }, [nosologyId, setCurrentId]);

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;

        async function loadDrawer() {
            try {
                const data = await dataGateway.getNosologies(
                    buildUrlWithTopFilters("/api/nosologies", filters, { dateRange })
                );

                if (cancelled) return;

                const matched = data.find((item) => item.id === nosologyId);
                if (matched) {
                    setResolvedName(matched.name);
                }

                const drawerItems: InlineDrawerItem[] = data.map((nosology: Nosology) => ({
                    id: nosology.id,
                    name: nosology.name,
                    url: {
                        pathname: `/nosologies/${encodeURIComponent(nosology.id)}`,
                        query: { name: nosology.name },
                    },
                }));

                setItems(drawerItems);
            } catch (error) {
                console.error("[NosologyPage] Failed to load nosology drawer", error);
                if (!cancelled) {
                    setItems([]);
                }
            }
        }

        void loadDrawer();

        return () => {
            cancelled = true;
        };
    }, [dateRange, filters, filtersReady, nosologyId, setItems]);

    // Doctor filter is applied client-side so the drawer/options catalog stays complete.
    const filteredDoctors = useMemo(
        () => applyFilters(doctors, filters, { doctor: { field: "id" } }),
        [doctors, filters]
    );

    const title = nameFromQuery || resolvedName || nosologyId || "Нозология";

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-3">
            <StickyPageHeader>
                <div className="flex items-center gap-3">
                    <BackButton />
                    <h1 className="text-2xl font-bold">{title}</h1>
                </div>
            </StickyPageHeader>
            <NosologyDoctorsTable
                data={filteredDoctors}
                nosologyId={nosologyId}
                loading={loading || !filtersReady}
            />
        </div>
    );
}
