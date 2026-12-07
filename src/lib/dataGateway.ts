import type { Doctor } from "@/components/DoctorsTable/DoctorsTable";
import type { Nosology } from "@/components/NosologiesTable/NosologiesTable";
import type { NosologyDoctor } from "@/components/NosologyDoctorsTable";
import type { Specialty } from "@/components/SpecialtiesTable/SpecialtiesTable";
import type { Statistic } from "@/components/StatisticsTable";
import type { Appointment } from "@/components/AppointmentsTable";
import type { AppointmentDetail } from "@/components/AppointmentDetailsTable";
import type { AppointmentDetailsPayload } from "@/lib/clinicalRecommendations/types";
import {
    clearAllDatasetsFromIndexedDb,
    ensureDatasetInIndexedDb,
    extendDatasetInIndexedDb,
    getDatasetMeta,
    writeDatasetToIndexedDb,
} from "@/lib/indexedDbDatasetStore";
import type { IndexedDbDatasetPayload } from "@/lib/indexedDbDatasetTypes";
import {
    decideDateRangeCoverage,
    decideRefresh,
    getRefreshDateWindow,
    toDateOnlyIso,
} from "@/lib/indexedDbSyncStrategy";
import type { DateRange } from "react-day-picker";

type JsonValue = Record<string, unknown> | unknown[];

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, init);

    if (!response.ok) {
        throw new Error(`Request failed: ${response.status} (${url})`);
    }

    return response.json() as Promise<T>;
}

