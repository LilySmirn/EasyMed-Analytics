"use client";

import { useEffect, useRef, useState } from "react";
import { AppointmentDetailsTable, AppointmentDetail } from "@/components/AppointmentDetailsTable";
import { BackButton } from "@/components/BackButton";
import { InlineDrawerItem, useInlineDrawer } from "@/context/InlineDrawerContext";
import { useRouter, useSearchParams } from "next/navigation";
import { RiExternalLinkLine } from "@remixicon/react";
import { AppointmentSummary, dataGateway } from "@/lib/dataGateway";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { useFilters } from "@/context/FiltersContext";
import { enrichAppointmentDetailsWithClinicalRecommendations } from "@/lib/clinicalRecommendations/enrichAppointmentDetails";
import type {
    AppointmentDetailService,
    AppointmentDetailsPayload,
} from "@/lib/clinicalRecommendations/types";
import { MISSING_DATA_HINT, MISSING_DATA_LABEL } from "@/lib/excelDataset/types";

interface AppointmentDetailsPageProps {
    params: { id: string };
}

const MINZDRAV_RUBRICATOR_URL = "https://cr.minzdrav.gov.ru/#!/search?text=";
const NOSOLOGY_CODE_REGEX = /[A-Z]\d{2}(?:\.\d+)?/i;

/** Collapse concurrent detail fetches for the same appointment (e.g. React Strict Mode). */
const appointmentDetailsInflight = new Map<
    string,
    ReturnType<typeof dataGateway.getAppointmentById>
>();

function getAppointmentDetailsOnce(appointmentId: string) {
    const existing = appointmentDetailsInflight.get(appointmentId);
    if (existing) return existing;

    const request = dataGateway.getAppointmentById(appointmentId).finally(() => {
        appointmentDetailsInflight.delete(appointmentId);
    });
    appointmentDetailsInflight.set(appointmentId, request);
    return request;
}

const extractNosologyCode = (value: string | null | undefined) => {
    if (!value) return null;

    const matchedCode = value.match(NOSOLOGY_CODE_REGEX)?.[0];
    return matchedCode ? matchedCode.toUpperCase() : null;
};

const buildGuidelinesUrl = (mkbCodes: string[]) => {
    const nosologyCode = extractNosologyCode(mkbCodes[0]);
    if (!nosologyCode) return null;

    return `${MINZDRAV_RUBRICATOR_URL}${encodeURIComponent(nosologyCode)}`;
};

const buildAppointmentLabelFromCodes = (mkbCodes: string[]) => {
    if (mkbCodes.length === 0) return null;
    return mkbCodes.join(", ");
};

const buildAppointmentLabel = (appointment: AppointmentSummary | undefined) => {
    const mkbCodes = Array.from(
        new Set(
            (appointment?.diagnosisType ?? [])
                .map((item) => item.mkbCode?.trim().toUpperCase())
                .filter((code): code is string => Boolean(code))
        )
    );

    if (mkbCodes.length > 0) {
        return buildAppointmentLabelFromCodes(mkbCodes);
    }

    if (appointment?.date && appointment?.number) {
        return `${appointment.date} / ${appointment.number}`;
    }

    return null;
};

function mapRowsToAppointmentDetails(
    rows: Array<{
        id: string;
        serviceId: string;
        code: string;
        name: string;
        assigned: boolean | null;
        reasonNotAssigned: string;
        price: string | null;
        completed: boolean | null;
        isClinicalRecommendation: boolean | null;
        isRequiredByClinicalRecommendation: boolean | null;
        missingMetricsHint?: string;
        section?: AppointmentDetail["section"];
    }>
): AppointmentDetail[] {
    return rows.map((row) => ({
        id: row.id,
        serviceId: row.serviceId,
        code: row.code,
        name: row.name,
        assigned: row.assigned,
        reasonNotAssigned: row.reasonNotAssigned,
        price: row.price,
        completed: row.completed,
        isClinicalRecommendation: row.isClinicalRecommendation,
        isRequiredByClinicalRecommendation: row.isRequiredByClinicalRecommendation,
        missingMetricsHint: row.missingMetricsHint,
        section: row.section,
    }));
}

