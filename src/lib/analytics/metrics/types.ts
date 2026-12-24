import type {
    CalculationLevel,
    DataDependencyKind,
    ProcessedVisit,
    ProcessedVisitMkb,
} from "@/lib/analytics/process/types";

export type AggregationKind =
    | "sum"
    | "count"
    | "countUnique"
    | "countWhere"
    | "arithmeticMean"
    | "weightedMean"
    | "ratioOfSums"
    | "percent"
    | "periodComparison"
    | "custom";

export type MetricNullPolicy = {
    /** Whether null individual values are excluded from aggregation. Default true. */
    excludeNullFromAggregate?: boolean;
    /** Whether explicit 0 participates in averages. Default true. */
    includeZero?: boolean;
};

export type MetricCompletenessPolicy = {
    /**
     * When a required dependency is pending/missing/error, individual value is null
     * and completeness reflects that dependency — not the whole visit.
     */
    requiredDependencies: DataDependencyKind[];
};

export type MetricUnit = ProcessedVisitMkb | ProcessedVisit | Record<string, unknown>;

/**
 * Typed description of one analytical indicator.
 * OUKR / assignability are the first registered consumers — not the core model.
 */
export type MetricDefinition<TUnit extends MetricUnit = MetricUnit> = {
    id: string;
    label: string;
    /** Individual calculation grain. Aggregates / LFL use higher levels. */
    level: CalculationLevel;
    /** Data dependencies. Metrics without clinicalRecommendations must not wait for KR. */
    requires: DataDependencyKind[];
    aggregation: AggregationKind;
    nullPolicy?: MetricNullPolicy;
    completeness?: MetricCompletenessPolicy & {
        /**
         * When true, a visit with incomplete diagnosis coverage may still contribute
         * a value computed from the reliably processed KR part.
         */
        allowPartialDiagnosisCoverage?: boolean;
    };
    /**
     * Individual formula for one calculation unit.
     * Return null when the value is undefined / must be excluded.
     */
    computeIndividual: (unit: TUnit) => number | null;
    /**
     * Optional custom aggregator when aggregation === "custom"
     * or when weighted / ratio rules need more than a kind tag.
     */
    aggregate?: (values: Array<number | null>, units?: TUnit[]) => number | null;
};

export type MetricRegistry = {
    register<TUnit extends MetricUnit>(definition: MetricDefinition<TUnit>): void;
    get(id: string): MetricDefinition | undefined;
    list(): MetricDefinition[];
    has(id: string): boolean;
};
