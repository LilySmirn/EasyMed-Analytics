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
    type ExcelVisit,
    type ExcelVisitMkb,
    type OrganizationKey,
} from "@/lib/excelDataset/types";

export type ExcelNosologyListItem = {
    id: string;
    code: string;
    name: string;
    appointments: number;
    primaryAppointments: number;
    repeatAppointments: number;
};

export type ExcelNosologyDoctorListItem = {
    id: string;
    sourceId: string;
    position: string;
    label: string;
    organizationId: string;
    organizationKey: OrganizationKey;
    organizationLabel: string;
    diagnosesCount: number;
};

export type NosologiesQuery = {
    branch?: string | null;
    specialty?: string | null;
    type?: string | null;
    doctor?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    from?: string | null;
    to?: string | null;
};

export type NosologyNameDiscrepancy = {
    code: string;
    names: Array<{ name: string; count: number }>;
    chosenName: string;
};

export type NosologyDiagnostics = {
    uniqueVisitsTotal: number;
    uniqueCodesByOrganization: Record<string, number>;
    uniqueCodesTotal: number;
    visitsWithMultipleCodes: number;
    duplicateVisitCodeLinks: number;
    nameDiscrepancies: NosologyNameDiscrepancy[];
};

type CodeAgg = {
    code: string;
    visitIds: Set<string>;
    primaryVisitIds: Set<string>;
    repeatedVisitIds: Set<string>;
    nameCounts: Map<string, number>;
};

function filterVisitsForQuery(visits: ExcelVisit[], query: NosologiesQuery): ExcelVisit[] {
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

function chooseMostFrequentName(nameCounts: Map<string, number>): string {
    let bestName = "";
    let bestCount = -1;

    Array.from(nameCounts.entries()).forEach(([name, count]) => {
        if (count > bestCount) {
            bestName = name;
            bestCount = count;
            return;
        }

        if (count === bestCount && name.localeCompare(bestName, "ru") < 0) {
            bestName = name;
        }
    });

    return bestName;
}

export function formatNosologyDisplayName(code: string, diagnosisName: string): string {
    const trimmedName = diagnosisName.trim();
    if (!trimmedName) {
        return code;
    }

    // Excel nameMkb often already starts with the ICD code — avoid "K00.0 K00.0 …".
    const codePrefix = `${code} `;
    if (
        trimmedName === code ||
        trimmedName.startsWith(codePrefix) ||
        trimmedName.toLowerCase().startsWith(codePrefix.toLowerCase())
    ) {
        return trimmedName;
    }

    return `${code} ${trimmedName}`;
}

function collectFilteredVisits(
    query: NosologiesQuery,
    dataset: Awaited<ReturnType<typeof getExcelDataset>>
): ExcelVisit[] {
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

    return visits.filter((visit) => {
        const employee = dataset.employeesById.get(visit.employeeId);
        return matchesSpecialty(employee?.position, query.specialty);
    });
}

function uniqueCodesForVisit(rows: ExcelVisitMkb[]): string[] {
    const codes = new Set<string>();
    for (const row of rows) {
        const code = row.codeMkb.trim();
        if (code) {
            codes.add(code);
        }
    }
    return Array.from(codes);
}

/**
 * Nosology catalog / analytics for excel mode.
 * Groups by exact ICD code (no range aggregation). Same codes across orgs merge
 * when both organizations are selected. Each visit is counted once per code.
 */
export async function queryExcelNosologies(
    query: NosologiesQuery = {}
): Promise<ExcelNosologyListItem[]> {
    const dataset = await getExcelDataset();
    const visits = collectFilteredVisits(query, dataset);
    const aggregates = new Map<string, CodeAgg>();

    for (const visit of visits) {
        const mkbRows = dataset.visitMkbByVisitId.get(visit.id) ?? [];
        const codes = uniqueCodesForVisit(mkbRows);

        // Count name frequencies from all non-empty name rows for this visit.
        const nameFrequencyForVisit = new Map<string, Map<string, number>>();
        for (const row of mkbRows) {
            const code = row.codeMkb.trim();
            const name = row.nameMkb.trim();
            if (!code || !name) continue;
            const bucket = nameFrequencyForVisit.get(code) ?? new Map<string, number>();
            bucket.set(name, (bucket.get(name) ?? 0) + 1);
            nameFrequencyForVisit.set(code, bucket);
        }

        for (const code of codes) {
            let agg = aggregates.get(code);
            if (!agg) {
                agg = {
                    code,
                    visitIds: new Set(),
                    primaryVisitIds: new Set(),
                    repeatedVisitIds: new Set(),
                    nameCounts: new Map(),
                };
                aggregates.set(code, agg);
            }

            if (agg.visitIds.has(visit.id)) {
                continue;
            }

            agg.visitIds.add(visit.id);

            if (visit.type === "primary") {
                agg.primaryVisitIds.add(visit.id);
            } else if (visit.type === "repeated" || visit.type === "repeat") {
                agg.repeatedVisitIds.add(visit.id);
            }

            const namesForCode = nameFrequencyForVisit.get(code);
            if (namesForCode) {
                Array.from(namesForCode.entries()).forEach(([name, count]) => {
                    agg.nameCounts.set(name, (agg.nameCounts.get(name) ?? 0) + count);
                });
            }
        }
    }

    return Array.from(aggregates.values())
        .map((agg) => {
            const diagnosisName = chooseMostFrequentName(agg.nameCounts);
            return {
                id: agg.code,
                code: agg.code,
                name: formatNosologyDisplayName(agg.code, diagnosisName),
                appointments: agg.visitIds.size,
                primaryAppointments: agg.primaryVisitIds.size,
                repeatAppointments: agg.repeatedVisitIds.size,
            };
        })
        .sort((left, right) => {
            if (right.appointments !== left.appointments) {
                return right.appointments - left.appointments;
            }
            return left.code.localeCompare(right.code, "ru");
        });
}

/**
 * Doctors who have at least one visit with the selected ICD code under current filters.
 * diagnosesCount = unique visits with that code.
 */
export async function queryExcelNosologyDoctors(
    nosologyCode: string,
    query: NosologiesQuery = {}
): Promise<ExcelNosologyDoctorListItem[]> {
    const code = nosologyCode.trim();
    if (!code) return [];

    const dataset = await getExcelDataset();
    const visits = collectFilteredVisits(query, dataset);
    const countsByEmployee = new Map<string, number>();

    for (const visit of visits) {
        const mkbRows = dataset.visitMkbByVisitId.get(visit.id) ?? [];
        const hasCode = mkbRows.some((row) => row.codeMkb.trim() === code);
        if (!hasCode) continue;

        countsByEmployee.set(
            visit.employeeId,
            (countsByEmployee.get(visit.employeeId) ?? 0) + 1
        );
    }

    const result: ExcelNosologyDoctorListItem[] = [];

    Array.from(countsByEmployee.entries()).forEach(([employeeId, diagnosesCount]) => {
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
            diagnosesCount,
        });
    });

    return result.sort((left, right) => {
        if (right.diagnosesCount !== left.diagnosesCount) {
            return right.diagnosesCount - left.diagnosesCount;
        }
        const byPosition = left.position.localeCompare(right.position, "ru");
        if (byPosition !== 0) return byPosition;
        return Number(left.sourceId) - Number(right.sourceId);
    });
}