/** Excel factual services while KR are loading or when KR enrichment is unavailable. */
function mapExcelServicesAsOther(services: AppointmentDetailService[]): AppointmentDetail[] {
    return mapRowsToAppointmentDetails(
        services.map((service) => ({
            id: service.id,
            serviceId: service.serviceId,
            code: service.code,
            name: service.newName || service.normalizedName || service.name || service.originalName,
            assigned: true,
            reasonNotAssigned: MISSING_DATA_LABEL,
            price: service.price,
            completed: null,
            isClinicalRecommendation: false,
            isRequiredByClinicalRecommendation: false,
            missingMetricsHint: service.missingMetricsHint ?? MISSING_DATA_HINT,
            section: "other",
        }))
    );
}

function mapMockServices(services: AppointmentDetailService[]): AppointmentDetail[] {
    return mapRowsToAppointmentDetails(
        services.map((service) => ({
            ...service,
            section:
                service.isClinicalRecommendation === true &&
                service.isRequiredByClinicalRecommendation === true
                    ? "required-diagnostics"
                    : service.isClinicalRecommendation === true
                      ? "indicated-diagnostics"
                      : service.isClinicalRecommendation === false
                        ? "other"
                        : undefined,
        }))
    );
}

function buildStatusMessage(input: {
    failedMkb: string[];
    unresolvedMkb: Array<{
        mkbCode: string;
        reason: string;
        candidates: Array<{ id: string; title: string; ageCategory: string; matchCount: number }>;
    }>;
    selectedRecommendations: Array<{
        mkbCode: string;
        title: string;
        ageCategory: string;
        selectedViaFallback?: boolean;
    }>;
}): string | null {
    const parts: string[] = [];

    if (input.failedMkb.length > 0) {
        parts.push(
            `Не удалось загрузить клинические рекомендации для МКБ: ${input.failedMkb.join(", ")}.`
        );
    }

    for (const item of input.unresolvedMkb) {
        if (item.reason === "no-candidates") {
            parts.push(`Для МКБ ${item.mkbCode} клинические рекомендации не найдены.`);
            continue;
        }

        if (item.reason === "no-matches") {
            const options = item.candidates
                .slice(0, 3)
                .map((candidate) => `${candidate.title} (${candidate.ageCategory})`)
                .join("; ");
            parts.push(
                `Для МКБ ${item.mkbCode} соответствие КР не определено` +
                    (options ? `: ${options}` : ".") +
                    (options ? "." : "")
            );
            continue;
        }

        if (item.reason === "tie") {
            const options = item.candidates
                .filter((candidate) => candidate.matchCount > 0)
                .slice(0, 3)
                .map((candidate) => `${candidate.title} (${candidate.ageCategory})`)
                .join("; ");
            parts.push(
                `Для МКБ ${item.mkbCode} найдено несколько равно подходящих КР` +
                    (options ? `: ${options}.` : ".")
            );
        }
    }

    if (input.selectedRecommendations.length > 0 && parts.length === 0) {
        return null;
    }

    return parts.length > 0 ? parts.join(" ") : null;
}

