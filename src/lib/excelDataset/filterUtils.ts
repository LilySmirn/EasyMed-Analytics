import { ORGANIZATION_META, type OrganizationKey } from "@/lib/excelDataset/types";

export function parseListParam(value: string | null | undefined): string[] {
    if (!value) return [];
    return value
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item && item !== "all");
}

export function resolveOrganizationKeysFromBranch(
    branch: string | null | undefined
): OrganizationKey[] | null {
    const values = parseListParam(branch);
    if (values.length === 0) return null;

    const keys: OrganizationKey[] = [];

    for (const value of values) {
        const normalized = value.toLowerCase();
        if (
            value === ORGANIZATION_META.organization1.branchValue ||
            value === ORGANIZATION_META.organization1.organizationLabel ||
            normalized === "organization1" ||
            normalized === "org1" ||
            normalized === "филиал 1" ||
            normalized === "организация 1"
        ) {
            keys.push("organization1");
            continue;
        }

        if (
            value === ORGANIZATION_META.organization2.branchValue ||
            value === ORGANIZATION_META.organization2.organizationLabel ||
            normalized === "organization2" ||
            normalized === "org2" ||
            normalized === "филиал 2" ||
            normalized === "организация 2"
        ) {
            keys.push("organization2");
        }
    }

    return keys.length > 0 ? Array.from(new Set(keys)) : null;
}

export function matchesVisitType(
    visitType: string,
    filterType: string | null | undefined
): boolean {
    const values = parseListParam(filterType);
    if (values.length === 0) return true;

    return values.some((value) => {
        if (value === "first" || value === "primary") {
            return visitType === "primary";
        }
        if (value === "second" || value === "repeated" || value === "repeat") {
            return visitType === "repeated" || visitType === "repeat";
        }
        return visitType === value;
    });
}

export function matchesSpecialty(
    position: string | null | undefined,
    specialty: string | null | undefined
): boolean {
    const values = parseListParam(specialty);
    if (values.length === 0) return true;

    const normalizedPosition = (position ?? "").trim().toLowerCase();
    return values.some((value) => {
        const normalizedValue = value.trim().toLowerCase();
        return (
            normalizedPosition === normalizedValue ||
            normalizedPosition.includes(normalizedValue)
        );
    });
}

export function formatEmployeeLabel(position: string, sourceId: string): string {
    const safePosition = position.trim() || "Сотрудник";
    return `${safePosition} (ID ${sourceId})`;
}
