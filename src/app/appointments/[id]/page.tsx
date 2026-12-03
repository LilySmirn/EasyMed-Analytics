'use client';

import { useEffect, useState } from "react";
import { AppointmentDetailsTable, AppointmentDetail } from "@/components/AppointmentDetailsTable";
import { BackButton } from "@/components/BackButton";
import { InlineDrawerItem, useInlineDrawer } from "@/context/InlineDrawerContext";
import { useRouter, useSearchParams } from "next/navigation";
import { RiExternalLinkLine } from "@remixicon/react";
import { AppointmentSummary, dataGateway } from "@/lib/dataGateway";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { useFilters } from "@/context/FiltersContext";

interface AppointmentDetailsPageProps {
    params: { id: string };
}

const MINZDRAV_RUBRICATOR_URL = "https://cr.minzdrav.gov.ru/#!/search?text=";
const NOSOLOGY_CODE_REGEX = /[A-Z]\d{2}(?:\.\d+)?/i;

const extractNosologyCode = (value: string | null | undefined) => {
    if (!value) return null;

    const matchedCode = value.match(NOSOLOGY_CODE_REGEX)?.[0];
    return matchedCode ? matchedCode.toUpperCase() : null;
};

const buildGuidelinesUrl = (value: string | null | undefined) => {
    const nosologyCode = extractNosologyCode(value);
    if (!nosologyCode) return null;

    return `${MINZDRAV_RUBRICATOR_URL}${encodeURIComponent(nosologyCode)}`;
};

const getDiagnosisByMkb = (mkbCode: string) => {
    if (mkbCode.startsWith("I21") || mkbCode.startsWith("I22") || mkbCode.startsWith("I24")) {
        return "Ишемическая болезнь сердца";
    }

    return null;
};

const buildAppointmentLabel = (appointment: AppointmentSummary | undefined) => {
    const mkbCode = appointment?.diagnosisType?.[0]?.mkbCode;

    if (mkbCode) {
        const diagnosis = getDiagnosisByMkb(mkbCode);
        return `${mkbCode}${diagnosis ? ` ${diagnosis}` : ""}`;
    }

    if (appointment?.date && appointment?.number) {
        return `${appointment.date} / ${appointment.number}`;
    }

    return null;
};

export default function AppointmentDetailsPage({ params }: AppointmentDetailsPageProps) {
    const [data, setData] = useState<AppointmentDetail[]>([]);
    const [loading, setLoading] = useState(true);
    const [doctorId, setDoctorId] = useState<string | null>(null);
    const [appointmentLabel, setAppointmentLabel] = useState<string | null>(null);
    const [guidelinesUrl, setGuidelinesUrl] = useState<string | null>(null);
    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());

    const { setItems, setCurrentId } = useInlineDrawer();
    const { filters, dateRange, filtersReady } = useFilters();
    const router = useRouter();
    const searchParams = useSearchParams();
    const queryDoctorId = searchParams.get("id");
    const nosologyId = searchParams.get("nosology");
    const specialty = searchParams.get("specialty");

    useEffect(() => {
        if (!params.id) return;

        let cancelled = false;

        async function loadDetails() {
            setLoading(true);

            try {
                const result = await dataGateway.getAppointmentById(params.id);
                if (cancelled) return;

                setData(result.details);

                if (!queryDoctorId && result.doctorId) {
                    setDoctorId(result.doctorId);
                }

                if (result.mkbCode || result.visitDate) {
                    const label =
                        result.mkbCode ||
                        (result.visitDate && result.visitNumber
                            ? `${result.visitDate} / ${result.visitNumber}`
                            : null);
                    setAppointmentLabel(label);
                    setGuidelinesUrl(buildGuidelinesUrl(result.mkbCode));
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void loadDetails();

        return () => {
            cancelled = true;
        };
    }, [params.id, queryDoctorId]);

    useEffect(() => {
        setCurrentId(params.id);
    }, [params.id, setCurrentId]);

    useEffect(() => {
        if (queryDoctorId) {
            setDoctorId(queryDoctorId);
            return;
        }

        if (dataSource === "excel") {
            // doctorId is resolved from Excel visit headers in loadDetails
            return;
        }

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

            const matchedDoctor = appointmentsByDoctor.find(({ appointments }) =>
                appointments.some((appointment) => appointment.id === params.id)
            );

            setDoctorId(matchedDoctor?.doctorId ?? null);
        };

        void resolveDoctorId();
    }, [dataSource, params.id, queryDoctorId]);

    useEffect(() => {
        if (!doctorId || !filtersReady) return;

        const activeDoctorId = doctorId;

        if (!queryDoctorId) {
            const query = new URLSearchParams({ id: activeDoctorId });
            if (nosologyId) query.set("nosology", nosologyId);
            if (specialty) query.set("specialty", specialty);
            router.replace(`/appointments/${params.id}?${query.toString()}`);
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

                const currentAppointment = appointments.find((a) => a.id === params.id);
                const currentAppointmentLabel = buildAppointmentLabel(currentAppointment);
                if (currentAppointmentLabel) {
                    setAppointmentLabel(currentAppointmentLabel);
                    setGuidelinesUrl(
                        buildGuidelinesUrl(
                            currentAppointmentLabel ??
                                currentAppointment?.diagnosisType?.[0]?.mkbCode ??
                                null
                        )
                    );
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
            <AppointmentDetailsTable data={data} />
        </div>
    );
}
