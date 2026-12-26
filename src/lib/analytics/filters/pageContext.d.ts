import type { AnalyticalPageContext } from "./types";

export type NavigationFilterOverlay = {
    doctorIds: string[];
    specialties: string[];
    branches: string[];
};

export type DoctorFilterMeta = {
    id?: string | null;
    specialty?: string | null;
    branch?: string | null;
};

export type FilterMap = Record<string, string | string[] | undefined>;

export function asFilterList(value: unknown): string[];

export function sameFilterList(left: string[], right: string[]): boolean;

export function organizationBranchFromDoctorId(
    doctorId: string | null | undefined
): string | null;

export function isAnalyticalFilterSyncPath(pathname: string | null | undefined): boolean;

export function parseAnalyticalPageContext(
    pathname: string | null | undefined,
    search?:
        | URLSearchParams
        | { get?: (key: string) => string | null }
        | Record<string, string | null | undefined>
        | null
): AnalyticalPageContext;

export function hasDoctorPageContext(
    context: AnalyticalPageContext | null | undefined
): boolean;

export function hasSpecialtyPageContext(
    context: AnalyticalPageContext | null | undefined
): boolean;

export function buildNavigationFilterOverlay(input?: {
    pageContext?: AnalyticalPageContext | null;
    doctorMeta?: DoctorFilterMeta | null;
}): NavigationFilterOverlay;

export function applyNavigationOverlayToDisplayedFilters(
    userFilters: FilterMap | null | undefined,
    overlay: NavigationFilterOverlay | null | undefined
): FilterMap;

export function applyNavigationOverlayToRequestFilters(
    userFilters: FilterMap | null | undefined,
    overlay: NavigationFilterOverlay | null | undefined,
    options?: {
        overlaySpecialty?: boolean;
        overlayBranch?: boolean;
        omitDoctor?: boolean;
    }
): FilterMap;

export function buildDoctorListHref(
    pageContext: AnalyticalPageContext | null | undefined
): string;

export function buildDoctorAppointmentsHref(
    doctorId: string,
    pageContext: AnalyticalPageContext | null | undefined
): string;

export function resolveTopFilterNavigation(input?: {
    pathname?: string | null;
    pageContext?: AnalyticalPageContext | null;
    overlay?: NavigationFilterOverlay | null;
    nextDisplayedFilters?: FilterMap | null;
    changedKey?: string | null;
}): string | null;

export function resolveClearFiltersHref(
    pathname: string | null | undefined,
    pageContext: AnalyticalPageContext | null | undefined
): string | null;
