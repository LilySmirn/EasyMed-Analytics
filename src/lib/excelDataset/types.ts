export type OrganizationKey = "organization1" | "organization2";

export type ExcelEmployee = {
    organizationKey: OrganizationKey;
    organizationId: string;
    sourceId: string;
    id: string;
    position: string;
};

export type ExcelService = {
    organizationKey: OrganizationKey;
    organizationId: string;
    sourceId: string;
    id: string;
    /** Raw clinic service name from Excel `name`. */
    name: string;
    /** Excel `нормализация` column when present. */
    normalizedName: string;
    /** Excel `new_name` column when present. */
    newName: string;
    code: string;
    /** Preferred display label: newName → normalizedName → name. */
    displayName: string;
    price: number | null;
};

export type ExcelVisitType = "primary" | "repeated" | string;

export type ExcelVisit = {
    organizationKey: OrganizationKey;
    organizationId: string;
    sourceId: string;
    id: string;
    date: string;
    dateIso: string;
    employeeSourceId: string;
    employeeId: string;
    totalPrice: number | null;
    type: ExcelVisitType;
};

export type ExcelVisitService = {
    organizationKey: OrganizationKey;
    organizationId: string;
    visitSourceId: string;
    visitId: string;
    serviceSourceId: string;
    serviceId: string;
    price: number | null;
    qty: number | null;
    totalPrice: number | null;
    discount: number | null;
};

export type ExcelVisitMkb = {
    organizationKey: OrganizationKey;
    organizationId: string;
    visitSourceId: string;
    visitId: string;
    codeMkb: string;
    nameMkb: string;
};

export type ExcelOrganizationDataset = {
    organizationKey: OrganizationKey;
    organizationId: string;
    fileName: string;
    employees: ExcelEmployee[];
    services: ExcelService[];
    visits: ExcelVisit[];
    visitServices: ExcelVisitService[];
    visitMkb: ExcelVisitMkb[];
    employeesById: Map<string, ExcelEmployee>;
    servicesById: Map<string, ExcelService>;
    visitsById: Map<string, ExcelVisit>;
    visitServicesByVisitId: Map<string, ExcelVisitService[]>;
    visitMkbByVisitId: Map<string, ExcelVisitMkb[]>;
};

/** Per-organization ICD filter diagnostics for the analytical dataset. */
export type ExcelOrganizationFilterStats = {
    organizationKey: OrganizationKey;
    organizationId: string;
    visitsRaw: number;
    visitsWithMkb: number;
    visitsExcluded: number;
    visitServicesRaw: number;
    visitServicesFiltered: number;
    employeesWithMkbVisits: number;
};

/**
 * In-memory Excel payload.
 * `sourceOrganizations` — fully parsed sheets (before ICD visit filter).
 * `organizations` + index maps — analytical dataset used by all excel-mode queries
 * (visits without a non-empty ICD code and their related rows are excluded).
 */
export type ExcelDataset = {
    loadedAt: string;
    sourceOrganizations: ExcelOrganizationDataset[];
    organizations: ExcelOrganizationDataset[];
    filterStats: ExcelOrganizationFilterStats[];
    employeesById: Map<string, ExcelEmployee>;
    visitsById: Map<string, ExcelVisit>;
    servicesById: Map<string, ExcelService>;
    visitServicesByVisitId: Map<string, ExcelVisitService[]>;
    visitMkbByVisitId: Map<string, ExcelVisitMkb[]>;
};

export const ORGANIZATION_META: Record<
    OrganizationKey,
    {
        organizationId: string;
        branchValue: string;
        branchLabel: string;
        organizationLabel: string;
        fileName: string;
    }
> = {
    organization1: {
        organizationId: "org1",
        branchValue: "Филиал 1",
        branchLabel: "Филиал 1",
        organizationLabel: "Организация 1",
        fileName: "organization1.xlsx",
    },
    organization2: {
        organizationId: "org2",
        branchValue: "Филиал 2",
        branchLabel: "Филиал 2",
        organizationLabel: "Организация 2",
        fileName: "organization2.xlsx",
    },
};

export const MISSING_DATA_LABEL = "—";
export const MISSING_DATA_HINT = "Нет данных в текущей выгрузке";
