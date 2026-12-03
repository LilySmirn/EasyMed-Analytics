'use client';

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { NosologyDoctorsTable, NosologyDoctor } from "@/components/NosologyDoctorsTable";
import { BackButton } from "@/components/BackButton";
import { InlineDrawerItem, useInlineDrawer } from "@/context/InlineDrawerContext";
import { Nosology } from "@/components/NosologiesTable/NosologiesTable";
import { useFilters } from "@/context/FiltersContext";
import { applyFilters } from "@/utils/applyFilters";
import { buildDoctorFilterOptions } from "@/utils/doctorFilterOptions";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway } from "@/lib/dataGateway";

export default function NosologyPage({ params }: { params: { id: string } }) {
    const nosologyId = decodeURIComponent(params.id);
    const [doctors, setDoctors] = useState<NosologyDoctor[]>([]);
    const [loading, setLoading] = useState(true);
    const [resolvedName, setResolvedName] = useState<string | null>(null);
    const searchParams = useSearchParams();
    const nameFromQuery = searchParams.get("name");

    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady, setDoctorOptions } = useFilters();

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;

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

                if (cancelled) return;

                setDoctors(data);
                setDoctorOptions(buildDoctorFilterOptions(data, (doctor) => doctor.name));
            } catch (error) {
                console.error("[NosologyPage] Failed to load doctors", error);
                if (!cancelled) {
                    setDoctors([]);
                    setDoctorOptions([]);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void loadDoctors();

        return () => {
            cancelled = true;
        };
    }, [dateRange, filters, filtersReady, nosologyId, setDoctorOptions]);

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

    if (loading) return <div className="px-4 py-6 sm:px-6 lg:px-3">Загрузка...</div>;

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-3">
            <div className="flex items-center gap-3 mb-6">
                <BackButton />
                <h1 className="text-2xl font-bold">{title}</h1>
            </div>
            <NosologyDoctorsTable data={filteredDoctors} nosologyId={nosologyId} />
        </div>
    );
}
