"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarPopover } from "@/components/CalendarFilter";
import { FilterSelect } from "@/components/FilterSelect";
import { ModeToggle } from "@/components/ModeToggle";
import { useFilters } from "@/context/FiltersContext";
import { useAnalyticalPageSync } from "@/context/AnalyticalPageSyncContext";
import { useMode } from "@/context/ModeContext";
import { ExcelDataPeriodHint } from "@/components/ExcelDataPeriodHint";
import { buildDoctorFilterOptions } from "@/utils/doctorFilterOptions";
import { buildUrlWithTopFilters as buildUrlWithTopFiltersLegacy } from "@/utils/topFiltersQuery";
import { buildUrlWithTopFilters } from "@/utils/topFiltersRequest";
import { dataGateway } from "@/lib/dataGateway";
import type { FilterOption } from "@/context/FiltersContext";

const MOCK_SPECIALTY_OPTIONS: FilterOption[] = [
    { value: "all", label: "Все специальности" },
    { value: "терапевт", label: "Терапевт" },
    { value: "кардиолог", label: "Кардиолог" },
    { value: "эндокринолог", label: "Эндокринолог" },
    { value: "пульмонолог", label: "Пульмонолог" },
];

const MOCK_BRANCH_OPTIONS: FilterOption[] = [
    { value: "all", label: "Все филиалы" },
    { value: "Филиал 1", label: "Филиал 1" },
    { value: "Филиал 2", label: "Филиал 2" },
    { value: "Филиал 3", label: "Филиал 3" },
];

