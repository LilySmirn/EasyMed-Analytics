import { formatMoney, toLocalDayTime } from "@/lib/excelDataset/format";
import { getExcelDataset } from "@/lib/excelDataset/cache";
import {
    matchesSpecialty,
    matchesVisitType,
    parseListParam,
    resolveOrganizationKeysFromBranch,
} from "@/lib/excelDataset/filterUtils";
import {
    MISSING_DATA_HINT,
    MISSING_DATA_LABEL,
    type ExcelVisit,
    type OrganizationKey,
} from "@/lib/excelDataset/types";

export type ExcelAppointmentListItem = {
    id: string;
    doctorId: string;
    date: string;
    number: string;
    diagnosisType: Array<{ mkbCode: string; cr_id: string }>;
    requiredServices: number | null;
    assignedRequired: number | null;
    assignedTotal: number | null;
    assignmentPercent: number | null;
    completionPercent: number | null;
    deviationPercent: number | null;
    revenue: string | null;
    lostRevenue: string | null;
    visitType: string;
    easyMed: null;
    insurance: null;
    employeePosition: string | null;
    organizationId: string;
    organizationKey: OrganizationKey;
    missingMetricsHint: string;
};

export type ExcelAppointmentDetailItem = {
    id: string;
    serviceId: string;
    code: string;
    name: string;
    originalName: string;
    normalizedName: string;
    newName: string;
    assigned: boolean | null;
    reasonNotAssigned: string;
    price: string | null;
    completed: boolean | null;
    isClinicalRecommendation: boolean | null;
    isRequiredByClinicalRecommendation: boolean | null;
    missingMetricsHint: string;
};

export type ExcelAppointmentDetailsPayload = {
    services: ExcelAppointmentDetailItem[];
    mkbCodes: string[];
    visitType: string | null;
    doctorId: string | null;
    visitDate: string | null;
    visitNumber: string | null;
    /** Reserved for future source KR ids. Always null until Excel provides them. */
    clinicalRecommendationIds: null;
    source: "excel";
};

export type AppointmentsQuery = {
    /** Org-scoped employee id(s), comma-separated. Alias of `doctor`. */
    doctorId?: string | null;
    /** Same allowlist as doctorId (TopFilters multi-select). */
    doctor?: string | null;
    from?: string | null;
    to?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    type?: string | null;
    specialty?: string | null;
    branch?: string | null;
    /** Exact ICD code — when set, only visits that include this code are returned. */
    nosology?: string | null;
    sort?: string | null;
    order?: string | null;
    page?: string | null;
    pageSize?: string | null;
};

export type AppointmentsQueryResult = {
    items: ExcelAppointmentListItem[];
    total: number;
    page: number;
    pageSize: number;
};

/** Merge TopFilters `doctor` and page/API `doctorId` into one org-scoped allowlist. */
function resolveDoctorIds(
    doctorId: string | null | undefined,
    doctor?: string | null | undefined
): string[] {
    return Array.from(new Set([...parseListParam(doctorId), ...parseListParam(doctor)]));
}

function compareVisits(
    left: ExcelVisit,
    right: ExcelVisit,
    sort: string,
    order: "asc" | "desc"
): number {
    const direction = order === "asc" ? 1 : -1;

    if (sort === "number") {
        const leftNum = Number(left.sourceId);
        const rightNum = Number(right.sourceId);
        if (Number.isFinite(leftNum) && Number.isFinite(rightNum)) {
            return (leftNum - rightNum) * direction;
        }
        return left.sourceId.localeCompare(right.sourceId) * direction;
    }

    const leftTime = toLocalDayTime(left.dateIso) ?? 0;
    const rightTime = toLocalDayTime(right.dateIso) ?? 0;
    if (leftTime !== rightTime) {
        return (leftTime - rightTime) * direction;
    }

    return left.sourceId.localeCompare(right.sourceId) * direction;
}

