"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    ReactNode,
} from "react";
import { subMonths } from "date-fns";
import type { DateRange } from "react-day-picker";
import { EMPTY_FILTER_VALUE, isMultiSelectFilter } from "@/config/topFilters";
import { dataGateway } from "@/lib/dataGateway";
import {
    calendarDayToLocalDate,
    getLastFullCalendarMonthInCoverage,
    isPeriodFullyOutsideCoverage,
    localDateToCalendarDay,
    type CalendarPeriod,
} from "@/utils/calendarDate";

export type FilterStateValue = string | string[];
export type FiltersState = Record<string, FilterStateValue>;

export interface FilterOption {
    value: string;
    label: string;
}

export interface StoredDateRange {
    from?: string;
    to?: string;
}

export type ExcelDataPeriod = { from: string; to: string };

interface FiltersContextType {
    filters: FiltersState;
    dateRange: DateRange | undefined;
    doctorOptions: FilterOption[];
    /** False until excel default period is resolved (mock is ready immediately). */
    filtersReady: boolean;
    /** Inclusive Excel coverage from dataset metadata; null in mock / until loaded. */
    excelDataPeriod: ExcelDataPeriod | null;
    setFilter: (key: string, value: FilterStateValue) => void;
    setDateRange: (value: DateRange | undefined) => void;
    setDoctorOptions: (options: FilterOption[]) => void;
    clearFilters: () => void;
}

const FILTERS_STORAGE_KEY = "filters";
const DATE_RANGE_STORAGE_KEY = "filters:dateRange";

const defaultDoctorOption: FilterOption = { value: "all", label: "Все врачи" };

function getMockDefaultDateRange(today: Date = new Date()): DateRange {
    return {
        from: subMonths(today, 1),
        to: today,
    };
}

function periodToDateRange(period: CalendarPeriod): DateRange {
    return {
        from: calendarDayToLocalDate(period.from),
        to: calendarDayToLocalDate(period.to),
    };
}

function dateRangeToPeriod(value: DateRange | undefined): CalendarPeriod | null {
    const from = localDateToCalendarDay(value?.from);
    const to = localDateToCalendarDay(value?.to);
    if (!from || !to) return null;
    return { from, to };
}

function normalizeFilterValue(key: string, value: FilterStateValue | undefined): FilterStateValue {
    if (!isMultiSelectFilter(key)) {
        return typeof value === "string" ? value : EMPTY_FILTER_VALUE;
    }

    if (Array.isArray(value)) {
        return value.filter(Boolean).filter((item) => item !== EMPTY_FILTER_VALUE);
    }

    if (!value || value === EMPTY_FILTER_VALUE) {
        return [];
    }

    return [value];
}

function normalizeFilters(rawFilters: unknown): FiltersState {
    if (!rawFilters || typeof rawFilters !== "object") return {};

    return Object.entries(rawFilters as Record<string, unknown>).reduce<FiltersState>((acc, [key, value]) => {
        if (typeof value === "string" || Array.isArray(value)) {
            acc[key] = normalizeFilterValue(key, value as FilterStateValue);
        }
        return acc;
    }, {});
}

/** Persist calendar bounds as YYYY-MM-DD (no UTC conversion). */
function serializeDateRange(value: DateRange | undefined): StoredDateRange | null {
    if (!value?.from && !value?.to) return null;

    return {
        from: localDateToCalendarDay(value.from) ?? undefined,
        to: localDateToCalendarDay(value.to) ?? undefined,
    };
}

/**
 * Restore YYYY-MM-DD calendar dates. Legacy ISO strings keep the YYYY-MM-DD prefix
 * so F5 no longer shifts bounds via Date.toISOString().
 */
function deserializeDateRange(value: StoredDateRange | null): DateRange | undefined {
    if (!value) return undefined;

    const from = calendarDayToLocalDate(value.from);
    const to = calendarDayToLocalDate(value.to);
    if (!from && !to) return undefined;

    return { from, to };
}

function safeGetFilters(): FiltersState {
    if (typeof window === "undefined") return {};
    try {
        const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
        return raw ? normalizeFilters(JSON.parse(raw)) : {};
    } catch {
        return {};
    }
}

function safeSetFilters(filters: FiltersState) {
    if (typeof window === "undefined") return;
    localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters));
}

function safePeekStoredDateRange(): DateRange | undefined {
    if (typeof window === "undefined") return undefined;
    const raw = localStorage.getItem(DATE_RANGE_STORAGE_KEY);
    if (!raw) return undefined;

    try {
        return deserializeDateRange(JSON.parse(raw) as StoredDateRange);
    } catch {
        return undefined;
    }
}

function safeSetDateRange(value: DateRange | undefined) {
    if (typeof window === "undefined") return;

    const serialized = serializeDateRange(value);

    if (!serialized) {
        localStorage.removeItem(DATE_RANGE_STORAGE_KEY);
        return;
    }

    localStorage.setItem(DATE_RANGE_STORAGE_KEY, JSON.stringify(serialized));
}

function areOptionsEqual(left: FilterOption[], right: FilterOption[]) {
    return left.length === right.length && left.every((option, index) => {
        const rightOption = right[index];
        return rightOption && option.value === rightOption.value && option.label === rightOption.label;
    });
}

function resolveExcelDefaultPeriod(coverage: ExcelDataPeriod): DateRange | undefined {
    const lastFullMonth = getLastFullCalendarMonthInCoverage(coverage.from, coverage.to);
    if (lastFullMonth) {
        return periodToDateRange(lastFullMonth);
    }

    return periodToDateRange(coverage);
}

