import { getExcelDataset } from "@/lib/excelDataset/cache";
import { formatMoney } from "@/lib/excelDataset/format";
import { selectAnalyticalVisits } from "@/lib/analytics/filters";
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
        if (!code) continue;
        const normalized = code.toUpperCase();
        if (seen.has(normalized)) continue;
        seen.add(normalized);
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

/**
 * Excel-backed AnalyticalVisitSource.
 * Selection uses the shared analytics/filters module — not page-specific logic.
 */
export function createExcelAnalyticalVisitSource(): AnalyticalVisitSource {
    return {
        async getFingerprint() {
            const dataset = await getExcelDataset();
            return buildExcelFingerprint(dataset);
        },

        async getVisits(filter: AnalyticalNosologyFilter = {}) {
            const { visits } = await loadAllAnalyticalVisits();
            return selectAnalyticalVisits(visits, filter).visits;
        },
    };
}