function mapVisitToAppointment(
    visit: ExcelVisit,
    mkbCodes: string[],
    employeePosition: string | null
): ExcelAppointmentListItem {
    return {
        id: visit.id,
        doctorId: visit.employeeId,
        date: visit.date,
        number: `№${visit.sourceId}`,
        diagnosisType: mkbCodes.map((mkbCode) => ({
            mkbCode,
            cr_id: `cr-${mkbCode}`,
        })),
        requiredServices: null,
        assignedRequired: null,
        assignedTotal: null,
        assignmentPercent: null,
        completionPercent: null,
        deviationPercent: null,
        revenue: formatMoney(visit.totalPrice),
        lostRevenue: null,
        visitType: visit.type,
        easyMed: null,
        insurance: null,
        employeePosition,
        organizationId: visit.organizationId,
        organizationKey: visit.organizationKey,
        missingMetricsHint: MISSING_DATA_HINT,
    };
}

export async function queryExcelAppointments(
    query: AppointmentsQuery
): Promise<AppointmentsQueryResult> {
    const dataset = await getExcelDataset();

    const from = query.dateFrom || query.from;
    const to = query.dateTo || query.to;
    const fromTime = toLocalDayTime(from);
    const toTime = toLocalDayTime(to);
    const doctorIds = new Set(resolveDoctorIds(query.doctorId, query.doctor));
    const organizationKeys = resolveOrganizationKeysFromBranch(query.branch);
    const nosologyCode = (query.nosology ?? "").trim();
    const sort = (query.sort || "date").toLowerCase();
    const order = (query.order || "desc").toLowerCase() === "asc" ? "asc" : "desc";

    const page = Math.max(1, Number(query.page) || 1);
    const fetchAll = String(query.pageSize ?? "").toLowerCase() === "all";
    const pageSize = fetchAll
        ? Number.POSITIVE_INFINITY
        : Math.min(200, Math.max(1, Number(query.pageSize) || 50));

    let visits = dataset.organizations.flatMap((org) => org.visits);

    if (organizationKeys) {
        const allowed = new Set(organizationKeys);
        visits = visits.filter((visit) => allowed.has(visit.organizationKey));
    }

    if (doctorIds.size > 0) {
        visits = visits.filter((visit) => doctorIds.has(visit.employeeId));
    }

    visits = visits.filter((visit) => {
        if (!matchesVisitType(visit.type, query.type)) {
            return false;
        }

        if (fromTime !== undefined || toTime !== undefined) {
            const visitTime = toLocalDayTime(visit.dateIso);
            if (visitTime === undefined) return false;
            if (fromTime !== undefined && visitTime < fromTime) return false;
            if (toTime !== undefined && visitTime > toTime) return false;
        }

        const employee = dataset.employeesById.get(visit.employeeId);
        if (!matchesSpecialty(employee?.position, query.specialty)) {
            return false;
        }

        if (nosologyCode) {
            const mkbRows = dataset.visitMkbByVisitId.get(visit.id) ?? [];
            const hasCode = mkbRows.some((row) => row.codeMkb.trim() === nosologyCode);
            if (!hasCode) {
                return false;
            }
        }

        return true;
    });

    visits.sort((left, right) => compareVisits(left, right, sort, order));

    const total = visits.length;
    const effectivePageSize = fetchAll ? total : (pageSize as number);
    const start = fetchAll ? 0 : (page - 1) * effectivePageSize;
    const pageVisits = fetchAll ? visits : visits.slice(start, start + effectivePageSize);

    const items = pageVisits.map((visit) => {
        const mkb = dataset.visitMkbByVisitId.get(visit.id) ?? [];
        const employee = dataset.employeesById.get(visit.employeeId);
        return mapVisitToAppointment(
            visit,
            mkb.map((item) => item.codeMkb),
            employee?.position ?? null
        );
    });

    return {
        items,
        total,
        page: fetchAll ? 1 : page,
        pageSize: fetchAll ? total : effectivePageSize,
    };
}

function uniqueMkbCodes(codes: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const raw of codes) {
        const code = raw.trim().toUpperCase();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        result.push(code);
    }

    return result;
}