function toIsoDate(date: string): string {
    const [day, month, year] = date.split(".");

    if (!day || !month || !year) {
        return date;
    }

    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function parseMoney(value: unknown): number {
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : 0;
    }

    if (typeof value !== "string") {
        return 0;
    }

    const normalized = value.replace(/[^\d,-]/g, "").replace(",", ".");

    if (!normalized) {
        return 0;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
}

export type AppointmentSummary = {
    id: string;
    date?: string;
    number?: string;
    diagnosisType?: Array<{
        mkbCode: string;
        cr_id: string;
    }>;
};

type AppointmentDetailsMap = Record<string, AppointmentDetail[]>;

type DateWindow = {
    from: string;
    to: string;
};

type DataSourceInfo = {
    source: "mock" | "excel";
    datasetKey: string;
    dataPeriod?: { from: string | null; to: string | null } | null;
};

type GetDataSourceInfoOptions = {
    /** When true, server may load Excel to fill dataPeriod if cache is cold. */
    ensureLoaded?: boolean;
    /** Bypass client cache and re-fetch (e.g. after Excel warmed up). */
    refresh?: boolean;
};

type AppointmentsPageResult = {
    items: Appointment[];
    total: number;
    page: number;
    pageSize: number;
    source: string | null;
};

type ExcelEmployeeInfo = {
    id: string;
    sourceId: string;
    position: string;
    organizationId: string;
    organizationKey: string;
};

export type ExcelEmployeeListItem = {
    id: string;
    sourceId: string;
    position: string;
    label: string;
    organizationId: string;
    organizationKey: string;
    organizationLabel: string;
    visitCount: number;
    primaryCount: number;
    repeatedCount: number;
};

export type ExcelEmployeesResponse = {
    employees: ExcelEmployeeListItem[];
    specialties: Array<{ value: string; label: string }>;
    organizations: Array<{ value: string; label: string }>;
};

export type HomeMetricTotals = {
    visits: number;
    primaryVisits: number;
    repeatedVisits: number;
    revenue: number;
    averageCheck: number | null;
};

export type HomeLflMetric = {
    available: boolean;
    percent: number | null;
    currentValue: number | null;
    previousValue: number | null;
    absoluteChange: number | null;
    currentPeriod: { from: string; to: string } | null;
    previousPeriod: { from: string; to: string } | null;
    reason: string | null;
    reasonText: string | null;
};

export type ExcelHomeMetricsResponse = {
    source: "excel";
    totals: HomeMetricTotals;
    previousTotals: HomeMetricTotals | null;
    currentPeriod: { from: string; to: string } | null;
    previousPeriod: { from: string; to: string } | null;
    lfl: Record<string, HomeLflMetric>;
    byOrganization: Array<HomeMetricTotals & { organizationKey: string }>;
    availableCardTitles: string[];
    unavailableCardTitles: string[];
    descriptions: Record<string, string>;
};

export type MockHomeMetricsResponse = {
    source: "mock";
    rawCards: Record<
        string,
        {
            factValue: number;
            planValue?: number;
            lflValue?: number;
            rightFilterValue?: number;
            displayValue?: string;
            leftFilterCountDisplay?: string;
            description?: string;
        }
    >;
    lfl: Record<
        string,
        Record<
            string,
            {
                percent: number;
                count: number;
                variant?: "default" | "error" | "success" | "warning";
            }
        >
    >;
};

export type HomeMetricsResponse = ExcelHomeMetricsResponse | MockHomeMetricsResponse;

const MOCK_DATASET_KEY = "mock-dataset";
const EXCEL_DATASET_KEY = "excel-dataset";
const DATE_RANGE_STORAGE_KEY = "filters:dateRange";
const DATA_SOURCE_STORAGE_KEY = "dataSource:active";

let cachedDataSourceInfo: DataSourceInfo | null = null;
let dataSourceInfoInflightLight: Promise<DataSourceInfo> | null = null;
let dataSourceInfoInflightEnsure: Promise<DataSourceInfo> | null = null;

function getClientEnvDataSource(): "mock" | "excel" {
    const raw = (process.env.NEXT_PUBLIC_DATA_SOURCE ?? "mock").trim().toLowerCase();
    return raw === "excel" ? "excel" : "mock";
}

function hasDataPeriod(info: DataSourceInfo | null): boolean {
    return Boolean(info?.dataPeriod?.from && info.dataPeriod.to);
}

async function requestJsonWithHeaders<T>(
    url: string,
    init?: RequestInit
): Promise<{ data: T; headers: Headers }> {
    const response = await fetch(url, init);

    if (!response.ok) {
        throw new Error(`Request failed: ${response.status} (${url})`);
    }

    const data = (await response.json()) as T;
    return { data, headers: response.headers };
}

function getTodayIso(): string {
    return toDateOnlyIso(new Date());
}

function toLocalDateOnly(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function getStoredFilterFromDate(): Date | undefined {
    if (typeof window === "undefined") {
        return undefined;
    }

    const raw = localStorage.getItem(DATE_RANGE_STORAGE_KEY);

    if (!raw) {
        return undefined;
    }

    try {
        const parsed = JSON.parse(raw) as { from?: string } | null;
        if (!parsed?.from) {
            return undefined;
        }

        const parsedDate = new Date(parsed.from);
        if (Number.isNaN(parsedDate.getTime())) {
            return undefined;
        }

        return new Date(
            parsedDate.getFullYear(),
            parsedDate.getMonth(),
            parsedDate.getDate()
        );
    } catch {
        return undefined;
    }
}

function getDateRangeStartIso(dateRange: DateRange | undefined): string | undefined {
    if (!dateRange?.from || Number.isNaN(dateRange.from.getTime())) {
        return undefined;
    }

    return toDateOnlyIso(toLocalDateOnly(dateRange.from));
}

export const dataGateway = {
    /** Sync client hint from NEXT_PUBLIC_DATA_SOURCE (no network). */
    getClientDataSource(): "mock" | "excel" {
        return getClientEnvDataSource();
    },

    // Level 1: read current raw sources (mock routes now, backend later)
    async getDataSourceInfo(options: GetDataSourceInfoOptions = {}): Promise<DataSourceInfo> {
        const { ensureLoaded = false, refresh = false } = options;

        if (!refresh && cachedDataSourceInfo) {
            if (!ensureLoaded || hasDataPeriod(cachedDataSourceInfo)) {
                return cachedDataSourceInfo;
            }
        }

        if (!refresh) {
            if (ensureLoaded && dataSourceInfoInflightEnsure) {
                return dataSourceInfoInflightEnsure;
            }
            if (!ensureLoaded && dataSourceInfoInflightLight) {
                return dataSourceInfoInflightLight;
            }
            // A light in-flight request is enough when we only need mode/datasetKey.
            if (!ensureLoaded && dataSourceInfoInflightEnsure) {
                return dataSourceInfoInflightEnsure;
            }
        }

        const url = ensureLoaded ? "/api/data-source?ensureLoaded=1" : "/api/data-source";
        const request = requestJson<DataSourceInfo>(url).then((info) => {
            cachedDataSourceInfo = info;
            return info;
        });

        if (ensureLoaded) {
            dataSourceInfoInflightEnsure = request.finally(() => {
                dataSourceInfoInflightEnsure = null;
            });
            return dataSourceInfoInflightEnsure;
        }

        dataSourceInfoInflightLight = request.finally(() => {
            dataSourceInfoInflightLight = null;
        });
        return dataSourceInfoInflightLight;
    },

    getDoctors(url = "/api/doctors") {
        return requestJson<Doctor[]>(url);
    },

    getNosologies(url = "/api/nosologies") {
        return requestJson<Nosology[]>(url);
    },

    getNosologiesOukr(url = "/api/nosologies/oukr") {
        return requestJson<{
            metrics: Array<{
                mkbCode: string;
                oukr: number | null;
                oukrStatus: NonNullable<Nosology["oukrStatus"]>;
                oukrCoverage: NonNullable<Nosology["oukrCoverage"]>;
                assignedOUKRAvg: number | null;
            }>;
            progress: {
                datasetFingerprint: string;
                krReady: number;
                krTotal: number;
                contributionsReady: number;
                contributionsTotal: number;
                done: boolean;
                budgetExhausted: boolean;
            };
        }>(url, { cache: "no-store" });
    },

    getNosologyDoctors(nosologyId: string, url = `/api/nosologies/${nosologyId}/doctors`) {
        return requestJson<NosologyDoctor[]>(url);
    },

    getSpecialties(url = "/api/specialities") {
        return requestJson<Specialty[]>(url, { cache: "no-store" });
    },

    getStatistics(url = "/api/statistics") {
        return requestJson<Statistic[]>(url);
    },

    getAppointments(url = "/api/appointments") {
        return requestJson<Appointment[]>(url);
    },

    async getAppointmentsPage(url = "/api/appointments"): Promise<AppointmentsPageResult> {
        const { data, headers } = await requestJsonWithHeaders<Appointment[]>(url);
        return {
            items: data,
            total: Number(headers.get("X-Total-Count") ?? data.length),
            page: Number(headers.get("X-Page") ?? 1),
            pageSize: Number(headers.get("X-Page-Size") ?? data.length),
            source: headers.get("X-Data-Source"),
        };
    },

    async getAppointmentById(appointmentId: string, url = `/api/appointments/${appointmentId}`) {
        const { data, headers } = await requestJsonWithHeaders<
            AppointmentDetailsPayload | AppointmentDetail[]
        >(url);

        const payload: AppointmentDetailsPayload = Array.isArray(data)
            ? {
                  services: data.map((item) => ({
                      id: item.id,
                      serviceId: item.serviceId,
                      code: item.code,
                      name: item.name,
                      originalName: item.name,
                      normalizedName: item.name,
                      newName: item.name,
                      price: item.price,
                      assigned: item.assigned,
                      reasonNotAssigned: item.reasonNotAssigned,
                      completed: item.completed,
                      isClinicalRecommendation: item.isClinicalRecommendation,
                      isRequiredByClinicalRecommendation:
                          item.isRequiredByClinicalRecommendation,
                      missingMetricsHint: item.missingMetricsHint,
                  })),
                  mkbCodes: headers.get("X-Mkb-Code") ? [headers.get("X-Mkb-Code") as string] : [],
                  visitType: headers.get("X-Visit-Type"),
                  doctorId: headers.get("X-Doctor-Id"),
                  visitDate: headers.get("X-Visit-Date"),
                  visitNumber: headers.get("X-Visit-Number")
                      ? decodeURIComponent(headers.get("X-Visit-Number") as string)
                      : null,
                  clinicalRecommendationIds: null,
                  source: headers.get("X-Data-Source") === "excel" ? "excel" : "mock",
              }
            : data;

        const mkbCodesFromHeader = headers.get("X-Mkb-Codes")
            ? decodeURIComponent(headers.get("X-Mkb-Codes") as string)
                  .split(",")
                  .map((code) => code.trim())
                  .filter(Boolean)
            : [];

        const mkbCodes =
            payload.mkbCodes.length > 0
                ? payload.mkbCodes
                : mkbCodesFromHeader.length > 0
                  ? mkbCodesFromHeader
                  : headers.get("X-Mkb-Code")
                    ? [headers.get("X-Mkb-Code") as string]
                    : [];

        return {
            payload: {
                ...payload,
                mkbCodes,
                doctorId: payload.doctorId ?? headers.get("X-Doctor-Id"),
                visitDate: payload.visitDate ?? headers.get("X-Visit-Date"),
                visitNumber:
                    payload.visitNumber ??
                    (headers.get("X-Visit-Number")
                        ? decodeURIComponent(headers.get("X-Visit-Number") as string)
                        : null),
                visitType: payload.visitType ?? headers.get("X-Visit-Type"),
            },
            details: payload.services,
            doctorId: payload.doctorId ?? headers.get("X-Doctor-Id"),
            visitDate: payload.visitDate ?? headers.get("X-Visit-Date"),
            visitNumber:
                payload.visitNumber ??
                (headers.get("X-Visit-Number")
                    ? decodeURIComponent(headers.get("X-Visit-Number") as string)
                    : null),
            mkbCode: mkbCodes[0] ?? null,
            mkbCodes,
            visitType: payload.visitType ?? headers.get("X-Visit-Type"),
            source: headers.get("X-Data-Source") ?? payload.source,
        };
    },

    getAppointmentDetailsMap(url = "/api/appointments/details") {
        return requestJson<AppointmentDetailsMap>(url);
    },

    getAppointmentSummaries(url: string) {
        return requestJson<AppointmentSummary[]>(url);
    },

    getEmployeeById(employeeId: string, url = `/api/employees/${encodeURIComponent(employeeId)}`) {
        return requestJson<ExcelEmployeeInfo>(url);
    },

    getEmployees(url = "/api/employees") {
        return requestJson<ExcelEmployeeListItem[]>(url);
    },

    getEmployeesWithMeta(url = "/api/employees?includeMeta=1") {
        return requestJson<ExcelEmployeesResponse>(url);
    },

    getHomeMetrics(url = "/api/metrics") {
        return requestJson<HomeMetricsResponse>(url);
    },

    getRaw<T extends JsonValue>(url: string, init?: RequestInit) {
        return requestJson<T>(url, init);
    },

    // Level 2: build a unified payload for IndexedDB from raw sources
    async buildIndexedDbDatasetPayload(dateWindow?: DateWindow): Promise<IndexedDbDatasetPayload> {
        console.log("[buildDataset] start");

        const clientSource = this.getClientDataSource();
        const datasetKey = clientSource === "excel" ? EXCEL_DATASET_KEY : MOCK_DATASET_KEY;

        if (clientSource === "excel") {
            // Stage 1: appointments pages read Excel via API; IndexedDB is only isolated from mock.
            const today = getTodayIso();
            return {
                meta: {
                    datasetKey: EXCEL_DATASET_KEY,
                    clinicId: "excel-demo",
                    from: dateWindow?.from ?? today,
                    to: dateWindow?.to ?? today,
                    fetchedAt: new Date().toISOString(),
                    schemaVersion: 1,
                },
                visits: [],
                assignments: [],
                nosologies: [],
                services: [],
                clinicalRecommendations: [],
            };
        }

        const appointmentsUrl = new URL("/api/appointments", window.location.origin);
        if (dateWindow) {
            appointmentsUrl.searchParams.set("from", dateWindow.from);
            appointmentsUrl.searchParams.set("to", dateWindow.to);
        }

        const [appointments, doctors, nosologies] = await Promise.all([
            this.getAppointments(appointmentsUrl.pathname + appointmentsUrl.search),
            this.getDoctors(),
            this.getNosologies(),
        ]);

        console.log("[buildDataset] raw loaded", {
            appointmentsCount: appointments.length,
            doctorsCount: doctors.length,
            nosologiesCount: nosologies.length,
            firstAppointment: appointments[0],
            firstDoctor: doctors[0],
            firstNosology: nosologies[0],
        });

        const doctorById = new Map(doctors.map((doctor) => [doctor.id, doctor]));

        const visits = appointments.map((appointment) => {
            console.log("[buildDataset] mapping visit", appointment);

            const doctor = doctorById.get(appointment.doctorId);

            return {
                id: appointment.id,
                datasetKey,
                number: appointment.number,
                date: toIsoDate(appointment.date),
                doctorId: appointment.doctorId,
                doctorName: doctor?.fullName ?? "Unknown doctor",
                specialtyName: doctor?.profession,
                visitType: "primary" as const,
                diagnosisType: [
                    {
                        mkbCode: appointment.diagnosisType?.[0]?.mkbCode ?? "",
                        cr_id:
                            appointment.diagnosisType?.[0]?.cr_id ??
                            `cr-${appointment.diagnosisType?.[0]?.mkbCode ?? ""}`,
                    },
                ],
                easyMed: true,
                insurance: null,
            };
        });

        console.log("[buildDataset] visits built", {
            visitsCount: visits.length,
            firstVisit: visits[0],
        });

        let appointmentDetailsMap: AppointmentDetailsMap = {};
        try {
            console.log("[buildDataset] loading details map");
            appointmentDetailsMap = await this.getAppointmentDetailsMap();
            console.log("[buildDataset] details map loaded", {
                appointmentsWithDetails: Object.keys(appointmentDetailsMap).length,
            });
        } catch (error) {
            console.error("[buildDataset] failed to load appointment details map", error);
        }

        const appointmentDetails = appointments.map((appointment) => ({
            appointmentId: appointment.id,
            details: appointmentDetailsMap[appointment.id] ?? [],
        }));

        console.log("[buildDataset] all details loaded", {
            groupsCount: appointmentDetails.length,
            firstDetailsGroup: appointmentDetails[0],
        });

        const assignments = appointmentDetails.flatMap(({ appointmentId, details }) =>
            details.map((detail, index) => {
                console.log("[buildDataset] mapping assignment", {
                    appointmentId,
                    detail,
                    index,
                });

                return {
                    id: detail.id ?? `${appointmentId}-${detail.serviceId}-${index}`,
                    datasetKey,
                    visitId: appointmentId,
                    code: detail.code,
                    name: detail.name,
                    assigned: Boolean(detail.assigned),
                    completed: Boolean(detail.completed),
                    reasonNotAssigned: detail.assigned ? undefined : detail.reasonNotAssigned,
                    price: parseMoney(detail.price),
                    serviceId: detail.serviceId,
                };
            })
        );

        console.log("[buildDataset] assignments built", {
            assignmentsCount: assignments.length,
            firstAssignment: assignments[0],
        });

        const services = Array.from(
            new Map(
                assignments
                    .filter((assignment) => assignment.serviceId)
                    .map((assignment) => [
                        assignment.serviceId as string,
                        {
                            id: assignment.serviceId as string,
                            code: assignment.code ?? assignment.serviceId ?? "",
                            name: assignment.name ?? "",
                            price: assignment.price ?? 0,
                        },
                    ])
            ).values()
        );

        console.log("[buildDataset] services built", {
            servicesCount: services.length,
            firstService: services[0],
        });

        const payloadNosologies = nosologies.map((nosology) => ({
            id: nosology.id,
            name: nosology.name,
            mkbCode: [],
        }));

        console.log("[buildDataset] nosologies built", {
            nosologiesCount: payloadNosologies.length,
            firstNosology: payloadNosologies[0],
        });

        const visitDates = visits.map((visit) => visit.date).sort();
        const from = visitDates[0] ?? new Date().toISOString().slice(0, 10);
        const to = visitDates[visitDates.length - 1] ?? from;

        const payload: IndexedDbDatasetPayload = {
            meta: {
                datasetKey,
                clinicId: "mock-clinic",
                from,
                to,
                fetchedAt: new Date().toISOString(),
                schemaVersion: 1,
            },
            visits,
            assignments,
            nosologies: payloadNosologies,
            services,
            clinicalRecommendations: [],
        };

        console.log("[buildDataset] done", {
            meta: payload.meta,
            visitsCount: payload.visits.length,
            assignmentsCount: payload.assignments.length,
            nosologiesCount: payload.nosologies.length,
            servicesCount: payload.services.length,
            clinicalRecommendationsCount: payload.clinicalRecommendations.length,
        });

        return payload;
    },

    // Level 3: sync the unified payload into IndexedDB
    async syncIndexedDbDataset() {
        try {
            const clientSource = this.getClientDataSource();
            const previousSource =
                typeof window !== "undefined"
                    ? localStorage.getItem(DATA_SOURCE_STORAGE_KEY)
                    : null;

            if (previousSource && previousSource !== clientSource) {
                console.log("[syncIndexedDbDataset] data source changed, clearing IndexedDB", {
                    previousSource,
                    nextSource: clientSource,
                });
                await clearAllDatasetsFromIndexedDb();
            }

            if (typeof window !== "undefined") {
                localStorage.setItem(DATA_SOURCE_STORAGE_KEY, clientSource);
            }

            // Excel pages read through API; IndexedDB stays isolated from mock payloads.
            if (clientSource === "excel") {
                const today = getTodayIso();
                return {
                    datasetKey: EXCEL_DATASET_KEY,
                    clinicId: "excel-demo",
                    from: today,
                    to: today,
                    fetchedAt: new Date().toISOString(),
                    schemaVersion: 1,
                };
            }

            const datasetKey = MOCK_DATASET_KEY;
            const existingMeta = await getDatasetMeta(datasetKey);
            const refreshDecision = decideRefresh({
                existingFetchedAtIso: existingMeta?.fetchedAt,
                today: new Date(),
            });

            if (!existingMeta && refreshDecision.shouldRefresh) {
                const firstPayload = await this.buildIndexedDbDatasetPayload(
                    getRefreshDateWindow({
                        today: new Date(),
                        filterFrom: getStoredFilterFromDate(),
                    })
                );
                await ensureDatasetInIndexedDb(firstPayload);
                return firstPayload.meta;
            }

            if (!refreshDecision.shouldRefresh && existingMeta) {
                return existingMeta;
            }

            const payload = await this.buildIndexedDbDatasetPayload(
                getRefreshDateWindow({
                    today: new Date(),
                    filterFrom: getStoredFilterFromDate(),
                })
            );
            await clearAllDatasetsFromIndexedDb();
            await writeDatasetToIndexedDb(payload);
            return payload.meta;
        } catch (error) {
            console.error("BUILD FAILED, WRITING EMPTY DATASET", error);

            const emptyPayload: IndexedDbDatasetPayload = {
                meta: {
                    datasetKey: "fallback",
                    clinicId: "fallback",
                    from: new Date().toISOString().slice(0, 10),
                    to: new Date().toISOString().slice(0, 10),
                    fetchedAt: new Date().toISOString(),
                    schemaVersion: 1,
                },
                visits: [],
                assignments: [],
                nosologies: [],
                services: [],
                clinicalRecommendations: [],
            };

            await ensureDatasetInIndexedDb(emptyPayload);

            return emptyPayload.meta;
        }
    },

    async ensureDateRangeCoverage(dateRange: DateRange | undefined) {
        if (this.getClientDataSource() === "excel") {
            return {
                status: "skipped-excel-mode" as const,
            };
        }

        const datasetKey = MOCK_DATASET_KEY;

        const requestedFrom = getDateRangeStartIso(dateRange);
        const existingMeta = await getDatasetMeta(datasetKey);
        const coverageDecision = decideDateRangeCoverage({
            requestedFrom,
            indexedDbFrom: existingMeta?.from,
        });

        if (coverageDecision.action === "skip-no-date-range") {
            return {
                status: "skipped-no-date-range" as const,
            };
        }

        if (coverageDecision.action === "bootstrap" && requestedFrom) {
            const firstPayload = await this.buildIndexedDbDatasetPayload({
                from: requestedFrom,
                to: getTodayIso(),
            });
            await ensureDatasetInIndexedDb(firstPayload);

            return {
                status: "bootstrapped" as const,
                requestedFrom,
                loadedTo: getTodayIso(),
            };
        }

        if (coverageDecision.action === "already-covered" && existingMeta) {
            return {
                status: "covered-by-indexeddb" as const,
                requestedFrom,
                indexedDbFrom: existingMeta.from,
            };
        }

        const incrementalWindow: DateWindow = {
            from: coverageDecision.requestWindow?.from ?? requestedFrom ?? getTodayIso(),
            to: coverageDecision.requestWindow?.to ?? existingMeta?.from ?? getTodayIso(),
        };

        const payload = await this.buildIndexedDbDatasetPayload(incrementalWindow);
        await extendDatasetInIndexedDb(payload);

        return {
            status: "extended" as const,
            requestedFrom,
            previousIndexedDbFrom: existingMeta?.from ?? incrementalWindow.to,
            loadedWindow: incrementalWindow,
        };
    },

    async saveDatasetToIndexedDb(url: string, init?: RequestInit) {
        const payload = await requestJson<IndexedDbDatasetPayload>(url, init);
        await ensureDatasetInIndexedDb(payload);
        return payload.meta;
    },
};
