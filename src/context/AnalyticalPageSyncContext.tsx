"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFilters, type FiltersState, type FilterStateValue } from "@/context/FiltersContext";
import { dataGateway } from "@/lib/dataGateway";
import {
    applyNavigationOverlayToDisplayedFilters,
    applyNavigationOverlayToRequestFilters,
    buildNavigationFilterOverlay,
    organizationBranchFromDoctorId,
    parseAnalyticalPageContext,
    resolveClearFiltersHref,
    resolveTopFilterNavigation,
    type NavigationFilterOverlay,
} from "@/lib/analytics/filters/pageContext";
import type { AnalyticalPageContext } from "@/lib/analytics/filters/types";
import { ORGANIZATION_META, type OrganizationKey } from "@/lib/excelDataset/types";

type DoctorFilterMeta = {
    id: string;
    specialty: string | null;
    branch: string | null;
};

interface AnalyticalPageSyncContextType {
    pageContext: AnalyticalPageContext;
    overlay: NavigationFilterOverlay;
    displayedFilters: FiltersState;
    requestFilters: FiltersState;
    catalogFilters: FiltersState;
    drawerFilters: FiltersState;
    doctorMetaReady: boolean;
    setSyncedFilter: (key: string, value: FilterStateValue) => void;
    clearSyncedFilters: () => void;
}

const EMPTY_OVERLAY: NavigationFilterOverlay = {
    doctorIds: [],
    specialties: [],
    branches: [],
};

const AnalyticalPageSyncContext = createContext<AnalyticalPageSyncContextType | null>(null);

function branchFromOrganizationKey(organizationKey: string | null | undefined): string | null {
    if (!organizationKey) return null;
    const meta = ORGANIZATION_META[organizationKey as OrganizationKey];
    return meta?.branchValue ?? null;
}

function toFiltersState(value: Record<string, string | string[] | undefined>): FiltersState {
    const next: FiltersState = {};
    for (const [key, item] of Object.entries(value)) {
        if (item !== undefined) {
            next[key] = item;
        }
    }
    return next;
}

