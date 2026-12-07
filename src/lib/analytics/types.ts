import type { VisitServiceForMatching } from "@/lib/clinicalRecommendations/types";

/**
 * Source-agnostic analytical models.
 * Excel / future clinic API adapters map into these shapes so OUKR formulas stay unchanged.
 */

export type AnalyticalService = VisitServiceForMatching;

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

export type AnalyticalNosologyFilter = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
};

/**
 * Data-source port used by analytics engines.
 * Implementations live next to concrete sources (excel, future API).
 */
export type AnalyticalVisitSource = {
    /** Stable fingerprint of the underlying dataset (files/API revision). */
    getFingerprint(): Promise<string>;
    /** Visits matching nosology filters, with services and unique MKB codes. */
    getVisits(filter?: AnalyticalNosologyFilter): Promise<AnalyticalVisit[]>;
};
