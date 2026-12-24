import { getExcelDataset } from "@/lib/excelDataset/cache";
import {
    fingerprintPriceCatalog,
    getOrganizationPriceFingerprint,
    setOrganizationPriceCatalog,
} from "@/lib/analytics/finance/organizationPriceCatalog.js";

let loadedFingerprint: string | null = null;
let loading: Promise<void> | null = null;

/**
 * Load organization service catalogs into the shared in-memory price index.
 * Safe to call repeatedly; rebuilds only when Excel dataset identity changes.
 */
export async function ensureExcelOrganizationPriceCatalogs(): Promise<void> {
    const dataset = await getExcelDataset();
    const fingerprint = `${dataset.loadedAt}:${dataset.organizations
        .map((org) => `${org.organizationKey}:${org.services.length}`)
        .join("|")}`;

    if (loadedFingerprint === fingerprint) {
        return;
    }
    if (loading) {
        await loading;
        if (loadedFingerprint === fingerprint) return;
    }

    loading = Promise.resolve().then(() => {
        for (const org of dataset.organizations) {
            const services = org.services.map((service) => ({
                id: service.id,
                code: service.code,
                name: service.displayName || service.name,
                originalName: service.name,
                normalizedName: service.normalizedName,
                newName: service.newName,
                displayName: service.displayName,
                price: service.price,
            }));
            setOrganizationPriceCatalog(
                org.organizationKey,
                services,
                fingerprintPriceCatalog(services)
            );
        }
        loadedFingerprint = fingerprint;
    });

    try {
        await loading;
    } finally {
        loading = null;
    }
}

export function readOrganizationPriceFingerprint(organizationKey: string | null | undefined) {
    return getOrganizationPriceFingerprint(organizationKey);
}

export function resetExcelOrganizationPriceCatalogsForTests() {
    loadedFingerprint = null;
    loading = null;
}