const FiltersContext = createContext<FiltersContextType>({
    filters: {},
    dateRange: undefined,
    doctorOptions: [defaultDoctorOption],
    filtersReady: false,
    excelDataPeriod: null,
    setFilter: () => {},
    setDateRange: () => {},
    setDoctorOptions: () => {},
    clearFilters: () => {},
});

export const FiltersProvider = ({ children }: { children: ReactNode }) => {
    const isExcelClient = dataGateway.getClientDataSource() === "excel";
    const [filters, setFilters] = useState<FiltersState>(() => safeGetFilters());
    const [dateRange, setDateRangeState] = useState<DateRange | undefined>(() => {
        if (isExcelClient) {
            // Wait for dataset metadata before choosing excel default / validating saved range.
            return undefined;
        }
        return safePeekStoredDateRange() ?? getMockDefaultDateRange();
    });
    const [doctorOptions, setDoctorOptionsState] = useState<FilterOption[]>([defaultDoctorOption]);
    const [filtersReady, setFiltersReady] = useState(!isExcelClient);
    const [excelDataPeriod, setExcelDataPeriod] = useState<ExcelDataPeriod | null>(null);
    const excelDefaultPeriodRef = useRef<DateRange | undefined>(undefined);
    const userChangedDatesRef = useRef(false);

    useEffect(() => {
        if (!isExcelClient) {
            setFiltersReady(true);
            return;
        }

        let cancelled = false;

        async function initExcelDateRange() {
            try {
                let sourceInfo = await dataGateway.getDataSourceInfo();
                if (!sourceInfo.dataPeriod?.from || !sourceInfo.dataPeriod?.to) {
                    sourceInfo = await dataGateway.getDataSourceInfo({
                        ensureLoaded: true,
                        refresh: true,
                    });
                }

                if (cancelled) return;

                const from = sourceInfo.dataPeriod?.from ?? null;
                const to = sourceInfo.dataPeriod?.to ?? null;
                const coverage = from && to ? { from, to } : null;
                setExcelDataPeriod(coverage);

                const excelDefault = coverage ? resolveExcelDefaultPeriod(coverage) : undefined;
                excelDefaultPeriodRef.current = excelDefault;

                const stored = safePeekStoredDateRange();
                const storedPeriod = dateRangeToPeriod(stored);

                let nextRange = excelDefault;

                if (stored && storedPeriod && coverage) {
                    if (!isPeriodFullyOutsideCoverage(storedPeriod, coverage)) {
                        nextRange = stored;
                    }
                } else if (stored && storedPeriod && !coverage) {
                    nextRange = stored;
                }

                setDateRangeState(nextRange);
                if (nextRange) {
                    safeSetDateRange(nextRange);
                } else {
                    safeSetDateRange(undefined);
                }
            } catch (error) {
                console.error("[FiltersProvider] Не удалось инициализировать период Excel", error);
                if (!cancelled) {
                    const fallback = safePeekStoredDateRange();
                    setDateRangeState(fallback);
                }
            } finally {
                if (!cancelled) {
                    setFiltersReady(true);
                }
            }
        }

        void initExcelDateRange();

        return () => {
            cancelled = true;
        };
    }, [isExcelClient]);

    const setFilter = useCallback((key: string, value: FilterStateValue) => {
        setFilters((currentFilters) => {
            const nextFilters = { ...currentFilters, [key]: normalizeFilterValue(key, value) };
            safeSetFilters(nextFilters);
            return nextFilters;
        });
    }, []);

    const setDateRange = useCallback((value: DateRange | undefined) => {
        userChangedDatesRef.current = true;
        setDateRangeState(value);
        safeSetDateRange(value);
    }, []);

    const setDoctorOptions = useCallback((options: FilterOption[]) => {
        const nextOptions = [defaultDoctorOption, ...options.filter((option) => option.value !== EMPTY_FILTER_VALUE)];

        setDoctorOptionsState((currentOptions) => (
            areOptionsEqual(currentOptions, nextOptions) ? currentOptions : nextOptions
        ));

        setFilters((currentFilters) => {
            const currentDoctor = normalizeFilterValue("doctor", currentFilters.doctor);
            if (!Array.isArray(currentDoctor)) {
                return currentFilters;
            }

            const allowedDoctorIds = new Set(nextOptions.map((option) => option.value));
            const nextDoctorFilter = currentDoctor.filter((doctorId) => allowedDoctorIds.has(doctorId));

            if (nextDoctorFilter.length === currentDoctor.length) {
                return currentFilters;
            }

            const nextFilters = { ...currentFilters, doctor: nextDoctorFilter };
            safeSetFilters(nextFilters);
            return nextFilters;
        });
    }, []);

    const clearFilters = useCallback(() => {
        setFilters({});
        userChangedDatesRef.current = false;

        const nextRange = isExcelClient
            ? excelDefaultPeriodRef.current ??
              (excelDataPeriod ? resolveExcelDefaultPeriod(excelDataPeriod) : undefined)
            : getMockDefaultDateRange();

        setDateRangeState(nextRange);

        if (typeof window !== "undefined") {
            localStorage.removeItem(FILTERS_STORAGE_KEY);
            if (nextRange) {
                safeSetDateRange(nextRange);
            } else {
                localStorage.removeItem(DATE_RANGE_STORAGE_KEY);
            }
        }
    }, [excelDataPeriod, isExcelClient]);

    const value = useMemo(
        () => ({
            filters,
            dateRange,
            doctorOptions,
            filtersReady,
            excelDataPeriod,
            setFilter,
            setDateRange,
            setDoctorOptions,
            clearFilters,
        }),
        [
            clearFilters,
            dateRange,
            doctorOptions,
            excelDataPeriod,
            filters,
            filtersReady,
            setDateRange,
            setDoctorOptions,
            setFilter,
        ]
    );

    return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>;
};

export const useFilters = () => useContext(FiltersContext);
