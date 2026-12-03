'use client';

import { useEffect, useState } from "react";
import { BackButton } from "@/components/BackButton";
import { SpecialtiesTable, Specialty } from "@/components/SpecialtiesTable/SpecialtiesTable";
import { useInlineDrawer } from "@/context/InlineDrawerContext";
import { useFilters } from "@/context/FiltersContext";
import { dataGateway } from "@/lib/dataGateway";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";

export default function SpecialtiesPage() {
    const [specialties, setSpecialties] = useState<Specialty[]>([]);
    const [loading, setLoading] = useState(true);
    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady } = useFilters();

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;

        async function fetchSpecialties() {
            setLoading(true);

            const url = buildUrlWithTopFilters("/api/specialities", filters, { dateRange });

            try {
                const data = await dataGateway.getSpecialties(url);
                if (!cancelled) {
                    setSpecialties(data);
                }
            } catch (err) {
                console.error("[SpecialtiesPage] Не удалось загрузить специальности", err);
                if (!cancelled) {
                    setSpecialties([]);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void fetchSpecialties();

        return () => {
            cancelled = true;
        };
    }, [filters, dateRange, filtersReady]);

    useEffect(() => {
        setItems([]);
        setCurrentId(null);
    }, [setCurrentId, setItems]);

    if (loading) return <div className="px-4 py-6 sm:px-6 lg:px-4">Загрузка...</div>;

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <div className="flex items-center gap-2 mb-6">
                <BackButton />
                <h1 className="text-2xl font-bold">Специальности</h1>
            </div>

            <SpecialtiesTable data={specialties} />
        </div>
    );
}
