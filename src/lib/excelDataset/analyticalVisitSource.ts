import { getExcelDataset } from "@/lib/excelDataset/cache";
import { formatMoney, toLocalDayTime } from "@/lib/excelDataset/format";
import {
    matchesSpecialty,
    matchesVisitType,
    parseListParam,
    resolveOrganizationKeysFromBranch,
} from "@/lib/excelDataset/filterUtils";
import type {
    AnalyticalNosologyFilter,
    AnalyticalService,
    AnalyticalVisit,
    AnalyticalVisitSource,
} from "@/lib/analytics/types";
import type { ExcelDataset } from "@/lib/excelDataset/types";
import { getOrganizationExcelPath, parseAllowedOrganizations } from "@/lib/excelDataset/paths";
import { getDefaultAnalyticsCacheStore } from "@/lib/analytics/cache/memoryStore";
import fs from "fs";

const ANALYTICAL_VISITS_NAMESPACE = "analytical-visits:v1";
const ANALYTICAL_VISITS_KEY = "all";

function buildExcelFingerprint(dataset: ExcelDataset): string {
    const allowed = parseAllowedOrganizations();
    const filePart = allowed
        .map((key) => {
            const filePath = getOrganizationExcelPath(key);
            try {
                const stats = fs.statSync(filePath);
                return `${key}:${stats.mtimeMs}:${stats.size}`;
            } catch {
                return `${key}:missing`;
            }
        })
        .join("|");
    return `excel:${allowed.slice().sort().join(",")}:${filePart}:loadedAt:${dataset.loadedAt}`;
}

function mapVisitServices(
    visitId: string,
    dataset: ExcelDataset
): AnalyticalService[] {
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
            price: formatMoney(linePrice),
        };
    });
}

function uniqueMkbCodes(codes: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of codes) {
        const code = raw.trim();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        result.push(code);
    }
    return result;
}

async function loadAllAnalyticalVisits(): Promise<{
    fingerprint: string;
    visits: AnalyticalVisit[];
}> {
    const dataset = await getExcelDataset();
    const fingerprint = buildExcelFingerprint(dataset);
    const store = getDefaultAnalyticsCacheStore();
    const cached = store.get<{ fingerprint: string; visits: AnalyticalVisit[] }>(
        ANALYTICAL_VISITS_NAMESPACE,
        ANALYTICAL_VISITS_KEY
    );

    if (cached?.value && cached.value.fingerprint === fingerprint) {
        return cached.value;
    }

    const visits: AnalyticalVisit[] = [];

    for (const visit of dataset.organizations.flatMap((org) => org.visits)) {
        const mkbRows = dataset.visitMkbByVisitId.get(visit.id) ?? [];
        const mkbCodes = uniqueMkbCodes(mkbRows.map((row) => row.codeMkb));
        if (mkbCodes.length === 0) continue;

        const employee = dataset.employeesById.get(visit.employeeId);

        visits.push({
            id: visit.id,
            visitType: visit.type || null,
            dateIso: visit.dateIso || null,
            employeeId: visit.employeeId,
            organizationKey: visit.organizationKey,
            mkbCodes,
            services: mapVisitServices(visit.id, dataset),
            specialty: employee?.position ?? null,
        });
    }

    const payload = { fingerprint, visits };
    store.set(ANALYTICAL_VISITS_NAMESPACE, ANALYTICAL_VISITS_KEY, payload);
    return payload;
}

function applyAnalyticalFilters(
    visits: AnalyticalVisit[],
    filter: AnalyticalNosologyFilter
): AnalyticalVisit[] {
    const organizationKeys = resolveOrganizationKeysFromBranch(filter.branch);
    const doctorIds = new Set(parseListParam(filter.doctor));
    const from = filter.dateFrom || filter.from;
    const to = filter.dateTo || filter.to;
    const fromTime = toLocalDayTime(from);
    const toTime = toLocalDayTime(to);

    return visits.filter((visit) => {
        if (organizationKeys) {
            const allowed = new Set<string>(organizationKeys);
            if (!visit.organizationKey || !allowed.has(visit.organizationKey)) {
                return false;
            }
        }

        if (doctorIds.size > 0) {
            if (!visit.employeeId || !doctorIds.has(visit.employeeId)) {
                return false;
            }
        }

        if (!matchesVisitType(visit.visitType ?? "", filter.type)) {
            return false;
        }

        if (fromTime !== undefined || toTime !== undefined) {
            const visitTime = toLocalDayTime(visit.dateIso);
            if (visitTime === undefined) return false;
            if (fromTime !== undefined && visitTime < fromTime) return false;
            if (toTime !== undefined && visitTime > toTime) return false;
        }

        if (!matchesSpecialty(visit.specialty, filter.specialty)) {
            return false;
        }

        return true;
    });
}

/**
 * Excel-backed AnalyticalVisitSource.
 * Keeps OUKR / analytics engines free of Excel sheet details.
 */
export function createExcelAnalyticalVisitSource(): AnalyticalVisitSource {
    return {
        async getFingerprint() {
            const dataset = await getExcelDataset();
            return buildExcelFingerprint(dataset);
        },

        async getVisits(filter: AnalyticalNosologyFilter = {}) {
            const { visits } = await loadAllAnalyticalVisits();
            return applyAnalyticalFilters(visits, filter);
        },
    };
}
