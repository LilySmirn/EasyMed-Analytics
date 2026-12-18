export type ClinicalAgeCategory = "adult" | "child";

export type ClinicalVisitType = "primary" | "repeat" | "inpatient";

export type ClinicalMeasureCategoryId =
    | "required-diagnostics"
    | "indicated-diagnostics"
    | "treatment"
    | "medications"
    | "scales"
    | "lifestyle"
    | "vaccination"
    | "other";

/**
 * Coarse analytical section used by OUKR / measure stats.
 * Projection remaps categoryId → ClinicalTableSectionId for the UI.
 */
export type ClinicalAnalyticalSectionId =
    | "required-diagnostics"
    | "indicated-diagnostics"
    | "other";

/**
 * UI table sections in display order.
 * `factual-unmatched` — Excel services when KR is unavailable (not «Сверх КР»).
 */
export type ClinicalTableSectionId =
    | "required-diagnostics"
    | "indicated-diagnostics"
    | "treatment"
    | "medications"
    | "vaccination"
    | "other"
    | "beyond-kr"
    | "factual-unmatched";

export type ClinicalMeasureSource = "examination" | "treatment";

export type ClinicalRecommendationMeasure = {
    id: string;
    title: string;
    /** Medical service code from upstream S_CODE. Not УУР/УДД. */
    sCode: string | null;
    /** Normalized unique SMNN codes from upstream SMNN_CODE (string | string[] | null). */
    smnnCodes: string[];
    /** Upstream pers УУР+УДД composite; never used for service matching. */
    evidenceCode: string;
    categoryId: ClinicalMeasureCategoryId;
    categoryTitle: string;
    isRequired: boolean;
    source: ClinicalMeasureSource;
    crDbId: string | null;
    stage: number | null;
    isStationary: boolean;
    /** Upstream comment — prescription conditions / rationale. */
    comment: string;
    /** Upstream plan — dosing scheme / assignment conditions. */
    plan: string;
    /** Upstream duration. */
    duration: string;
    /** Upstream category_name (examinations). */
    categoryName: string | null;
    /** Upstream type (e.g. drug). */
    appointmentType: string | null;
    /** Upstream age label. */
    ageLabel: string | null;
    groupId: string | null;
    isOfflabel: boolean;
};

/**
 * Full source measure variant preserved under an aggregated table row.
 * Carries clinical detail lost by compact display aggregation.
 */
export type MeasureVariant = {
    measureId: string;
    recommendationId: string;
    recommendationTitle: string;
    mkbCode: string;
    ageCategory: ClinicalAgeCategory;
    visitType: ClinicalVisitType;
    title: string;
    sCode: string | null;
    smnnCodes: string[];
    categoryId: ClinicalMeasureCategoryId;
    categoryTitle: string;
    isRequired: boolean;
    comment: string;
    plan: string;
    duration: string;
    stage: number | null;
    source: ClinicalMeasureSource;
    crDbId: string | null;
    evidenceCode: string;
    categoryName: string | null;
    appointmentType: string | null;
    ageLabel: string | null;
    groupId: string | null;
    isOfflabel: boolean;
    isStationary: boolean;
};

/** @deprecated Use MeasureVariant — kept as alias for transitional call sites. */
export type MeasureProvenance = MeasureVariant;

export type ClinicalRecommendationCandidate = {
    /** Upstream cr_m_id */
    id: string;
    title: string;
    mkbCode: string;
    ageCategory: ClinicalAgeCategory;
    visitType: ClinicalVisitType;
    status: string;
    source: string;
    mkbCodes: string[];
    dateApprovement: string;
    dateReview: string;
    measures: ClinicalRecommendationMeasure[];
};

export type ClinicalRecommendationsResponse = {
    code: string;
    recommendations: ClinicalRecommendationCandidate[];
};

export type VisitServiceForMatching = {
    id: string;
    serviceId: string;
    code: string;
    name: string;
    originalName: string;
    normalizedName: string;
    newName: string;
    price: string | null;
};

export type AppointmentTableRow = {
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
    section: ClinicalTableSectionId;
    matchedVisitServiceId: string | null;
    /**
     * When this display row shares a factual service with another section,
     * the price is shown only on the priority section. This names that section.
     */
    priceAccountedInSection?: ClinicalTableSectionId | null;
    /** Full source measure variants aggregated into this display row. */
    variants: MeasureVariant[];
    /** Alias of variants (compat with earlier provenance naming). */
    provenance: MeasureVariant[];
};

export type CandidateMatchScore = {
    candidate: ClinicalRecommendationCandidate;
    matchCount: number;
    measureCount: number;
    matchRatio: number;
    matchedMeasureIds: string[];
    matchedVisitServiceIds: string[];
    /** Exact measureId → visitServiceId pairs from matching (for compact-cache hydrate). */
    pairs: Array<{ measureId: string; visitServiceId: string }>;
};

export type RecommendationFallbackReason = "no-matches" | "tie-broken";

export type RecommendationSelectionResult =
    | {
          status: "selected";
          selected: CandidateMatchScore;
          scored: CandidateMatchScore[];
          /**
           * True when the winner was not uniquely determined by factual service matches
           * (zero matches, or a matchCount/matchRatio tie resolved by age / deterministic order).
           */
          selectedViaFallback: boolean;
          fallbackReason: RecommendationFallbackReason | null;
      }
    | {
          /** Kept for callers that still pass unresolved selections into the table builder. */
          status: "ambiguous";
          reason: "tie" | "no-matches";
          scored: CandidateMatchScore[];
      }
    | {
          status: "empty";
          reason: "no-candidates";
          scored: [];
      };

export type AppointmentDetailService = VisitServiceForMatching & {
    assigned: boolean | null;
    reasonNotAssigned: string;
    completed: boolean | null;
    isClinicalRecommendation: boolean | null;
    isRequiredByClinicalRecommendation: boolean | null;
    missingMetricsHint?: string;
};

export type AppointmentDetailsPayload = {
    services: AppointmentDetailService[];
    mkbCodes: string[];
    visitType: string | null;
    doctorId: string | null;
    visitDate: string | null;
    visitNumber: string | null;
    /** Reserved for future Excel/source KR identifiers. Currently always null. */
    clinicalRecommendationIds: string[] | null;
    source: "excel" | "mock";
    /**
     * When true, `rows` were projected on the server via analytics hydrate
     * (no client-side rematching required).
     */
    serverEnriched?: boolean;
    /** Server-projected appointment table rows (Stage 4). */
    rows?: AppointmentTableRow[];
    enrichment?: {
        unresolvedMkb: Array<{
            mkbCode: string;
            reason: string;
            candidates: Array<{
                id: string;
                title: string;
                ageCategory: string;
                matchCount: number;
                matchRatio: number;
            }>;
        }>;
        failedMkb: string[];
        selectedRecommendations: Array<{
            mkbCode: string;
            recommendationId: string;
            title: string;
            ageCategory: string;
            matchCount: number;
            matchRatio: number;
            selectedViaFallback: boolean;
            fallbackReason: RecommendationFallbackReason | null;
        }>;
        status: string;
        oukr: number | null;
        matchedRequired: number | null;
        appointmentOukrPercent: number | null;
    };
};