function mapVisitServicesToDetails(
    visitId: string,
    dataset: Awaited<ReturnType<typeof getExcelDataset>>
): ExcelAppointmentDetailItem[] {
    const visitServices = dataset.visitServicesByVisitId.get(visitId) ?? [];

    return visitServices.map((item, index) => {
        const service = dataset.servicesById.get(item.serviceId);
        const unitPrice = item.price ?? service?.price ?? null;
        const linePrice =
            item.totalPrice != null
                ? item.totalPrice
                : unitPrice != null && item.qty != null
                  ? unitPrice * item.qty
                  : unitPrice;
        const originalName = service?.name || "";
        const normalizedName = service?.normalizedName || "";
        const newName = service?.newName || "";
        const displayName =
            service?.displayName ||
            newName ||
            normalizedName ||
            originalName ||
            `Услуга ${item.serviceSourceId}`;

        return {
            id: `${visitId}-${item.serviceSourceId}-${index}`,
            serviceId: item.serviceId,
            code: service?.code || item.serviceSourceId,
            name: displayName,
            originalName,
            normalizedName,
            newName,
            // visit-service does not confirm assignment or completion status
            assigned: null,
            reasonNotAssigned: MISSING_DATA_LABEL,
            price: formatMoney(linePrice),
            completed: null,
            isClinicalRecommendation: null,
            isRequiredByClinicalRecommendation: null,
            missingMetricsHint: MISSING_DATA_HINT,
        };
    });
}

export async function getExcelAppointmentById(
    appointmentId: string
): Promise<ExcelAppointmentDetailItem[]> {
    const dataset = await getExcelDataset();

    if (!dataset.visitsById.has(appointmentId)) {
        return [];
    }

    return mapVisitServicesToDetails(appointmentId, dataset);
}

export async function getExcelAppointmentDetailsPayload(
    appointmentId: string
): Promise<ExcelAppointmentDetailsPayload | null> {
    const dataset = await getExcelDataset();
    const visit = dataset.visitsById.get(appointmentId);

    if (!visit) {
        return null;
    }

    const mkbRows = dataset.visitMkbByVisitId.get(visit.id) ?? [];

    return {
        services: mapVisitServicesToDetails(appointmentId, dataset),
        mkbCodes: uniqueMkbCodes(mkbRows.map((item) => item.codeMkb)),
        visitType: visit.type || null,
        doctorId: visit.employeeId,
        visitDate: visit.date,
        visitNumber: `№${visit.sourceId}`,
        clinicalRecommendationIds: null,
        source: "excel",
    };
}

export async function getExcelVisitSummary(appointmentId: string) {
    const dataset = await getExcelDataset();
    const visit = dataset.visitsById.get(appointmentId);

    if (!visit) {
        return null;
    }

    const mkb = dataset.visitMkbByVisitId.get(visit.id) ?? [];
    const employee = dataset.employeesById.get(visit.employeeId);

    return {
        id: visit.id,
        doctorId: visit.employeeId,
        date: visit.date,
        number: `№${visit.sourceId}`,
        diagnosisType: mkb.map((item) => ({
            mkbCode: item.codeMkb,
            cr_id: `cr-${item.codeMkb}`,
        })),
        employeePosition: employee?.position ?? null,
        organizationId: visit.organizationId,
        organizationKey: visit.organizationKey,
        visitType: visit.type,
        revenue: formatMoney(visit.totalPrice),
    };
}

export async function getExcelAppointmentDetailsMap(
    visitIds?: string[]
): Promise<Record<string, ExcelAppointmentDetailItem[]>> {
    const dataset = await getExcelDataset();
    const ids = visitIds ?? Array.from(dataset.visitServicesByVisitId.keys());
    const result: Record<string, ExcelAppointmentDetailItem[]> = {};

    for (const visitId of ids) {
        result[visitId] = mapVisitServicesToDetails(visitId, dataset);
    }

    return result;
}

export async function findExcelEmployee(doctorId: string) {
    const dataset = await getExcelDataset();
    return dataset.employeesById.get(doctorId) ?? null;
}
