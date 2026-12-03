import path from "path";
import { ORGANIZATION_META, type OrganizationKey } from "@/lib/excelDataset/types";

export function getClinicImportDir(): string {
    return path.join(process.cwd(), "data", "clinic-import");
}

export function getOrganizationExcelPath(organizationKey: OrganizationKey): string {
    return path.join(getClinicImportDir(), ORGANIZATION_META[organizationKey].fileName);
}

export function parseAllowedOrganizations(
    raw = process.env.ALLOWED_ORGANIZATIONS
): OrganizationKey[] {
    const allKeys = Object.keys(ORGANIZATION_META) as OrganizationKey[];

    if (!raw || !raw.trim()) {
        return allKeys;
    }

    const requested = raw
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);

    const mapped = requested
        .map((item) => {
            if (item === "organization1" || item === "org1" || item === "1") {
                return "organization1" as OrganizationKey;
            }
            if (item === "organization2" || item === "org2" || item === "2") {
                return "organization2" as OrganizationKey;
            }
            return null;
        })
        .filter((item): item is OrganizationKey => item != null);

    return mapped.length > 0 ? Array.from(new Set(mapped)) : allKeys;
}