export default function AppointmentDetailsPage({ params }: AppointmentDetailsPageProps) {
    const [data, setData] = useState<AppointmentDetail[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingRecommendations, setLoadingRecommendations] = useState(false);
    const [statusMessage, setStatusMessage] = useState<string | null>(null);
    const [doctorId, setDoctorId] = useState<string | null>(null);
    const [appointmentLabel, setAppointmentLabel] = useState<string | null>(null);
    const [guidelinesUrl, setGuidelinesUrl] = useState<string | null>(null);
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());

    const detailsRequestIdRef = useRef(0);
    const loadedAppointmentIdRef = useRef<string | null>(null);

    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady } = useFilters();
    const router = useRouter();
    const searchParams = useSearchParams();
    const queryDoctorId = searchParams.get("id");
    const nosologyId = searchParams.get("nosology");
    const specialty = searchParams.get("specialty");

    // Load appointment details only when the appointment id changes.
    // Navigation query updates (doctor id via router.replace) must not refetch.
    useEffect(() => {
        if (!params.id) return;

        const appointmentId = params.id;
        const requestId = ++detailsRequestIdRef.current;
        loadedAppointmentIdRef.current = appointmentId;

        const isCurrent = () =>
            detailsRequestIdRef.current === requestId &&
            loadedAppointmentIdRef.current === appointmentId;

        async function loadDetails() {
            setLoading(true);
            setLoadingRecommendations(false);
            setStatusMessage(null);
            setData([]);

            try {
                const result = await getAppointmentDetailsOnce(appointmentId);
                if (!isCurrent()) return;

                const payload: AppointmentDetailsPayload = result.payload;
                const labelFromCodes = buildAppointmentLabelFromCodes(result.mkbCodes);
                const fallbackLabel =
                    result.visitDate && result.visitNumber
                        ? `${result.visitDate} / ${result.visitNumber}`
                        : null;

                setAppointmentLabel(labelFromCodes ?? fallbackLabel);
                setGuidelinesUrl(buildGuidelinesUrl(result.mkbCodes));

                // Prefer visit doctor from payload; queryDoctorId effect overrides when present.
                if (result.doctorId) {
                    setDoctorId(result.doctorId);
                }

                if (payload.source === "mock") {
                    setData(mapMockServices(payload.services));
                    setLoading(false);
                    return;
                }

                // Excel: never show unclassified "Услуги из выгрузки" with dashes.
                const factualRows = mapExcelServicesAsOther(payload.services);
                setData(factualRows);
                setLoading(false);

                const shouldLoadKr = result.mkbCodes.length > 0;
                if (!shouldLoadKr) {
                    return;
                }

                setLoadingRecommendations(true);

                try {
                    const enrichment = await enrichAppointmentDetailsWithClinicalRecommendations(
                        payload
                    );
                    if (!isCurrent()) return;

                    setData(mapRowsToAppointmentDetails(enrichment.rows));
                    setStatusMessage(
                        buildStatusMessage({
                            failedMkb: enrichment.failedMkb,
                            unresolvedMkb: enrichment.unresolvedMkb,
                            selectedRecommendations: enrichment.selectedRecommendations,
                        })
                    );
                } catch (error) {
                    console.error(
                        "[AppointmentDetailsPage] Failed to enrich with clinical recommendations",
                        error
                    );
                    if (!isCurrent()) return;
                    // Keep factual Excel services already on screen.
                    setData(factualRows);
                    setStatusMessage("Не удалось загрузить клинические рекомендации.");
                } finally {
                    if (isCurrent()) {
                        setLoadingRecommendations(false);
                    }
                }
            } catch (error) {
                console.error("[AppointmentDetailsPage] Failed to load appointment details", error);
                if (!isCurrent()) return;
                setData([]);
                setStatusMessage("Не удалось загрузить детали приёма.");
                setLoading(false);
                setLoadingRecommendations(false);
            }
        }

        void loadDetails();

        return () => {
            // Invalidate in-flight work for this appointment when id changes or effect re-runs.
            if (detailsRequestIdRef.current === requestId) {
                detailsRequestIdRef.current += 1;
            }
        };
    }, [params.id]);

    useEffect(() => {
        setCurrentId(params.id);
    }, [params.id, setCurrentId]);

    useEffect(() => {
        if (queryDoctorId) {
            setDoctorId(queryDoctorId);
            return;
        }

        if (dataSource === "excel") {
            // doctorId is resolved from Excel visit payload in loadDetails
            return;
        }

        const appointmentId = params.id;
        let cancelled = false;

        const resolveDoctorId = async () => {
            const doctors = await dataGateway.getDoctors();

            const appointmentsByDoctor = await Promise.all(
                doctors.map(async (doctor) => {
                    const appointments = await dataGateway.getAppointmentSummaries(
                        `/api/appointments?doctorId=${doctor.id}`
                    );
                    return { doctorId: doctor.id, appointments };
                })
            );

            if (cancelled) return;

            const matchedDoctor = appointmentsByDoctor.find(({ appointments }) =>
                appointments.some((appointment) => appointment.id === appointmentId)
            );

            setDoctorId(matchedDoctor?.doctorId ?? null);
        };

        void resolveDoctorId();

        return () => {
            cancelled = true;
        };
    }, [dataSource, params.id, queryDoctorId]);

    useEffect(() => {
        if (!doctorId || !filtersReady) return;

        const activeDoctorId = doctorId;
        const appointmentId = params.id;

        if (!queryDoctorId) {
            const query = new URLSearchParams({ id: activeDoctorId });
            if (nosologyId) query.set("nosology", nosologyId);
            if (specialty) query.set("specialty", specialty);
            router.replace(`/appointments/${appointmentId}?${query.toString()}`);
        }

        let cancelled = false;

        async function loadDrawerAppointments() {
            const filtersWithoutDoctor = { ...filters, doctor: [] as string[] };
            const summariesUrl = buildUrlWithTopFilters("/api/appointments", filtersWithoutDoctor, {
                dateRange,
                extraParams: {
                    doctorId: activeDoctorId,
                    page: 1,
                    // Lightweight list for the whole filtered set (no per-visit details).
                    pageSize: "all",
                    sort: "date",
                    order: "desc",
                    ...(nosologyId ? { nosology: nosologyId } : {}),
                    ...(specialty ? { specialty } : {}),
                },
            });

            try {
                const appointments = await dataGateway.getAppointmentSummaries(summariesUrl);
                if (cancelled) return;

                const currentAppointment = appointments.find((a) => a.id === appointmentId);
                const currentAppointmentLabel = buildAppointmentLabel(currentAppointment);
                if (currentAppointmentLabel) {
                    setAppointmentLabel(currentAppointmentLabel);
                    const mkbCodes = Array.from(
                        new Set(
                            (currentAppointment?.diagnosisType ?? [])
                                .map((item) => item.mkbCode?.trim().toUpperCase())
                                .filter((code): code is string => Boolean(code))
                        )
                    );
                    setGuidelinesUrl(buildGuidelinesUrl(mkbCodes));
                }

                const drawerItems: InlineDrawerItem[] = appointments.map((a) => ({
                    id: a.id,
                    name: a.date || `Приём ${a.number || a.id}`,
                    url: {
                        pathname: `/appointments/${a.id}`,
                        query: {
                            id: activeDoctorId,
                            ...(nosologyId ? { nosology: nosologyId } : {}),
                            ...(specialty ? { specialty } : {}),
                        },
                    },
                }));

                setItems(drawerItems);
            } catch (error) {
                console.error("[AppointmentDetailsPage] Failed to load drawer appointments", error);
                if (!cancelled) {
                    setItems([]);
                }
            }
        }

        void loadDrawerAppointments();

        return () => {
            cancelled = true;
        };
    }, [
        dateRange,
        doctorId,
        filters,
        filtersReady,
        nosologyId,
        params.id,
        queryDoctorId,
        router,
        setItems,
        specialty,
    ]);

    if (!params.id) return <div className="px-4 py-6 sm:px-6 lg:px-4">Не указан ID приёма</div>;
    if (loading) return <div className="px-4 py-6 sm:px-6 lg:px-4">Загрузка...</div>;

    return (
        <div className="px-4 py-6 sm:px-6 lg:px-4">
            <div className="mb-6 flex items-center gap-2">
                <BackButton />
                <div className="flex w-full items-center justify-between gap-3">
                    <h1 className="text-2xl font-bold">{appointmentLabel ?? `Приём №${params.id}`}</h1>
                    {guidelinesUrl && (
                        <a
                            href={guidelinesUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Открыть клинические рекомендации Минздрава"
                            title="Открыть клинические рекомендации Минздрава"
                            className="rounded-md p-1 text-gray-500 transition-colors hover:text-black"
                        >
                            <RiExternalLinkLine size={20} />
                        </a>
                    )}
                </div>
            </div>
            <AppointmentDetailsTable
                data={data}
                loadingRecommendations={loadingRecommendations}
                statusMessage={statusMessage}
            />
        </div>
    );
}
