'use client';

import { useEffect, useRef, useState } from "react";
import { BackButton } from "@/components/BackButton";
import {
    NosologiesTable,
    Nosology,
    type NosologyOukrStatus,
} from "@/components/NosologiesTable/NosologiesTable";
import { useInlineDrawer } from "@/context/InlineDrawerContext";
import { useFilters } from "@/context/FiltersContext";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway } from "@/lib/dataGateway";

const OUKR_MAX_ROUNDS = 60;
const OUKR_MAX_STALL_ROUNDS = 4;
const OUKR_MAX_FINGERPRINT_RESETS = 6;

function mergeOukrMetrics(
    rows: Nosology[],
    metrics: Array<{
        mkbCode: string;
        oukr: number | null;
        oukrStatus: NosologyOukrStatus;
        oukrCoverage: NonNullable<Nosology["oukrCoverage"]>;
        assignedOUKRAvg: number | null;
    }>
): Nosology[] {
    if (metrics.length === 0) return rows;

    const byCode = new Map(metrics.map((metric) => [metric.mkbCode, metric]));

    return rows.map((row) => {
        const metric = byCode.get(row.id) ?? byCode.get(row.id.trim()) ?? null;
        if (!metric) return row;
        return {
            ...row,
            oukr: metric.oukr,
            oukrStatus: metric.oukrStatus,
            oukrCoverage: metric.oukrCoverage,
            assignedOUKRAvg: metric.assignedOUKRAvg,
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
                if (!needsOukr) return;

                const priority = data
                    .slice(0, 40)
                    .map((row) => row.id)
                    .join(",");

                let fingerprint: string | null = null;
                let fingerprintResets = 0;
                let stallRounds = 0;
                let lastReady = -1;

                for (let round = 0; round < OUKR_MAX_ROUNDS; round += 1) {
                    if (cancelled || requestId !== requestIdRef.current) return;

                    try {
                        const url = buildUrlWithTopFilters("/api/nosologies/oukr", filters, {
                            dateRange,
                            extraParams: { priority },
                        });
                        const payload = await dataGateway.getNosologiesOukr(url);
                        if (cancelled || requestId !== requestIdRef.current) return;

                        setNosologies((prev) => mergeOukrMetrics(prev, payload.metrics));

                        if (payload.progress.done) {
                            return;
                        }

                        if (
                            fingerprint != null &&
                            payload.progress.datasetFingerprint !== fingerprint
                        ) {
                            fingerprintResets += 1;
                            stallRounds = 0;
                            lastReady = -1;
                            if (fingerprintResets > OUKR_MAX_FINGERPRINT_RESETS) {
                                setNosologies((prev) => finalizeUnresolvedOukr(prev));
                                return;
                            }
                        }
                        fingerprint = payload.progress.datasetFingerprint;

                        const ready = payload.progress.contributionsReady;
                        if (ready > lastReady) {
                            stallRounds = 0;
                        } else {
                            // No new contributions — including cold-cache loss with zero work.
                            stallRounds += 1;
                        }
                        lastReady = ready;

                        if (stallRounds >= OUKR_MAX_STALL_ROUNDS) {
                            setNosologies((prev) => finalizeUnresolvedOukr(prev));
                            return;
                        }
                    } catch (error) {
                        console.error("[NosologiesPage] Failed to load OUKR chunk", error);
                        stallRounds += 1;
                        if (stallRounds >= OUKR_MAX_STALL_ROUNDS) {
                            setNosologies((prev) => finalizeUnresolvedOukr(prev));
                            return;
                        }
                    }
                }

                setNosologies((prev) => finalizeUnresolvedOukr(prev));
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
