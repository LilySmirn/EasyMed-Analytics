import fs from "fs";
import { formatOrganizationFilterStats } from "@/lib/excelDataset/filterAnalytical";
import { loadExcelDatasetFromDisk } from "@/lib/excelDataset/load";
import { getOrganizationExcelPath, parseAllowedOrganizations } from "@/lib/excelDataset/paths";
import type { ExcelDataset, OrganizationKey } from "@/lib/excelDataset/types";

type CacheState = {
    dataset: ExcelDataset | null;
    loading: Promise<ExcelDataset> | null;
    organizationKeysKey: string;
    sourceFingerprint: string;
};

const GLOBAL_CACHE_KEY = "__easymedExcelDatasetCache__";

type GlobalWithExcelCache = typeof globalThis & {
    [GLOBAL_CACHE_KEY]?: CacheState;
};

/**
 * Process-wide cache. Module-level state is unreliable in Next.js: each API route
 * can get its own module instance on first compile (dev) / HMR, which re-reads Excel.
 * globalThis keeps one cache for the Node process.
 */
function getCacheState(): CacheState {
    const globalStore = globalThis as GlobalWithExcelCache;
    if (!globalStore[GLOBAL_CACHE_KEY]) {
        globalStore[GLOBAL_CACHE_KEY] = {
            dataset: null,
            loading: null,
            organizationKeysKey: "",
            sourceFingerprint: "",
        };
    }
    return globalStore[GLOBAL_CACHE_KEY]!;
}

function organizationsKey(keys: OrganizationKey[]): string {
    return [...keys].sort().join(",");
}

/** Invalidate when Excel files or ALLOWED_ORGANIZATIONS change. */
function buildSourceFingerprint(keys: OrganizationKey[]): string {
    const filePart = keys
        .map((key) => {
            const filePath = getOrganizationExcelPath(key);
            try {
                const stats = fs.statSync(filePath);
                return `${key}:${stats.mtimeMs}:${stats.size}`;
            } catch {
                return `${key}:missing`;
            }
        })
        .join("|");

    return `${organizationsKey(keys)}::${filePart}`;
}

export function getDataPeriodFromDataset(dataset: ExcelDataset): {
    from: string | null;
    to: string | null;
} {
    const dates = dataset.organizations
        .flatMap((org) => org.visits.map((visit) => visit.dateIso))
        .filter(Boolean)
        .sort();

    return {
        from: dates[0] ?? null,
        to: dates[dates.length - 1] ?? null,
    };
}

export async function getExcelDataset(): Promise<ExcelDataset> {
    const cache = getCacheState();
    const allowed = parseAllowedOrganizations();
    const key = organizationsKey(allowed);
    const fingerprint = buildSourceFingerprint(allowed);

    if (
        cache.dataset &&
        cache.organizationKeysKey === key &&
        cache.sourceFingerprint === fingerprint
    ) {
        return cache.dataset;
    }

    if (
        cache.loading &&
        cache.organizationKeysKey === key &&
        cache.sourceFingerprint === fingerprint
    ) {
        return cache.loading;
    }

    cache.organizationKeysKey = key;
    cache.sourceFingerprint = fingerprint;
    cache.dataset = null;

    const loadPromise = Promise.resolve()
        .then(() => {
            console.log("[excelDataset] loading Excel files into memory...", {
                organizations: allowed,
                fingerprint,
            });
            const startedAt = Date.now();
            const dataset = loadExcelDatasetFromDisk(allowed);
            console.log("[excelDataset] loaded", {
                loadedAt: dataset.loadedAt,
                totalMs: Date.now() - startedAt,
                organizations: dataset.organizations.map((org) => ({
                    key: org.organizationKey,
                    employees: org.employees.length,
                    services: org.services.length,
                    visits: org.visits.length,
                    visitServices: org.visitServices.length,
                    visitMkb: org.visitMkb.length,
                })),
            });
            console.log(
                "[excelDataset] ICD filter diagnostics (analytical dataset)",
                dataset.filterStats.map(formatOrganizationFilterStats)
            );

            // Ignore stale completions if a newer load superseded this one.
            if (cache.sourceFingerprint === fingerprint) {
                cache.dataset = dataset;
            }
            return dataset;
        })
        .catch((error) => {
            if (cache.loading === loadPromise) {
                cache.dataset = null;
                cache.sourceFingerprint = "";
            }
            throw error;
        })
        .finally(() => {
            if (cache.loading === loadPromise) {
                cache.loading = null;
            }
        });

    cache.loading = loadPromise;
    return loadPromise;
}

export function clearExcelDatasetCache(): void {
    const cache = getCacheState();
    cache.dataset = null;
    cache.loading = null;
    cache.organizationKeysKey = "";
    cache.sourceFingerprint = "";
}

export function getExcelDatasetCacheInfo() {
    const cache = getCacheState();
    const dataset = cache.dataset;

    return {
        loaded: Boolean(dataset),
        loading: Boolean(cache.loading),
        loadedAt: dataset?.loadedAt ?? null,
        organizationKeys: cache.organizationKeysKey
            ? cache.organizationKeysKey.split(",").filter(Boolean)
            : [],
        filterStats: dataset?.filterStats ?? null,
        dataPeriod: dataset ? getDataPeriodFromDataset(dataset) : null,
        sourceFingerprint: cache.sourceFingerprint || null,
    };
}