export function TopFilters() {
    const {
        dateRange,
        doctorOptions,
        setDoctorOptions,
        filtersReady,
    } = useFilters();
    const {
        displayedFilters,
        catalogFilters,
        setSyncedFilter,
        clearSyncedFilters,
    } = useAnalyticalPageSync();
    const { mode, setMode, isReady } = useMode();
    const pathname = usePathname();
    const isNosologyDetailsPage = pathname.startsWith("/nosologies/") && pathname !== "/nosologies";
    const isExcelConnectedSection =
        pathname === "/" ||
        pathname === "/appointments" ||
        pathname.startsWith("/appointments/") ||
        pathname === "/doctors" ||
        pathname === "/specialties" ||
        pathname === "/nosologies" ||
        pathname.startsWith("/nosologies/");

    const [dataSource] = useState<"mock" | "excel">(() => dataGateway.getClientDataSource());
    const [specialtyOptions, setSpecialtyOptions] = useState<FilterOption[]>(MOCK_SPECIALTY_OPTIONS);
    const [branchOptions, setBranchOptions] = useState<FilterOption[]>(MOCK_BRANCH_OPTIONS);
    const [branchLabel, setBranchLabel] = useState("Филиал");

    const handleClearFilters = () => {
        clearSyncedFilters();
    };

    const getSingleValue = (value: string | string[] | undefined) =>
        Array.isArray(value) ? "all" : value || "all";

    const formatFilterList = (value: string | string[] | undefined) =>
        Array.isArray(value) ? value.slice().sort().join("|") : value || "all";

    // Catalog options depend on org/specialty only — not on date/type/insurance churn.
    const catalogFiltersKey = `${formatFilterList(catalogFilters.branch)}::${formatFilterList(catalogFilters.specialty)}`;

    const excelFiltersDisabled = dataSource === "excel" && isExcelConnectedSection;

    useEffect(() => {
        let isCancelled = false;

        async function loadFilterOptions() {
            try {
                if (dataSource === "excel" && isExcelConnectedSection) {
                    // Date range filters analytics metrics, not the doctor/specialty catalogs.
                    const filtersWithoutDoctor: Record<string, string | string[]> = {
                        doctor: [],
                    };
                    if (catalogFilters.branch !== undefined) {
                        filtersWithoutDoctor.branch = catalogFilters.branch;
                    }
                    if (catalogFilters.specialty !== undefined) {
                        filtersWithoutDoctor.specialty = catalogFilters.specialty;
                    }
                    const url = buildUrlWithTopFilters("/api/employees", filtersWithoutDoctor, {
                        extraParams: {
                            includeMeta: 1,
                        },
                    });

                    const payload = await dataGateway.getEmployeesWithMeta(url);

                    if (isCancelled) return;

                    setSpecialtyOptions([
                        { value: "all", label: "Все специальности" },
                        ...payload.specialties,
                    ]);
                    setBranchOptions([
                        { value: "all", label: "Все организации" },
                        ...payload.organizations,
                    ]);
                    setBranchLabel("Организация");

                    // Nosology details page owns doctor options (doctors with the selected ICD).
                    if (!isNosologyDetailsPage) {
                        setDoctorOptions(
                            buildDoctorFilterOptions(payload.employees, (employee) => employee.label)
                        );
                    }
                    return;
                }

                if (isNosologyDetailsPage) {
                    return;
                }

                setSpecialtyOptions(MOCK_SPECIALTY_OPTIONS);
                setBranchOptions(MOCK_BRANCH_OPTIONS);
                setBranchLabel("Филиал");

                const filtersWithoutDoctor = {
                    specialty: catalogFilters.specialty,
                    doctor: [] as string[],
                };
                const doctors = await dataGateway.getDoctors(
                    buildUrlWithTopFiltersLegacy("/api/doctors", filtersWithoutDoctor)
                );
                const selectedSpecialties = Array.isArray(catalogFilters.specialty)
                    ? new Set(catalogFilters.specialty.map((item) => item.toLowerCase()))
                    : null;

                const filteredDoctors =
                    selectedSpecialties && selectedSpecialties.size > 0
                        ? doctors.filter((doctor) =>
                              selectedSpecialties.has(doctor.profession.toLowerCase())
                          )
                        : doctors;

                if (!isCancelled) {
                    setDoctorOptions(
                        buildDoctorFilterOptions(filteredDoctors, (doctor) => doctor.fullName)
                    );
                }
            } catch (error) {
                console.error("[TopFilters] Не удалось загрузить списки фильтров", error);

                if (!isCancelled && !isNosologyDetailsPage) {
                    setDoctorOptions([]);
                }
            }
        }

        void loadFilterOptions();

        return () => {
            isCancelled = true;
        };
    }, [
        catalogFilters.branch,
        catalogFilters.specialty,
        catalogFiltersKey,
        dataSource,
        isExcelConnectedSection,
        isNosologyDetailsPage,
        setDoctorOptions,
    ]);

    useEffect(() => {
        let cancelled = false;

        async function ensureIndexedDbDateCoverage() {
            try {
                await dataGateway.ensureDateRangeCoverage(dateRange);
            } catch (error) {
                if (!cancelled) {
                    console.error(
                        "[TopFilters] Не удалось дозагрузить диапазон дат в IndexedDB",
                        error
                    );
                }
            }
        }

        void ensureIndexedDbDateCoverage();

        return () => {
            cancelled = true;
        };
    }, [dateRange]);

    if (!isReady || !filtersReady) {
        return <div className="h-20 bg-gray-100 dark:bg-gray-900" />;
    }

    return (
        <div className="bg-gray-100 dark:bg-gray-900 px-6 py-3 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-3">
                    <CalendarPopover />

                    <FilterSelect
                        label="Специальность"
                        values={Array.isArray(displayedFilters.specialty) ? displayedFilters.specialty : []}
                        onMultiChange={(values) => setSyncedFilter("specialty", values)}
                        multiple
                        options={specialtyOptions}
                    />

                    <FilterSelect
                        label="Тип приёма"
                        value={getSingleValue(displayedFilters.type)}
                        options={[
                            { value: "all", label: "Все" },
                            { value: "first", label: "Первичный" },
                            { value: "second", label: "Повторный" },
                        ]}
                        onChange={(v) => setSyncedFilter("type", v)}
                    />

                    <FilterSelect
                        label={branchLabel}
                        values={Array.isArray(displayedFilters.branch) ? displayedFilters.branch : []}
                        onMultiChange={(values) => setSyncedFilter("branch", values)}
                        multiple
                        options={branchOptions}
                    />

                    <FilterSelect
                        label="Врач"
                        values={Array.isArray(displayedFilters.doctor) ? displayedFilters.doctor : []}
                        onMultiChange={(values) => setSyncedFilter("doctor", values)}
                        multiple
                        options={doctorOptions}
                    />

                    <FilterSelect
                        label="Страховые"
                        value={getSingleValue(displayedFilters.insurance)}
                        onChange={(v) => setSyncedFilter("insurance", v)}
                        disabled={excelFiltersDisabled}
                        options={[
                            { value: "all", label: "Все" },
                            { value: "insurance", label: "По страховым" },
                            { value: "self", label: "За свой счёт" },
                        ]}
                    />

                    <FilterSelect
                        label="Вид услуг"
                        value={getSingleValue(displayedFilters.serviceType)}
                        onChange={(v) => setSyncedFilter("serviceType", v)}
                        disabled={excelFiltersDisabled}
                        options={[
                            { value: "all", label: "Все" },
                            { value: "required", label: "Обязательные" },
                            { value: "indicated", label: "По показаниям" },
                        ]}
                    />

                    <FilterSelect
                        label="EasyMed"
                        value={getSingleValue(displayedFilters.easyMed)}
                        onChange={(v) => setSyncedFilter("easyMed", v)}
                        disabled={excelFiltersDisabled}
                        options={[
                            { value: "all", label: "Все" },
                            { value: "with", label: "С EasyMed" },
                            { value: "without", label: "Без EasyMed" },
                        ]}
                    />

                    <div className="flex flex-col justify-end">
                        <span className="mb-1 ml-1 text-sm text-transparent">Сброс</span>
                        <button
                            type="button"
                            onClick={handleClearFilters}
                            className="px-3 py-2 text-sm text-[#0085FF] hover:text-[#005BB5] whitespace-nowrap"
                        >
                            Сбросить фильтры
                        </button>
                    </div>
                </div>

                <div className="mt-6 shrink-0 self-start">
                    <ModeToggle value={mode} onChange={setMode} />
                </div>
            </div>

            {dataSource === "excel" && isExcelConnectedSection ? (
                <ExcelDataPeriodHint className="mt-2 mb-0 rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900" />
            ) : null}
        </div>
    );
}
