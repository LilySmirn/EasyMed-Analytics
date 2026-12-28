'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AppointmentsTable, Appointment } from '@/components/AppointmentsTable';
import { BackButton } from "@/components/BackButton";
import { StickyPageHeader } from "@/components/StickyPageHeader";
import { InlineDrawerItem, useInlineDrawer } from "@/context/InlineDrawerContext";
import { useFilters } from "@/context/FiltersContext";
import { useAnalyticalPageSync } from "@/context/AnalyticalPageSyncContext";
import { Doctor } from "@/components/DoctorsTable/DoctorsTable";
import { NosologyDoctor } from "@/components/NosologyDoctorsTable";
import { Specialty } from "@/components/SpecialtiesTable/SpecialtiesTable";
import { applyFilters, FilterValue } from "@/utils/applyFilters";
import { ExcelDataPeriodHint } from "@/components/ExcelDataPeriodHint";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway, type ExcelEmployeeListItem } from "@/lib/dataGateway";
import { formatEmployeeLabel } from "@/lib/excelDataset/filterUtils";
import {
    pollOukrEnrichment,
    readOukrFields,
} from "@/lib/analytics/client/oukrEnrichment";
import type { AnalyticalGroupRow } from "@/lib/analytics/service/types";
import { normalizeAnalyticalDisplayStatus } from "@/lib/analytics/display/formatAnalyticalMetricDisplay.js";

function mergeAppointmentOukr(
    rows: Appointment[],
    groups: AnalyticalGroupRow[]
): Appointment[] {
    if (groups.length === 0) return rows;
    const byVisit = new Map<string, AnalyticalGroupRow>();
    for (const group of groups) {
        const visitId = group.labels.visitId || group.key;
        if (!visitId) continue;
        byVisit.set(visitId, group);
    }

    return rows.map((row) => {
        const group = byVisit.get(row.id);
        if (!group) return row;
        const fields = readOukrFields(group);
        const status = normalizeAnalyticalDisplayStatus(fields.status);
        const revenuePatch = {
            revenue: null,
            revenueValue: fields.actualRevenue,
            revenueStatus:
                normalizeAnalyticalDisplayStatus(fields.actualRevenueStatus) ?? "pending",
            revenueCoverage: fields.actualRevenueCoverage,
            potentialRevenue: fields.potentialRevenue,
            potentialRevenueStatus:
                normalizeAnalyticalDisplayStatus(fields.potentialRevenueStatus) ?? "pending",
            potentialRevenueCoverage: fields.potentialRevenueCoverage,
            lostRevenueValue: fields.lostRevenue,
        };
        if (status === "pending" && fields.oukr == null && fields.assignability == null) {
            return {
                ...row,
                ...revenuePatch,
                oukrStatus: "pending",
                oukrCoverage: fields.coverage,
            };
        }
        return {
            ...row,
            ...revenuePatch,
            requiredServices: fields.oukr,
            assignedRequired: fields.matchedRequired,
            assignmentPercent: fields.assignability,
            oukrStatus: status ?? "pending",
            oukrCoverage: fields.coverage,
        };
    });
}

function finalizeUnresolvedAppointmentOukr(rows: Appointment[]): Appointment[] {
    return rows.map((row) => {
        if (row.oukrStatus !== "pending") return row;
        return {
            ...row,
            requiredServices: null,
            assignedRequired: null,
            assignmentPercent: null,
            lostRevenueValue: null,
            revenue: null,
            revenueValue: null,
            revenueStatus: row.revenueStatus === "pending" ? "error" : row.revenueStatus,
            potentialRevenue: null,
            potentialRevenueStatus:
                row.potentialRevenueStatus === "pending" ? "error" : row.potentialRevenueStatus,
            oukrStatus: "error",
            oukrCoverage: row.oukrCoverage ?? null,
        };
    });
}

type DrawerDoctor = Doctor & { city?: string; department?: string };

const DEFAULT_PAGE_SIZE = 50;

