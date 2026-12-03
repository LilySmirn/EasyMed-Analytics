import type {
    ExcelOrganizationDataset,
    ExcelOrganizationFilterStats,
} from "@/lib/excelDataset/types";

function groupBy<T>(items: T[], keyFn: (item: T) => string): Map<string, T[]> {
    const map = new Map<string, T[]>();

    for (const item of items) {
        const key = keyFn(item);
        if (!key) continue;
        const bucket = map.get(key);
        if (bucket) {
            bucket.push(item);
        } else {
            map.set(key, [item]);
        }
    }

    return map;
}

/** Non-empty ICD code: rejects null/undefined/"" / whitespace-only. */
export function isNonEmptyMkbCode(code: unknown): boolean {
    if (code == null) return false;
    if (typeof code !== "string") {
        return String(code).trim().length > 0;
    }
    return code.trim().length > 0;
}

function visitHasNonEmptyMkb(
    visitId: string,
    visitMkbByVisitId: Map<string, { codeMkb: string }[]>
): boolean {
    const rows = visitMkbByVisitId.get(visitId) ?? [];
    return rows.some((row) => isNonEmptyMkbCode(row.codeMkb));
}

/**
 * Builds the analytical org dataset from a fully parsed source org dataset.
 * Keeps employee/service dictionaries intact; drops visits without ICD and related rows.
 * Matching is org-scoped via already-prefixed visitId values (organizationId:sourceId).
 */
export function filterOrganizationDatasetForAnalytics(
    source: ExcelOrganizationDataset
): {
    dataset: ExcelOrganizationDataset;
    stats: ExcelOrganizationFilterStats;
} {
    const visits = source.visits.filter((visit) =>
        visitHasNonEmptyMkb(visit.id, source.visitMkbByVisitId)
    );
    const keptVisitIds = new Set(visits.map((visit) => visit.id));

    const visitServices = source.visitServices.filter((item) =>
        keptVisitIds.has(item.visitId)
    );
    const visitMkb = source.visitMkb.filter(
        (item) => keptVisitIds.has(item.visitId) && isNonEmptyMkbCode(item.codeMkb)
    );

    const visitsById = new Map(visits.map((item) => [item.id, item]));
    const visitServicesByVisitId = groupBy(visitServices, (item) => item.visitId);
    const visitMkbByVisitId = groupBy(visitMkb, (item) => item.visitId);

    const employeesWithMkbVisits = new Set(visits.map((visit) => visit.employeeId)).size;

    const dataset: ExcelOrganizationDataset = {
        organizationKey: source.organizationKey,
        organizationId: source.organizationId,
        fileName: source.fileName,
        employees: source.employees,
        services: source.services,
        visits,
        visitServices,
        visitMkb,
        employeesById: source.employeesById,
        servicesById: source.servicesById,
        visitsById,
        visitServicesByVisitId,
        visitMkbByVisitId,
    };

    const stats: ExcelOrganizationFilterStats = {
        organizationKey: source.organizationKey,
        organizationId: source.organizationId,
        visitsRaw: source.visits.length,
        visitsWithMkb: visits.length,
        visitsExcluded: source.visits.length - visits.length,
        visitServicesRaw: source.visitServices.length,
        visitServicesFiltered: visitServices.length,
        employeesWithMkbVisits,
    };

    return { dataset, stats };
}

export function formatOrganizationFilterStats(
    stats: ExcelOrganizationFilterStats
): Record<string, string | number> {
    return {
        organization: stats.organizationKey,
        visitsRaw: stats.visitsRaw,
        visitsWithMkb: stats.visitsWithMkb,
        visitsExcluded: stats.visitsExcluded,
        visitServicesRaw: stats.visitServicesRaw,
        visitServicesFiltered: stats.visitServicesFiltered,
        employeesWithMkbVisits: stats.employeesWithMkbVisits,
    };
}
