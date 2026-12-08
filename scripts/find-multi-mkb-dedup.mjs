/**
 * Find multi-MKB visits where sum(per-MKB OUKR) != visit-level OUKR (dedup).
 * Uses Stage 3.1 KR snapshot. Period: 2026-10-01..2026-10-31.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { processVisitMkb } from "../src/lib/analytics/process/processVisitMkb.js";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import { projectAppointmentTable } from "../src/lib/analytics/process/projectAppointmentTable.js";
import { normalizeMkbCode } from "../src/lib/clinicalRecommendations/normalizeText.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const snapshot = JSON.parse(
    fs.readFileSync(path.join(root, "tmp", "stage31-kr-snapshot.json"), "utf8")
);

function asString(value) {
    return value == null ? "" : String(value).trim();
}
function scoped(organizationId, sourceId) {
    return `${organizationId}:${sourceId}`;
}
function toDateIso(value) {
    const raw = asString(value);
    if (!raw) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    if (/^\d{2}\.\d{2}\.\d{4}/.test(raw)) {
        const [day, month, year] = raw.slice(0, 10).split(".");
        return `${year}-${month}-${day}`;
    }
    return null;
}
function readSheet(workbook, name) {
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], { defVal: null });
}
function loadOrg(fileName, organizationId) {
    const workbook = XLSX.read(
        fs.readFileSync(path.join(root, "data", "clinic-import", fileName)),
        { type: "buffer", cellDates: false }
    );
    return {
        organizationId,
        visits: readSheet(workbook, "visit"),
        visitMkb: readSheet(workbook, "visit-mkb"),
        visitService: readSheet(workbook, "visit-service"),
        service: readSheet(workbook, "service"),
        employee: readSheet(workbook, "employee"),
    };
}

function buildMultiVisits() {
    const visits = [];
    for (const org of [
        loadOrg("organization1.xlsx", "org1"),
        loadOrg("organization2.xlsx", "org2"),
    ]) {
        const employees = new Map();
        for (const row of org.employee) {
            const sourceId = asString(row.id);
            if (sourceId) employees.set(sourceId, { position: asString(row.position) });
        }
        const services = new Map();
        for (const row of org.service) {
            const sourceId = asString(row.id);
            if (!sourceId) continue;
            services.set(sourceId, {
                id: scoped(org.organizationId, sourceId),
                code: asString(row.code),
                name: asString(row.name),
                normalizedName: asString(row.normalizedName || row.name).toLowerCase(),
                newName: asString(row.newName),
                displayName: asString(row.displayName || row.newName || row.name),
                price: row.price != null ? Number(row.price) : null,
            });
        }
        const mkbByVisit = new Map();
        for (const row of org.visitMkb) {
            const visitSourceId = asString(row.id);
            const code = asString(row.codeMkb);
            if (!visitSourceId || !code) continue;
            if (!mkbByVisit.has(visitSourceId)) mkbByVisit.set(visitSourceId, []);
            const list = mkbByVisit.get(visitSourceId);
            if (!list.some((item) => item.toUpperCase() === code.toUpperCase())) list.push(code);
        }
        const servicesByVisit = new Map();
        for (const row of org.visitService) {
            const visitSourceId = asString(row.visitID || row.visitId || row.id);
            const serviceSourceId = asString(row.serviceID || row.serviceId);
            if (!visitSourceId || !serviceSourceId) continue;
            if (!servicesByVisit.has(visitSourceId)) servicesByVisit.set(visitSourceId, []);
            servicesByVisit.get(visitSourceId).push({
                serviceSourceId,
                price: row.price != null ? Number(row.price) : null,
                totalPrice: row.totalPrice != null ? Number(row.totalPrice) : null,
                qty: row.qty != null ? Number(row.qty) : null,
            });
        }
        for (const row of org.visits) {
            const sourceId = asString(row.id);
            const employeeSourceId = asString(row.employeeID);
            if (!sourceId || !employeeSourceId) continue;
            const mkbCodes = mkbByVisit.get(sourceId) ?? [];
            if (mkbCodes.length < 2) continue;
            const dateIso = toDateIso(row.date);
            if (!dateIso || dateIso < "2026-10-01" || dateIso > "2026-10-31") continue;
            const visitId = scoped(org.organizationId, sourceId);
            const rawServices = servicesByVisit.get(sourceId) ?? [];
            const visitServices = rawServices.map((item, index) => {
                const service = services.get(item.serviceSourceId);
                const unitPrice = item.price ?? service?.price ?? null;
                const linePrice =
                    item.totalPrice != null
                        ? item.totalPrice
                        : unitPrice != null && item.qty != null
                          ? unitPrice * item.qty
                          : unitPrice;
                return {
                    id: `${visitId}-${item.serviceSourceId}-${index}`,
                    serviceId: service?.id || scoped(org.organizationId, item.serviceSourceId),
                    code: service?.code || item.serviceSourceId,
                    name: service?.displayName || service?.name || item.serviceSourceId,
                    originalName: service?.name || "",
                    normalizedName: service?.normalizedName || "",
                    newName: service?.newName || "",
                    price: linePrice == null ? null : String(linePrice),
                };
            });
            visits.push({
                id: visitId,
                visitType: asString(row.type) || null,
                dateIso,
                employeeId: scoped(org.organizationId, employeeSourceId),
                specialty: employees.get(employeeSourceId)?.position ?? null,
                mkbCodes,
                services: visitServices,
            });
        }
    }
    return visits;
}

function resolveKr(mkbCode) {
    const code = normalizeMkbCode(mkbCode) || mkbCode;
    const record = snapshot[code];
    if (!record) return { status: "pending", candidates: [] };
    if (record.status === "ok") {
        return { status: "ok", candidates: record.recommendations ?? [] };
    }
    if (record.status === "empty") return { status: "empty", candidates: [] };
    return { status: "error", candidates: [], error: record.error };
}

const visits = buildMultiVisits();
const samples = [];
for (const visit of visits) {
    const diagnoses = [];
    const krByMkb = {};
    let sum = 0;
    let allOk = true;
    for (const display of visit.mkbCodes) {
        const mkb = normalizeMkbCode(display) || display;
        const kr = resolveKr(mkb);
        krByMkb[mkb] = kr;
        const processed = processVisitMkb({
            visitId: visit.id,
            mkbCode: display,
            visitType: visit.visitType,
            visitServices: visit.services,
            krStatus: kr.status,
            candidates: kr.candidates,
            krError: kr.error,
        });
        diagnoses.push(processed);
        if (processed.status !== "ok") allOk = false;
        else sum += processed.oukr ?? 0;
    }
    if (!allOk) continue;
    const processedVisit = processVisit({ visit, diagnoses, krByMkb });
    if (
        processedVisit.status === "ok" &&
        processedVisit.oukr != null &&
        sum !== processedVisit.oukr
    ) {
        const table = projectAppointmentTable(processedVisit);
        samples.push({
            visitId: visit.id,
            mkbCodes: visit.mkbCodes,
            perMkb: diagnoses.map((item) => ({
                mkbCode: item.mkbCode,
                oukr: item.oukr,
                matchedRequired: item.matchedRequired,
                percent: item.appointmentOukrPercent,
                recommendationId: item.recommendationId,
            })),
            visitLevel: {
                oukr: processedVisit.oukr,
                matchedRequired: processedVisit.matchedRequired,
                percent: processedVisit.appointmentOukrPercent,
            },
            sumPerMkbOukr: sum,
            detailsRequiredRows: (table.rows ?? []).filter(
                (row) => row.section === "required-diagnostics"
            ).length,
            detailsMatchedRequiredRows: (table.rows ?? []).filter(
                (row) => row.section === "required-diagnostics" && row.matchedVisitServiceId
            ).length,
        });
        if (samples.length >= 8) break;
    }
}

const out = {
    multiMkbVisitsInPeriod: visits.length,
    dedupSamplesFound: samples.length,
    samples,
};
fs.writeFileSync(
    path.join(root, "tmp", "stage4-multi-mkb-dedup.json"),
    JSON.stringify(out, null, 2)
);
console.log(JSON.stringify(out, null, 2));