export default function AppointmentsPageInner() {
    const searchParams = useSearchParams();
    const doctorId = searchParams.get('id');
    const nosologyId = searchParams.get('nosology');
    const specialtyName = searchParams.get('specialty');

    const [appointments, setAppointments] = useState<Appointment[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [sortKey, setSortKey] = useState<"date" | "number">("date");
    const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
    const [loading, setLoading] = useState(Boolean(doctorId));
    const [doctorName, setDoctorName] = useState<string | null>(null);
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());
    const [sourceReady] = useState(true);
    const oukrRequestIdRef = useRef(0);

    const { setItems, setCurrentId } = useInlineDrawer();
    const { dateRange, filtersReady } = useFilters();
    const { requestFilters, drawerFilters, doctorMetaReady, overlay, pageContext } =
        useAnalyticalPageSync();

    // User TopFilters stay in FiltersContext. Drill-down doctor / specialty / nosology
    // stay in the URL and are overlaid for display via AnalyticalPageContext.

    useEffect(() => {
        if (doctorId) {
            setCurrentId(doctorId);
            return;
        }

        if (specialtyName) {
            setCurrentId(specialtyName);
            return;
        }

        setCurrentId(null);
    }, [doctorId, setCurrentId, specialtyName]);

    useEffect(() => {
        setPage(1);
    }, [doctorId, requestFilters, dateRange, nosologyId, specialtyName]);

    const handleSortChange = useCallback((key: string) => {
        const normalizedKey = key === "number" ? "number" : "date";
        setPage(1);
        setSortKey((currentKey) => {
            if (currentKey === normalizedKey) {
                setSortOrder((currentOrder) => (currentOrder === "asc" ? "desc" : "asc"));
                return currentKey;
            }
            setSortOrder("asc");
            return normalizedKey;
        });
    }, []);

    const loadAppointments = useCallback(async () => {
        if (!doctorId || !sourceReady || !filtersReady || !doctorMetaReady) return;

        setLoading(true);
        const requestId = ++oukrRequestIdRef.current;

        try {
            const filtersWithoutDoctor = { ...requestFilters, doctor: [] as string[] };
            const contextSpecialty = pageContext.specialty ?? overlay.specialties[0] ?? null;

            const url = buildUrlWithTopFilters("/api/appointments", filtersWithoutDoctor, {
                dateRange,
                extraParams: {
                    doctorId,
                    page,
                    pageSize: DEFAULT_PAGE_SIZE,
                    sort: sortKey,
                    order: sortOrder,
                    ...(nosologyId ? { nosology: nosologyId } : {}),
                    ...(contextSpecialty ? { specialty: contextSpecialty } : {}),
                },
            });

            const result = await dataGateway.getAppointmentsPage(url);
            if (requestId !== oukrRequestIdRef.current) return;
            setAppointments(result.items);
            setTotal(result.total);
            setLoading(false);

            if (dataSource === "excel" && result.items.length > 0) {
                const visitIds = result.items.map((item) => item.id);
                const pollResult = await pollOukrEnrichment({
                    filters: filtersWithoutDoctor,
                    dateRange,
                    groupBy: "visit",
                    grain: "visit",
                    visitIds,
                    responseKeys: visitIds,
                    contextDoctorId: doctorId,
                    contextNosology: nosologyId,
                    contextSpecialty,
                    onChunk: (payload) => {
                        if (requestId !== oukrRequestIdRef.current) return;
                        setAppointments((prev) => mergeAppointmentOukr(prev, payload.groups));
                    },
                    onGiveUp: () => {
                        if (requestId !== oukrRequestIdRef.current) return;
                        setAppointments((prev) => finalizeUnresolvedAppointmentOukr(prev));
                    },
                    shouldCancel: () => requestId !== oukrRequestIdRef.current,
                });

                if (pollResult !== "cancelled" && requestId === oukrRequestIdRef.current) {
                    setAppointments((prev) => finalizeUnresolvedAppointmentOukr(prev));
                }
            }
        } catch {
            if (requestId === oukrRequestIdRef.current) {
                setAppointments([]);
                setTotal(0);
                setLoading(false);
            }
        }
    }, [
        dataSource,
        dateRange,
        doctorId,
        doctorMetaReady,
        filtersReady,
        nosologyId,
        overlay.specialties,
        page,
        pageContext.specialty,
        requestFilters,
        sortKey,
        sortOrder,
        sourceReady,
    ]);

    useEffect(() => {
        void loadAppointments();
        return () => {
            oukrRequestIdRef.current += 1;
        };
    }, [loadAppointments]);

    useEffect(() => {
        if (!doctorId || !sourceReady) {
            setDoctorName(null);
            return;
        }

        let cancelled = false;

        async function resolveDoctorName(activeDoctorId: string) {
            if (dataSource === "excel") {
                try {
                    const employee = await dataGateway.getEmployeeById(activeDoctorId);
                    if (!cancelled) {
                        setDoctorName(
                            employee
                                ? formatEmployeeLabel(employee.position, employee.sourceId)
                                : `сотрудник ${activeDoctorId}`
                        );
                    }
                } catch {
                    if (!cancelled) {
                        setDoctorName(`сотрудник ${activeDoctorId}`);
                    }
                }
                return;
            }

            try {
                const data = await dataGateway.getDoctors(
                    buildUrlWithTopFilters('/api/doctors', requestFilters, { dateRange })
                );
                const doctor = data.find((item) => item.id === activeDoctorId);
                if (!cancelled) {
                    setDoctorName(doctor?.fullName ?? null);
                }
            } catch {
                if (!cancelled) {
                    setDoctorName(null);
                }
            }
        }

        void resolveDoctorName(doctorId);

        return () => {
            cancelled = true;
        };
    }, [dataSource, dateRange, doctorId, requestFilters, sourceReady]);

    useEffect(() => {
        if (!sourceReady || !filtersReady || (doctorId && !doctorMetaReady)) return;

        let cancelled = false;

        async function loadDrawerItems() {
            if (dataSource === "excel") {
                try {
                    // Keep doctor list independent from the currently opened doctor.
                    // Date filters apply to visits; org / URL specialty still scope the catalog.
                    const filtersForDrawer = drawerFilters;

                    if (nosologyId) {
                        // Full export period for the nosology doctor catalog; org/specialty still apply.
                        const doctors = await dataGateway.getNosologyDoctors(
                            encodeURIComponent(nosologyId),
                            buildUrlWithTopFilters(
                                `/api/nosologies/${encodeURIComponent(nosologyId)}/doctors`,
                                filtersForDrawer
                            )
                        );
                        if (cancelled) return;

                        const drawerItems: InlineDrawerItem[] = doctors.map(
                            (doctor: NosologyDoctor) => ({
                                id: doctor.id,
                                name: doctor.name,
                                url: {
                                    pathname: "/appointments",
                                    query: {
                                        id: doctor.id,
                                        nosology: nosologyId,
                                        ...(specialtyName ? { specialty: specialtyName } : {}),
                                    },
                                },
                            })
                        );

                        setItems(drawerItems);
                        return;
                    }

                    const url = buildUrlWithTopFilters('/api/employees', filtersForDrawer);
                    const employees = await dataGateway.getEmployees(url);
                    if (cancelled) return;

                    const drawerItems: InlineDrawerItem[] = employees.map(
                        (employee: ExcelEmployeeListItem) => ({
                            id: employee.id,
                            name: employee.label,
                            url: {
                                pathname: '/appointments',
                                query: {
                                    id: employee.id,
                                    ...(specialtyName ? { specialty: specialtyName } : {}),
                                },
                            },
                        })
                    );

                    setItems(drawerItems);
                } catch (error) {
                    console.error('[AppointmentsPageInner] Failed to load excel employees', error);
                    if (!cancelled) {
                        setItems([]);
                    }
                }
                return;
            }

            if (nosologyId) {
                dataGateway.getNosologyDoctors(
                    encodeURIComponent(nosologyId),
                    buildUrlWithTopFilters(
                        `/api/nosologies/${encodeURIComponent(nosologyId)}/doctors`,
                        drawerFilters,
                        {
                            dateRange,
                        }
                    )
                ).then((data: NosologyDoctor[]) => {
                    if (cancelled) return;

                    const drawerItems: InlineDrawerItem[] = data.map((doctor) => ({
                        id: doctor.id,
                        name: doctor.name,
                        url: {
                            pathname: '/appointments',
                            query: {
                                id: doctor.id,
                                nosology: nosologyId,
                            },
                        },
                    }));

                    setItems(drawerItems);
                });

                return;
            }

            if (specialtyName) {
                dataGateway
                    .getSpecialties(
                        buildUrlWithTopFilters('/api/specialities', drawerFilters, { dateRange })
                    )
                    .then((data: Specialty[]) => {
                        if (cancelled) return;

                        const drawerItems: InlineDrawerItem[] = data.map((specialty) => ({
                            id: specialty.name,
                            name: specialty.name,
                            url: {
                                pathname: '/appointments',
                                query: { specialty: specialty.name },
                            },
                        }));

                        setItems(drawerItems);
                    });

                return;
            }

            dataGateway
                .getDoctors(buildUrlWithTopFilters('/api/doctors', drawerFilters, { dateRange }))
                .then((data: DrawerDoctor[]) => {
                    if (cancelled) return;

                    const drawerFiltered = applyFilters<DrawerDoctor>(data, drawerFilters, {
                        specialty: { field: "profession" },
                        type: {
                            custom: (item: DrawerDoctor, value: FilterValue) => {
                                if (value === "first") return item.primary > 0;
                                if (value === "second") return item.appointments - item.primary > 0;
                                return true;
                            },
                        },
                    });

                    const drawerItems: InlineDrawerItem[] = drawerFiltered.map((doc) => ({
                        id: doc.id,
                        name: doc.fullName,
                        url: `/appointments?id=${doc.id}`,
                    }));

                    setItems(drawerItems);
                });
        }

        void loadDrawerItems();

        return () => {
            cancelled = true;
        };
    }, [
        dataSource,
        dateRange,
        doctorId,
        doctorMetaReady,
        drawerFilters,
        filtersReady,
        nosologyId,
        setItems,
        sourceReady,
        specialtyName,
    ]);

    if (!doctorId) {
        return (
            <div className="px-4 py-6 sm:px-6 lg:px-4">
                <StickyPageHeader>
                    <div className="flex items-center gap-2">
                        <BackButton />
                        <h1 className="text-2xl font-bold">
                            {specialtyName
                                ? `Врачи специальности ${specialtyName}`
                                : "Приёмы"}
                        </h1>
                    </div>
                </StickyPageHeader>
                <p className="text-sm text-gray-600">Выберите врача из списка</p>
            </div>
        );
    }

    const tableLoading = loading || !sourceReady || !filtersReady || !doctorMetaReady;

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <StickyPageHeader>
                <div className="flex items-center gap-2">
                    <BackButton />
                    <h1 className="text-2xl font-bold">
                        Приёмы доктора {doctorName ?? `№${doctorId}`}
                    </h1>
                </div>
            </StickyPageHeader>

            {!tableLoading && dataSource === "excel" && total === 0 ? (
                <ExcelDataPeriodHint empty />
            ) : null}

            <AppointmentsTable
                data={appointments}
                total={total}
                page={page}
                pageSize={DEFAULT_PAGE_SIZE}
                onPageChange={setPage}
                sortConfig={{ key: sortKey, direction: sortOrder }}
                onSortChange={handleSortChange}
                loading={tableLoading}
            />
        </div>
    );
}
