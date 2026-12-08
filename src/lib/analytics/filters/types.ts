/**
 * Source-agnostic analytical filtering.
 * Independent of Excel, OUKR, pages, and metric readiness.
 */

/** Grain used when computing indicators for a selection (not a filter predicate). */
export type AnalyticalLevel = "visit" | "visit-mkb";

/**
 * Normalized selection criteria after query parsing.
 * Empty arrays / null mean “no restriction”.
 * `emptySelection: true` forces an empty visit set (e.g. empty doctor intersection).
 */
export type NormalizedAnalyticalFilter = {
    /** Resolved organization keys; null = all organizations. */
    organizationKeys: string[] | null;
    /** Scoped employee IDs; empty = all doctors. */
    doctorIds: string[];
    /** Specialty filter values (OR); empty = all. */
    specialties: string[];
    /** Raw visit-type filter values (OR); empty = all. Matching rules are shared. */
    visitTypes: string[];
    /** Inclusive ISO date bound YYYY-MM-DD. */
    dateFrom: string | null;
    /** Inclusive ISO date bound YYYY-MM-DD. */
    dateTo: string | null;
    /**
     * Exact ICD codes (OR). Compared via canonical uppercase identity;
     * stored values may keep source casing. Matching visits keep their full mkbCodes list.
     * Empty = no MKB restriction.
     */
    mkbCodes: string[];
    /**
     * When true, selection is intentionally empty (invalid intersection / explicit none).
     * Distinct from “no doctor filter”.
     */
    emptySelection: boolean;
};

/**
 * Raw filter input as accepted by APIs / TopFilters query strings.
 * Aliases preserved for backward compatibility.
 */
export type AnalyticalFilterInput = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    /** Alias of doctor (appointments page / API). */
    doctorId?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
    /** Exact ICD code(s), comma-separated or single. */
    nosology?: string | null;
    mkb?: string | null;
    mkbCode?: string | null;
};

/**
 * Drill-down / page navigation context — separate from global TopFilters.
 * Combined with global filters via `combineAnalyticalFilter`.
 */
export type AnalyticalPageContext = {
    /** Fixed doctor from URL (`/appointments?id=`). */
    doctorId?: string | null;
    /** Exact ICD from nosology drill-down. */
    nosologyCode?: string | null;
    /**
     * Specialty from URL context. When set, overrides global specialty
     * (existing appointments drill-down behavior).
     */
    specialty?: string | null;
    /** Indicator grain for consumers; does not alter visit membership. */
    analysisLevel?: AnalyticalLevel;
};

/**
 * Minimal visit shape required for selection.
 * Full AnalyticalVisit / ExcelVisit may be passed as long as these fields exist.
 */
export type FilterableVisit = {
    id: string;
    visitType?: string | null;
    type?: string | null;
    dateIso?: string | null;
    employeeId?: string | null;
    organizationKey?: string | null;
    specialty?: string | null;
    /** When absent, MKB filter is skipped for this visit (caller must pre-filter). */
    mkbCodes?: string[] | null;
};

export type AnalyticalSelectionResult<T extends FilterableVisit = FilterableVisit> = {
    visits: T[];
    visitIds: string[];
    filter: NormalizedAnalyticalFilter;
    /** Effective analysis level for this selection (default visit). */
    analysisLevel: AnalyticalLevel;
};