export function AnalyticalPageSyncProvider({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const router = useRouter();
    const { filters, setFilter, clearFilters } = useFilters();
    const dataSource = dataGateway.getClientDataSource();

    const pageContext = useMemo(
        () => parseAnalyticalPageContext(pathname, searchParams),
        [pathname, searchParams]
    );

    const doctorId = pageContext.doctorId ?? null;
    const [doctorMeta, setDoctorMeta] = useState<DoctorFilterMeta | null>(null);
    const [doctorMetaReady, setDoctorMetaReady] = useState(!doctorId);

    useEffect(() => {
        if (!doctorId) {
            setDoctorMeta(null);
            setDoctorMetaReady(true);
            return;
        }

        let cancelled = false;
        setDoctorMetaReady(false);

        const fallbackMeta: DoctorFilterMeta = {
            id: doctorId,
            specialty: pageContext.specialty ?? null,
            branch: organizationBranchFromDoctorId(doctorId),
        };
        setDoctorMeta(fallbackMeta);

        async function resolveDoctorMeta(activeDoctorId: string) {
            try {
                if (dataSource === "excel") {
                    const employee = await dataGateway.getEmployeeById(activeDoctorId);
                    if (cancelled) return;
                    setDoctorMeta({
                        id: employee.id || activeDoctorId,
                        specialty: employee.position?.trim() || pageContext.specialty || null,
                        branch:
                            branchFromOrganizationKey(employee.organizationKey) ??
                            organizationBranchFromDoctorId(employee.id || activeDoctorId),
                    });
                    return;
                }

                const doctors = await dataGateway.getDoctors();
                if (cancelled) return;
                const doctor = doctors.find((item) => item.id === activeDoctorId);
                setDoctorMeta({
                    id: activeDoctorId,
                    specialty: doctor?.profession?.trim() || pageContext.specialty || null,
                    branch: organizationBranchFromDoctorId(activeDoctorId),
                });
            } catch {
                if (!cancelled) {
                    setDoctorMeta(fallbackMeta);
                }
            } finally {
                if (!cancelled) {
                    setDoctorMetaReady(true);
                }
            }
        }

        void resolveDoctorMeta(doctorId);

        return () => {
            cancelled = true;
        };
    }, [dataSource, doctorId, pageContext.specialty]);

    const overlay = useMemo(
        () =>
            buildNavigationFilterOverlay({
                pageContext,
                doctorMeta,
            }),
        [doctorMeta, pageContext]
    );

    const displayedFilters = useMemo(
        () => toFiltersState(applyNavigationOverlayToDisplayedFilters(filters, overlay)),
        [filters, overlay]
    );

    const requestFilters = useMemo(
        () =>
            toFiltersState(
                applyNavigationOverlayToRequestFilters(filters, overlay, {
                    overlaySpecialty: overlay.specialties.length > 0,
                    overlayBranch: overlay.branches.length > 0,
                    omitDoctor: Boolean(pageContext.doctorId),
                })
            ),
        [filters, overlay, pageContext.doctorId]
    );

    const catalogFilters = useMemo(
        () =>
            toFiltersState(
                applyNavigationOverlayToRequestFilters(filters, overlay, {
                    overlaySpecialty: overlay.specialties.length > 0,
                    overlayBranch: overlay.branches.length > 0,
                    omitDoctor: true,
                })
            ),
        [filters, overlay]
    );

    const drawerFilters = useMemo(() => {
        const next = applyNavigationOverlayToRequestFilters(filters, overlay, {
            // Keep specialty switching aligned with URL specialty context only.
            overlaySpecialty: Boolean(pageContext.specialty),
            overlayBranch: overlay.branches.length > 0,
            omitDoctor: true,
        });
        return toFiltersState(next);
    }, [filters, overlay, pageContext.specialty]);

    const setSyncedFilter = useCallback(
        (key: string, value: FilterStateValue) => {
            const nextDisplayed = {
                ...displayedFilters,
                [key]: value,
            };

            setFilter(key, value);

            const href = resolveTopFilterNavigation({
                pathname,
                pageContext,
                overlay,
                nextDisplayedFilters: nextDisplayed,
                changedKey: key,
            });

            if (!href) return;

            const currentQuery = searchParams.toString();
            const currentHref = currentQuery ? `${pathname}?${currentQuery}` : pathname;
            if (href !== currentHref) {
                router.push(href);
            }
        },
        [displayedFilters, overlay, pageContext, pathname, router, searchParams, setFilter]
    );

    const clearSyncedFilters = useCallback(() => {
        clearFilters();
        const href = resolveClearFiltersHref(pathname, pageContext);
        if (href) {
            router.push(href);
        }
    }, [clearFilters, pageContext, pathname, router]);

    const value = useMemo(
        () => ({
            pageContext,
            overlay: overlay ?? EMPTY_OVERLAY,
            displayedFilters,
            requestFilters,
            catalogFilters,
            drawerFilters,
            doctorMetaReady,
            setSyncedFilter,
            clearSyncedFilters,
        }),
        [
            catalogFilters,
            clearSyncedFilters,
            displayedFilters,
            doctorMetaReady,
            drawerFilters,
            overlay,
            pageContext,
            requestFilters,
            setSyncedFilter,
        ]
    );

    return (
        <AnalyticalPageSyncContext.Provider value={value}>
            {children}
        </AnalyticalPageSyncContext.Provider>
    );
}

export function useAnalyticalPageSync() {
    const context = useContext(AnalyticalPageSyncContext);
    const filtersContext = useFilters();

    if (context) {
        return context;
    }

    return {
        pageContext: {},
        overlay: EMPTY_OVERLAY,
        displayedFilters: filtersContext.filters,
        requestFilters: filtersContext.filters,
        catalogFilters: filtersContext.filters,
        drawerFilters: filtersContext.filters,
        doctorMetaReady: true,
        setSyncedFilter: filtersContext.setFilter,
        clearSyncedFilters: filtersContext.clearFilters,
    };
}
