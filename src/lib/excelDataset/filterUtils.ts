import {
    matchesSpecialty as matchSpecialtyPrimitive,
    matchesVisitType as matchVisitTypePrimitive,
    parseListParam as parseListParamPrimitive,
    resolveOrganizationKeysFromBranch as resolveOrganizationKeysPrimitive,
} from "@/lib/analytics/filters";
import { ORGANIZATION_META, type OrganizationKey } from "@/lib/excelDataset/types";

/** @deprecated Prefer importing from `@/lib/analytics/filters` — kept for existing call sites. */
export function parseListParam(value: string | null | undefined): string[] {
    return parseListParamPrimitive(value);
}

/** @deprecated Prefer importing from `@/lib/analytics/filters`. */
export function resolveOrganizationKeysFromBranch(
    branch: string | null | undefined
): OrganizationKey[] | null {
    const keys = resolveOrganizationKeysPrimitive(branch);
    return keys as OrganizationKey[] | null;
}

/** @deprecated Prefer importing from `@/lib/analytics/filters`. */
export function matchesVisitType(
    visitType: string,
    filterType: string | null | undefined
): boolean {
    return matchVisitTypePrimitive(visitType, filterType);
}

/** @deprecated Prefer importing from `@/lib/analytics/filters`. */
export function matchesSpecialty(
    position: string | null | undefined,
    specialty: string | null | undefined
): boolean {
    return matchSpecialtyPrimitive(position, specialty);
}

export function formatEmployeeLabel(position: string, sourceId: string): string {
    const safePosition = position.trim() || "Сотрудник";
    return `${safePosition} (ID ${sourceId})`;
}

export function getOrganizationLabel(organizationKey: OrganizationKey): string {
    return ORGANIZATION_META[organizationKey].organizationLabel;
}
