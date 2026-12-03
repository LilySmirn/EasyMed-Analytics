import { getExcelDataset } from "@/lib/excelDataset/cache";
import { toLocalDayTime } from "@/lib/excelDataset/format";
import {
    formatEmployeeLabel,
    matchesSpecialty,
    matchesVisitType,
    parseListParam,
    resolveOrganizationKeysFromBranch,
} from "@/lib/excelDataset/filterUtils";
import {
    ORGANIZATION_META,
    type ExcelEmployee,
    type ExcelVisit,
    type OrganizationKey,
} from "@/lib/excelDataset/types";

export type ExcelEmployeeListItem = {
    id: string;
    sourceId: string;
    position: string;
    label: string;
    organizationId: string;
    organizationKey: OrganizationKey;
    organizationLabel: string;
    visitCount: number;
    primaryCount: number;
    repeatedCount: number;
};

export type ExcelSpecialtyListItem = {
    id: string;
    name: string;
    appointments: number;
};

export type EmployeesQuery = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    /**
     * When present, visit metrics are limited to this window.
     * Catalog callers (TopFilters / left drawer) omit dates → full export period.
     */
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
};

function filterVisitsForQuery(visits: ExcelVisit[], query: EmployeesQuery): ExcelVisit[] {
    const from = query.dateFrom || query.from;
    const to = query.dateTo || query.to;
    const fromTime = toLocalDayTime(from);
    const toTime = toLocalDayTime(to);

    return visits.filter((visit) => {
        if (!matchesVisitType(visit.type, query.type)) {
            return false;
        }

        if (fromTime !== undefined || toTime !== undefined) {
            const visitTime = toLocalDayTime(visit.dateIso);
            if (visitTime === undefined) return false;
            if (fromTime !== undefined && visitTime < fromTime) return false;
            if (toTime !== undefined && visitTime > toTime) return false;
        }

        return true;
    });
}

/**
 * Doctor catalog / analytics for excel mode.
 * Uses the analytical dataset (visits with non-empty ICD only).
 * Date range is applied only when dateFrom/dateTo are provided.
 */
export async function queryExcelEmployees(
    query: EmployeesQuery = {}
): Promise<ExcelEmployeeListItem[]> {
    const dataset = await getExcelDataset();
    const organizationKeys = resolveOrganizationKeysFromBranch(query.branch);
    const doctorIds = new Set(parseListParam(query.doctor));

    let employees: ExcelEmployee[] = dataset.organizations.flatMap((org) => org.employees);

    if (organizationKeys) {
        const allowed = new Set(organizationKeys);
        employees = employees.filter((employee) => allowed.has(employee.organizationKey));
    }

    if (doctorIds.size > 0) {
        employees = employees.filter((employee) => doctorIds.has(employee.id));
    }

    employees = employees.filter((employee) => matchesSpecialty(employee.position, query.specialty));

    const result: ExcelEmployeeListItem[] = [];

    for (const employee of employees) {
        const visits =
            dataset.organizations
                .find((org) => org.organizationKey === employee.organizationKey)
                ?.visits.filter((visit) => visit.employeeId === employee.id) ?? [];

        const typedVisits = filterVisitsForQuery(visits, query);

        // Only employees with at least one ICD-bearing visit (already in analytical dataset).
        if (typedVisits.length === 0) {
            continue;
        }

        const primaryCount = typedVisits.filter((visit) => visit.type === "primary").length;
        const repeatedCount = typedVisits.filter(
            (visit) => visit.type === "repeated" || visit.type === "repeat"
        ).length;

        result.push({
            id: employee.id,
            sourceId: employee.sourceId,
            position: employee.position,
            label: formatEmployeeLabel(employee.position, employee.sourceId),
            organizationId: employee.organizationId,
            organizationKey: employee.organizationKey,
            organizationLabel: ORGANIZATION_META[employee.organizationKey].organizationLabel,
            visitCount: typedVisits.length,
            primaryCount,
            repeatedCount,
        });
    }

    return result.sort((left, right) => {
        if (right.visitCount !== left.visitCount) {
            return right.visitCount - left.visitCount;
        }
        const byPosition = left.position.localeCompare(right.position, "ru");
        if (byPosition !== 0) return byPosition;
        return Number(left.sourceId) - Number(right.sourceId);
    });
}

/**
 * Specialty analytics for excel mode.
 *
 * Grouping rule: each visit is counted once under the employee's full `position`
 * string from the employee sheet (same catalog as TopFilters / drawer).
 * Multi-specialty labels such as "Терапевт,ортопед" are kept as a single specialty
 * value and are NOT split — this avoids double-counting the same visit in totals.
 */
export async function queryExcelSpecialties(
    query: EmployeesQuery = {}
): Promise<ExcelSpecialtyListItem[]> {
    const dataset = await getExcelDataset();
    const organizationKeys = resolveOrganizationKeysFromBranch(query.branch);
    const doctorIds = new Set(parseListParam(query.doctor));

    let visits = dataset.organizations.flatMap((org) => org.visits);

    if (organizationKeys) {
        const allowed = new Set(organizationKeys);
        visits = visits.filter((visit) => allowed.has(visit.organizationKey));
    }

    if (doctorIds.size > 0) {
        visits = visits.filter((visit) => doctorIds.has(visit.employeeId));
    }

    visits = filterVisitsForQuery(visits, query);

    const counts = new Map<string, number>();

    for (const visit of visits) {
        const employee = dataset.employeesById.get(visit.employeeId);
        const position = (employee?.position ?? "").trim();
        if (!position) continue;
        if (!matchesSpecialty(position, query.specialty)) continue;

        counts.set(position, (counts.get(position) ?? 0) + 1);
    }

    return Array.from(counts.entries())
        .map(([name, appointments]) => ({
            id: name,
            name,
            appointments,
        }))
        .sort((left, right) => {
            if (right.appointments !== left.appointments) {
                return right.appointments - left.appointments;
            }
            return left.name.localeCompare(right.name, "ru");
        });
}

export async function getExcelSpecialtyOptions(
    branch?: string | null
): Promise<Array<{ value: string; label: string }>> {
    const employees = await queryExcelEmployees({ branch });
    const unique = new Map<string, string>();

    for (const employee of employees) {
        const position = employee.position.trim();
        if (!position) continue;
        unique.set(position, position);
    }

    return Array.from(unique.entries())
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label, "ru"));
}

export function getExcelOrganizationOptions(
    allowedKeys?: OrganizationKey[]
): Array<{ value: string; label: string }> {
    const keys =
        allowedKeys && allowedKeys.length > 0
            ? allowedKeys
            : (Object.keys(ORGANIZATION_META) as OrganizationKey[]);

    return keys.map((key) => ({
        value: ORGANIZATION_META[key].branchValue,
        label: ORGANIZATION_META[key].organizationLabel,
    }));
}
