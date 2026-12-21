import type { VisitServiceForMatching } from "@/lib/clinicalRecommendations/types";

/**
 * Source-agnostic analytical visit models.
 * Excel / future clinic API adapters map into these shapes so process/metrics stay unchanged.
 * Processed visit results live in `analytics/process/types`.
 */

export type AnalyticalService = VisitServiceForMatching & {
    /** Source quantity from visit-service.qty; not a multiplier for assignment counts. */
    qty?: number | null;
    /** Unscoped clinic serviceID from the source line. */
    serviceSourceId?: string | null;
};

export type AnalyticalDiagnosis = {
    /** Raw/display ICD code from the source (trimmed). */
    code: string;
    name?: string | null;
};

export type AnalyticalVisit = {
    id: string;
    visitType: string | null;
    dateIso: string | null;
    employeeId: string | null;
    organizationKey: string | null;
    /** Unique ICD codes for the visit (source casing preserved for nosology id matching). */
    mkbCodes: string[];
    services: AnalyticalService[];
    /** Optional specialty/position for filter parity with nosologies. */
    specialty?: string | null;
};

/**
 * Raw filter input for AnalyticalVisitSource.
 * Prefer NormalizedAnalyticalFilter / normalizeAnalyticalFilter from analytics/filters.
 */
export type AnalyticalNosologyFilter = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    doctorId?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
    nosology?: string | null;
    mkb?: string | null;
    mkbCode?: string | null;
};

/**
 * Data-source port used by analytics engines.
 * Implementations live next to concrete sources (excel, future API).
 * Filtering is source-agnostic via analytics/filters once visits are loaded.
 */
export type AnalyticalVisitSource = {
    /** Stable fingerprint of the underlying dataset (files/API revision). */
    getFingerprint(): Promise<string>;
    /** Visits matching analytical filters, with services and unique MKB codes. */
    getVisits(filter?: AnalyticalNosologyFilter): Promise<AnalyticalVisit[]>;
};
