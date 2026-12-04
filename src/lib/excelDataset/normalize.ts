import {
    ORGANIZATION_META,
    type ExcelEmployee,
    type ExcelOrganizationDataset,
    type ExcelService,
    type ExcelVisit,
    type ExcelVisitMkb,
    type ExcelVisitService,
    type OrganizationKey,
} from "@/lib/excelDataset/types";

function asString(value: unknown): string {
    if (value == null) return "";
    return String(value).trim();
}

function asNumber(value: unknown): number | null {
    if (value == null || value === "") return null;
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }

    const normalized = String(value).replace(/\s/g, "").replace(",", ".");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
}

function toDateIso(value: unknown): string {
    const raw = asString(value);
    if (!raw) return "";

    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
        return raw.slice(0, 10);
    }

    if (/^\d{2}\.\d{2}\.\d{4}/.test(raw)) {
        const [day, month, year] = raw.slice(0, 10).split(".");
        return `${year}-${month}-${day}`;
    }

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
        return "";
    }

    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const day = String(parsed.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function toDisplayDate(dateIso: string, fallback: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
        return fallback;
    }

    const [year, month, day] = dateIso.split("-");
    return `${day}.${month}.${year}`;
}

function makeScopedId(organizationId: string, sourceId: string): string {
    return `${organizationId}:${sourceId}`;
}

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

export function normalizeOrganizationSheetData(
    organizationKey: OrganizationKey,
    sheets: {
        employee: Record<string, unknown>[];
        service: Record<string, unknown>[];
        visit: Record<string, unknown>[];
        visitService: Record<string, unknown>[];
        visitMkb: Record<string, unknown>[];
    }
): ExcelOrganizationDataset {
    const meta = ORGANIZATION_META[organizationKey];
    const organizationId = meta.organizationId;

    const employees: ExcelEmployee[] = sheets.employee
        .map((row) => {
            const sourceId = asString(row.id);
            if (!sourceId) return null;

            return {
                organizationKey,
                organizationId,
                sourceId,
                id: makeScopedId(organizationId, sourceId),
                position: asString(row.position) || "Специальность не указана",
            };
        })
        .filter((item): item is ExcelEmployee => item != null);

    const services: ExcelService[] = sheets.service
        .map((row) => {
            const sourceId = asString(row.id);
            if (!sourceId) return null;

            const name = asString(row.name);
            const normalizedName = asString(row["нормализация"]);
            const newName = asString(row.new_name);
            const displayName =
                newName || normalizedName || name || `Услуга ${sourceId}`;
            const code = asString(row.code);

            return {
                organizationKey,
                organizationId,
                sourceId,
                id: makeScopedId(organizationId, sourceId),
                name,
                normalizedName,
                newName,
                code,
                displayName,
                price: asNumber(row.price),
            };
        })
        .filter((item): item is ExcelService => item != null);

    const visits: ExcelVisit[] = sheets.visit
        .map((row) => {
            const sourceId = asString(row.id);
            const employeeSourceId = asString(row.employeeID);
            if (!sourceId || !employeeSourceId) return null;

            const dateIso = toDateIso(row.date);
            const rawDate = asString(row.date);

            return {
                organizationKey,
                organizationId,
                sourceId,
                id: makeScopedId(organizationId, sourceId),
                date: toDisplayDate(dateIso, rawDate),
                dateIso,
                employeeSourceId,
                employeeId: makeScopedId(organizationId, employeeSourceId),
                totalPrice: asNumber(row.totalPrice),
                type: asString(row.type) || "unknown",
            };
        })
        .filter((item): item is ExcelVisit => item != null);

    const visitServices: ExcelVisitService[] = sheets.visitService
        .map((row) => {
            const visitSourceId = asString(row.visitID);
            const serviceSourceId = asString(row.serviceID);
            if (!visitSourceId || !serviceSourceId) return null;

            return {
                organizationKey,
                organizationId,
                visitSourceId,
                visitId: makeScopedId(organizationId, visitSourceId),
                serviceSourceId,
                serviceId: makeScopedId(organizationId, serviceSourceId),
                price: asNumber(row.price),
                qty: asNumber(row.qty),
                totalPrice: asNumber(row.totalPrice),
                discount: asNumber(row.discount),
            };
        })
        .filter((item): item is ExcelVisitService => item != null);

    const visitMkb: ExcelVisitMkb[] = sheets.visitMkb
        .map((row) => {
            const visitSourceId = asString(row.id);
            const codeMkb = asString(row.codeMkb);
            if (!visitSourceId || !codeMkb) return null;

            return {
                organizationKey,
                organizationId,
                visitSourceId,
                visitId: makeScopedId(organizationId, visitSourceId),
                codeMkb,
                nameMkb: asString(row.nameMkb),
            };
        })
        .filter((item): item is ExcelVisitMkb => item != null);

    const employeesById = new Map(employees.map((item) => [item.id, item]));
    const servicesById = new Map(services.map((item) => [item.id, item]));
    const visitsById = new Map(visits.map((item) => [item.id, item]));
    const visitServicesByVisitId = groupBy(visitServices, (item) => item.visitId);
    const visitMkbByVisitId = groupBy(visitMkb, (item) => item.visitId);

    return {
        organizationKey,
        organizationId,
        fileName: meta.fileName,
        employees,
        services,
        visits,
        visitServices,
        visitMkb,
        employeesById,
        servicesById,
        visitsById,
        visitServicesByVisitId,
        visitMkbByVisitId,
    };
}