/**
 * Diagnostics over the analytical dataset (optionally scoped by organization filter).
 * Used for verification reports — does not apply calendar/type filters.
 */
export async function getExcelNosologyDiagnostics(
    branch?: string | null
): Promise<NosologyDiagnostics> {
    const dataset = await getExcelDataset();
    const organizationKeys = resolveOrganizationKeysFromBranch(branch);

    let orgs = dataset.organizations;
    if (organizationKeys) {
        const allowed = new Set(organizationKeys);
        orgs = orgs.filter((org) => allowed.has(org.organizationKey));
    }

    const uniqueCodesByOrganization: Record<string, number> = {};
    const allCodes = new Set<string>();
    const allVisitIds = new Set<string>();
    let visitsWithMultipleCodes = 0;
    let duplicateVisitCodeLinks = 0;
    const nameCountsByCode = new Map<string, Map<string, number>>();

    for (const org of orgs) {
        const orgCodes = new Set<string>();

        for (const visit of org.visits) {
            allVisitIds.add(visit.id);
            const rows = org.visitMkbByVisitId.get(visit.id) ?? [];
            const seenCodes = new Set<string>();
            const pairCounts = new Map<string, number>();

            for (const row of rows) {
                const code = row.codeMkb.trim();
                if (!code) continue;

                orgCodes.add(code);
                allCodes.add(code);
                seenCodes.add(code);

                const pairKey = `${visit.id}||${code}`;
                pairCounts.set(pairKey, (pairCounts.get(pairKey) ?? 0) + 1);

                const name = row.nameMkb.trim();
                if (!name) continue;
                const nameMap = nameCountsByCode.get(code) ?? new Map<string, number>();
                nameMap.set(name, (nameMap.get(name) ?? 0) + 1);
                nameCountsByCode.set(code, nameMap);
            }

            if (seenCodes.size > 1) {
                visitsWithMultipleCodes += 1;
            }

            Array.from(pairCounts.values()).forEach((count) => {
                if (count > 1) {
                    duplicateVisitCodeLinks += count - 1;
                }
            });
        }

        uniqueCodesByOrganization[org.organizationKey] = orgCodes.size;
    }

    const nameDiscrepancies: NosologyNameDiscrepancy[] = [];

    Array.from(nameCountsByCode.entries()).forEach(([code, nameMap]) => {
        if (nameMap.size <= 1) return;

        const names = Array.from(nameMap.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((left, right) => {
                if (right.count !== left.count) return right.count - left.count;
                return left.name.localeCompare(right.name, "ru");
            });

        nameDiscrepancies.push({
            code,
            names,
            chosenName: chooseMostFrequentName(nameMap),
        });
    });

    nameDiscrepancies.sort((left, right) => left.code.localeCompare(right.code, "ru"));

    return {
        uniqueVisitsTotal: allVisitIds.size,
        uniqueCodesByOrganization,
        uniqueCodesTotal: allCodes.size,
        visitsWithMultipleCodes,
        duplicateVisitCodeLinks,
        nameDiscrepancies,
    };
}
