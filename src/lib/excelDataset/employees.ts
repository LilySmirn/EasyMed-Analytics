import { selectAnalyticalVisits } from "@/lib/analytics/filters";
import {
    computeVisitCountGroups,
    indexVisitCountGroups,
    readVisitCount,
} from "@/lib/analytics/service/visitCountEnrichment";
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
    nosology?: string | null;
    mkb?: string | null;
    mkbCode?: string | null;
};

function visitCountFilter(query: EmployeesQuery) {
    return {
        branch: query.branch,
        specialty: query.specialty,
        type: query.type,
        doctor: query.doctor,
        dateFrom: query.dateFrom ?? query.from,
        dateTo: query.dateTo ?? query.to,
        from: query.from,
        to: query.to,
        nosology: query.nosology,
        mkb: query.mkb,
        mkbCode: query.mkbCode,
    };
}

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
    const groups = await computeVisitCountGroups({
        filter: visitCountFilter(query),
        groupBy: "doctor",
        grain: "visit",
    });
    const byDoctor = indexVisitCountGroups(groups, (group) => [
        group.labels.doctorId ?? "",
        group.key,
    ]);

    const typeCounts = new Map<string, { primaryCount: number; repeatedCount: number }>();
    const sampleVisitByEmployee = new Map<string, (typeof selected)[number]>();

    for (const visit of selected) {
        const employeeId = visit.employeeId || "unknown";
        const bucket = typeCounts.get(employeeId) ?? {
            primaryCount: 0,
            repeatedCount: 0,
        };
        if (visit.type === "primary") {
            bucket.primaryCount += 1;
        } else if (visit.type === "repeated" || visit.type === "repeat") {
            bucket.repeatedCount += 1;
        }
        typeCounts.set(employeeId, bucket);
        if (!sampleVisitByEmployee.has(employeeId)) {
            sampleVisitByEmployee.set(employeeId, visit);
        }
    }

    const result: ExcelEmployeeListItem[] = [];

    for (const group of groups) {
        const employeeId = (group.labels.doctorId || group.key || "").trim();
        if (!employeeId) continue;

        const employee = dataset.employeesById.get(employeeId);
        const sample = sampleVisitByEmployee.get(employeeId);
        const organizationKey = (employee?.organizationKey ??
            sample?.organizationKey ??
            "organization1") as OrganizationKey;
        const counts = typeCounts.get(employeeId) ?? {
            primaryCount: 0,
            repeatedCount: 0,
        };

        result.push({
            id: employee?.id ?? employeeId,
            sourceId: employee?.sourceId ?? employeeId,
            position: employee?.position ?? "",
            label: employee
                ? formatEmployeeLabel(employee.position, employee.sourceId)
                : employeeId,
            organizationId:
                employee?.organizationId ?? sample?.organizationId ?? organizationKey,
            organizationKey,
            organizationLabel: ORGANIZATION_META[organizationKey].organizationLabel,
            visitCount: readVisitCount(byDoctor.get(employeeId) ?? group),
            primaryCount: counts.primaryCount,
            repeatedCount: counts.repeatedCount,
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
    const groups = await computeVisitCountGroups({
        filter: visitCountFilter(query),
        groupBy: "specialty",
        grain: "visit",
    });

    return groups
        .map((group) => {
            const name = (group.labels.specialty || group.key || "").trim() || "unknown";
            return {
                id: name,
                name,
                appointments: readVisitCount(group),
            };
        })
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
