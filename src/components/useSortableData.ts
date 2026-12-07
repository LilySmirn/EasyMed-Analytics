import { useMemo, useState } from "react";

export interface SortConfig {
    key: string;
    direction: "asc" | "desc";
}

function safeGetItem(key: string) {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(key);
}

function safeSetItem(key: string, value: string) {
    if (typeof window === "undefined") return;
    localStorage.setItem(key, value);
}

export function useSortableData<T>(
    items: T[],
    storageName: string,
    initialSort?: SortConfig
) {
    const [sortConfig, setSortConfig] = useState<SortConfig | null>(() => {
        const stored = safeGetItem(storageName);
        return stored ? JSON.parse(stored) : initialSort ?? null;
    });

    const sortedItems = useMemo(() => {
        if (!sortConfig) return items;

        return [...items].sort((a, b) => {
            const valA = a[sortConfig.key as keyof T];
            const valB = b[sortConfig.key as keyof T];

            if (typeof valA === "string" && typeof valB === "string") {
                return sortConfig.direction === "asc"
                    ? valA.localeCompare(valB)
                    : valB.localeCompare(valA);
            }

            const aIsNumber = typeof valA === "number" && Number.isFinite(valA);
            const bIsNumber = typeof valB === "number" && Number.isFinite(valB);

            // Keep unresolved/async nulls after numeric values so sorting stays stable
            // while OUKR / assignability metrics load.
            if (aIsNumber && bIsNumber) {
                return sortConfig.direction === "asc"
                    ? (valA as number) - (valB as number)
                    : (valB as number) - (valA as number);
            }
            if (aIsNumber && !bIsNumber) return -1;
            if (!aIsNumber && bIsNumber) return 1;

            return 0;
        });
    }, [items, sortConfig]);

    const requestSort = (key: string) => {
        let direction: "asc" | "desc" = "asc";

        if (sortConfig?.key === key) {
            direction = sortConfig.direction === "asc" ? "desc" : "asc";
        }

        const next = { key, direction };
        setSortConfig(next);
        safeSetItem(storageName, JSON.stringify(next));
    };

    return { items: sortedItems, requestSort, sortConfig };
}
