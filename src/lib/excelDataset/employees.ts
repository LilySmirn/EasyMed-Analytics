import { selectAnalyticalVisits } from "@/lib/analytics/filters";
import { getExcelDataset } from "@/lib/excelDataset/cache";
import { formatEmployeeLabel } from "@/lib/excelDataset/filterUtils";
import { mapExcelVisitsToFilterable } from "@/lib/excelDataset/mapFilterableVisits";
import {
    ORGANIZATION_META,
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

/**
 * Doctor catalog / analytics for excel mode.
 * Uses the analytical dataset (visits with non-empty ICD only).
 * Date range is applied only when dateFrom/dateTo are provided.
 * Visit membership comes from the shared analytics/filters selector.
 */
export async function queryExcelEmployees(
    query: EmployeesQuery = {}
): Promise<ExcelEmployeeListItem[]> {
    const dataset = await getExcelDataset();
    const selected = selectAnalyticalVisits(mapExcelVisitsToFilterable(dataset), query).visits;

    const byEmployee = new Map<
        string,
        { visitCount: number; primaryCount: number; repeatedCount: number }
    >();

    for (const visit of selected) {
        const employeeId = visit.employeeId;
        if (!employeeId) continue;
        const bucket = byEmployee.get(employeeId) ?? {
            visitCount: 0,
            primaryCount: 0,
            repeatedCount: 0,
        };
        bucket.visitCount += 1;
        if (visit.type === "primary") {
            bucket.primaryCount += 1;
        } else if (visit.type === "repeated" || visit.type === "repeat") {
            bucket.repeatedCount += 1;
        }
        byEmployee.set(employeeId, bucket);
    }

    const result: ExcelEmployeeListItem[] = [];

    Array.from(byEmployee.entries()).forEach(([employeeId, counts]) => {
        const employee = dataset.employeesById.get(employeeId);
        if (!employee) return;

        result.push({
            id: employee.id,
            sourceId: employee.sourceId,
            position: employee.position,
            label: formatEmployeeLabel(employee.position, employee.sourceId),
            organizationId: employee.organizationId,
            organizationKey: employee.organizationKey,
            organizationLabel: ORGANIZATION_META[employee.organizationKey].organizationLabel,
            visitCount: counts.visitCount,
            primaryCount: counts.primaryCount,
            repeatedCount: counts.repeatedCount,
        });
    });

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
    const selected = selectAnalyticalVisits(mapExcelVisitsToFilterable(dataset), query).visits;
    const counts = new Map<string, number>();

    for (const visit of selected) {
        const position = (visit.specialty ?? "").trim();
        if (!position) continue;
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
