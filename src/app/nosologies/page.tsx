'use client';

import { useEffect, useState } from "react";
import { BackButton } from "@/components/BackButton";
import { NosologiesTable, Nosology } from "@/components/NosologiesTable/NosologiesTable";
import { useInlineDrawer } from "@/context/InlineDrawerContext";
import { useFilters } from "@/context/FiltersContext";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway } from "@/lib/dataGateway";

export default function NosologiesPage() {
    const [nosologies, setNosologies] = useState<Nosology[]>([]);
    const [loading, setLoading] = useState(true);
    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady } = useFilters();

    useEffect(() => {
        if (!filtersReady) return;

        let cancelled = false;

        async function loadNosologies() {
            setLoading(true);

            try {
                const data = await dataGateway.getNosologies(
                    buildUrlWithTopFilters("/api/nosologies", filters, { dateRange })
                );
                if (!cancelled) {
                    setNosologies(data);
                }
            } catch (error) {
                console.error("[NosologiesPage] Failed to load nosologies", error);
                if (!cancelled) {
                    setNosologies([]);
                }
            } finally {
                if (!cancelled) {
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

    if (loading) return <div className="px-4 py-6 sm:px-6 lg:px-4">Загрузка...</div>;

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <div className="flex items-center gap-2 mb-6">
                <BackButton />
                <h1 className="text-2xl font-bold">Нозологии</h1>
            </div>
            <p className="mb-4 text-sm text-gray-600">
                Один приём может содержать несколько диагнозов, поэтому сумма приёмов по
                нозологиям может превышать общее количество уникальных приёмов.
            </p>
            <NosologiesTable data={nosologies} />
        </div>
    );
}
