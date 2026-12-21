/**
 * Stage 3 control recount for «Назначено сверх КР».
 *
 * Uses current matching, KR selection, and stage-2 assignment rules.
 * Does not change application code. Writes tmp/stage3-assigned-beyond-kr.json
 *
 * Usage:
 *   node scripts/stage3-assigned-beyond-kr.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import { projectAppointmentTable } from "../src/lib/analytics/process/projectAppointmentTable.js";
import { normalizeUpstreamRecommendations } from "../src/lib/clinicalRecommendations/normalizeUpstream.js";
import { normalizeMkbCode } from "../src/lib/clinicalRecommendations/normalizeText.js";
import { resolveExcelServiceCode } from "../src/lib/excelDataset/resolveExcelServiceCode.js";
import { isTechnicalAssignmentLine } from "../src/lib/analytics/formulas/countRegisteredAssignments.js";
import { METRIC_ASSIGNED_BEYOND_KR } from "../src/lib/analytics/metrics/definitions/assignedBeyondKr.js";
import { METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY } from "../src/lib/analytics/metrics/definitions/oukr.js";
import {
    METRIC_ASSIGNED_TOTAL,
    METRIC_AVG_ASSIGNMENTS_PER_VISIT,
    METRIC_VISITS_WITHOUT_ASSIGNMENTS,
} from "../src/lib/analytics/metrics/definitions/assignments.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../src/lib/analytics/service/aggregateBy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outPath = path.join(root, "tmp", "stage3-assigned-beyond-kr.json");
const krSnapshotPath = path.join(root, "tmp", "stage3-kr-snapshot.json");
const envPath = path.join(root, ".env.local");
const KR_CONCURRENCY = 6;
const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };

function loadEnvLocal() {
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        let value = trimmed.slice(eq + 1).trim();
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }
        if (!(key in process.env)) process.env[key] = value;
    }
}

function asString(value) {
    return value == null ? "" : String(value).trim();
}

function readSheet(workbook, name) {
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], { defVal: null });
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

function formatMoney(value) {
    if (value == null || !Number.isFinite(Number(value))) return null;
    return String(Number(value));
}

function loadOrg(fileName, organizationKey, organizationId) {
    const filePath = path.join(root, "data", "clinic-import", fileName);
    const workbook = XLSX.read(fs.readFileSync(filePath), { type: "buffer", cellDates: false });
    return {
        organizationKey,
        organizationId,
        visits: readSheet(workbook, "visit"),
        visitMkb: readSheet(workbook, "visit-mkb"),
        visitService: readSheet(workbook, "visit-service"),
        service: readSheet(workbook, "service"),
        employee: readSheet(workbook, "employee"),
    };
}

function inPeriod(dateIso, period) {
    if (!period) return true;
    if (!dateIso) return false;
    return dateIso >= period.from && dateIso <= period.to;
}

function buildAnalyticalVisits() {
    const orgs = [
        loadOrg("organization1.xlsx", "organization1", "org1"),
        loadOrg("organization2.xlsx", "organization2", "org2"),
    ];
    /** @type {any[]} */
    const visits = [];
    let technicalExcluded = 0;

    for (const org of orgs) {
        const employeesBySource = new Map();
        for (const row of org.employee) {
            const sourceId = asString(row.id);
            if (!sourceId) continue;
            employeesBySource.set(sourceId, {
                id: scoped(org.organizationId, sourceId),
                position: asString(row.position) || "Специальность не указана",
            });
        }

        const servicesBySource = new Map();
        for (const row of org.service) {
            const sourceId = asString(row.id);
            if (!sourceId) continue;
            servicesBySource.set(sourceId, {
                id: scoped(org.organizationId, sourceId),
                code: asString(row.code),
                name: asString(row.name),
                normalizedName: asString(row.normalizedName || row.name).toLowerCase(),
                newName: asString(row.newName),
                displayName: asString(row.displayName || row.newName || row.name),
                price: row.price != null ? Number(row.price) : null,
            });
        }

        const mkbByVisitSource = new Map();
        for (const row of org.visitMkb) {
            const visitSourceId = asString(row.id);
            const code = asString(row.codeMkb);
            if (!visitSourceId || !code) continue;
            if (!mkbByVisitSource.has(visitSourceId)) mkbByVisitSource.set(visitSourceId, []);
            const list = mkbByVisitSource.get(visitSourceId);
            const normalized = code.toUpperCase();
            if (!list.some((item) => item.toUpperCase() === normalized)) list.push(code);
        }

        const servicesByVisitSource = new Map();
        for (const row of org.visitService) {
            const visitSourceId = asString(row.visitID || row.visitId || row.id);
            const serviceSourceId = asString(row.serviceID ?? row.serviceId);
            if (!visitSourceId || !serviceSourceId) continue;
            if (!servicesByVisitSource.has(visitSourceId)) servicesByVisitSource.set(visitSourceId, []);
            servicesByVisitSource.get(visitSourceId).push({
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
            const mkbCodes = mkbByVisitSource.get(sourceId) ?? [];
            if (mkbCodes.length === 0) continue;

            const visitId = scoped(org.organizationId, sourceId);
            const employee = employeesBySource.get(employeeSourceId);
            const rawServices = servicesByVisitSource.get(sourceId) ?? [];
            const services = [];
            rawServices.forEach((item, index) => {
                if (isTechnicalAssignmentLine(item)) {
                    technicalExcluded += 1;
                    return;
                }
                const service = servicesBySource.get(item.serviceSourceId);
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
                services.push({
                    id: `${visitId}-${item.serviceSourceId}-${index}`,
                    serviceId: service?.id || scoped(org.organizationId, item.serviceSourceId),
                    code: resolveExcelServiceCode(service?.code),
                    name: displayName,
                    originalName,
                    normalizedName,
                    newName,
                    price: formatMoney(linePrice),
                    qty: item.qty ?? null,
                    serviceSourceId: item.serviceSourceId,
                });
            });

            visits.push({
                id: visitId,
                visitType: asString(row.type) || null,
                dateIso: toDateIso(row.date),
                employeeId: scoped(org.organizationId, employeeSourceId),
                organizationKey: org.organizationKey,
                specialty: employee?.position ?? null,
                mkbCodes,
                services,
            });
        }
    }

    return { visits, technicalExcluded };
}

async function fetchKr(code, credentials) {
    const url = new URL("https://easymed.pro/php/API/get-mkb.php");
    url.searchParams.set("code", code);
    url.searchParams.set("username", credentials.username);
    url.searchParams.set("password", credentials.password);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            return { status: "error", mkbCode: code, error: `HTTP ${response.status}` };
        }
        const json = await response.json();
        const recommendations = normalizeUpstreamRecommendations(json, code);
        if (!recommendations?.length) {
            return { status: "empty", mkbCode: code, recommendations: [] };
        }
        return { status: "ok", mkbCode: code, recommendations };
    } catch (error) {
        return {
            status: "error",
            mkbCode: code,
            error: error instanceof Error ? error.message : "fetch failed",
        };
    } finally {
        clearTimeout(timer);
    }
}

async function ensureKrSnapshot(mkbCodes) {
    /** @type {Record<string, any>} */
    let snapshot = {};
    if (fs.existsSync(krSnapshotPath)) {
        snapshot = JSON.parse(fs.readFileSync(krSnapshotPath, "utf8"));
    }
    const missing = mkbCodes.filter((code) => !snapshot[code] || snapshot[code].status === "error");
    if (missing.length === 0) {
        return { snapshot, fetched: 0 };
    }

    loadEnvLocal();
    const username = process.env.EASYMED_API_USERNAME?.trim();
    const password = process.env.EASYMED_API_PASSWORD?.trim();
    if (!username || !password) {
        throw new Error("Missing EASYMED_API credentials");
    }

    console.log(`[stage3] Fetching KR for ${missing.length} codes...`);
    let fetched = 0;
    let index = 0;
    async function worker() {
        while (index < missing.length) {
            const current = index;
            index += 1;
            const code = missing[current];
            snapshot[code] = await fetchKr(code, { username, password });
            fetched += 1;
            if (fetched % 25 === 0 || fetched === missing.length) {
                console.log(`[stage3] KR ${fetched}/${missing.length}`);
                fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
                fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
            }
        }
    }
    await Promise.all(Array.from({ length: KR_CONCURRENCY }, () => worker()));
    fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
    fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
    return { snapshot, fetched };
}

function resolveKr(snapshot, mkbCode) {
    const code = normalizeMkbCode(mkbCode) || mkbCode;
    const record = snapshot[code] ?? snapshot[mkbCode];
    if (!record) return { status: "pending", candidates: [], error: null };
    if (record.status === "error") {
        return { status: "error", candidates: [], error: record.error ?? "KR error" };
    }
    if (record.status === "empty" || !record.recommendations?.length) {
        return { status: "empty", candidates: [], error: null };
    }
    return { status: "ok", candidates: record.recommendations, error: null };
}

function summarize(visits, processedById, period) {
    const selected = visits.filter((visit) => inPeriod(visit.dateIso, period));
    const stats = {
        visits: selected.length,
        statusOk: 0,
        statusPartial: 0,
        statusMissingKr: 0,
        statusError: 0,
        statusPending: 0,
        okWithBeyondKr: 0,
        unmatchedRecordsOk: 0,
        assignedTotalOk: 0,
        assignedTotalAll: 0,
        visitsWithoutAssignments: 0,
        beyondExceedsAssigned: 0,
        beyondVsDetailsMismatch: 0,
        perMkbUnmatchedOk: 0,
        visitMkbOk: 0,
        oukrSumOk: 0,
        assignabilitySamples: 0,
        assignabilitySum: 0,
    };

    for (const visit of selected) {
        const processed = processedById.get(visit.id);
        stats.assignedTotalAll += visit.services.length;
        if (visit.services.length === 0) stats.visitsWithoutAssignments += 1;
        if (!processed) {
            stats.statusPending += 1;
            continue;
        }
        if (processed.status === "ok") stats.statusOk += 1;
        else if (processed.status === "partial") stats.statusPartial += 1;
        else if (processed.status === "missing-kr") stats.statusMissingKr += 1;
        else if (processed.status === "error") stats.statusError += 1;
        else stats.statusPending += 1;

        if (processed.status !== "ok") continue;

        const beyond = processed.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0;
        stats.assignedTotalOk += visit.services.length;
        stats.unmatchedRecordsOk += beyond;
        if (beyond > 0) stats.okWithBeyondKr += 1;
        if (beyond > visit.services.length) stats.beyondExceedsAssigned += 1;
        if (typeof processed.oukr === "number") stats.oukrSumOk += processed.oukr;
        if (typeof processed.appointmentOukrPercent === "number") {
            stats.assignabilitySamples += 1;
            stats.assignabilitySum += processed.appointmentOukrPercent;
        }

        const details = projectAppointmentTable({
            measures: processed.measures,
            unmatchedVisitServices: processed.unmatchedVisitServices,
        });
        const beyondRows = details.rows.filter((row) => row.section === "beyond-kr").length;
        if (beyondRows !== beyond) stats.beyondVsDetailsMismatch += 1;

        for (const diagnosis of processed.diagnoses) {
            if (diagnosis.status !== "ok") continue;
            stats.visitMkbOk += 1;
            stats.perMkbUnmatchedOk += diagnosis.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0;
        }
    }

    return stats;
}

function exampleFor(processedById, visitId) {
    const processed = processedById.get(visitId);
    if (!processed) return { visitId, found: false };
    return {
        visitId,
        found: true,
        status: processed.status,
        mkbCodes: processed.source.mkbCodes,
        assignedTotal: processed.source.services.length,
        visitBeyondKr: processed.metrics[METRIC_ASSIGNED_BEYOND_KR],
        diagnoses: processed.diagnoses.map((item) => ({
            mkbCode: item.mkbCode,
            status: item.status,
            beyondKr: item.metrics[METRIC_ASSIGNED_BEYOND_KR],
            unmatched: (item.unmatchedVisitServices ?? []).map((service) => service.name),
        })),
        unmatchedVisit: (processed.unmatchedVisitServices ?? []).map((service) => service.name),
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
    };
}

function aggregateCheck(visits, processedById, period) {
    const selected = visits.filter((visit) => inPeriod(visit.dateIso, period));
    const visitUnits = buildAggregateUnits(selected, {
        grain: "visit",
        lookupVisitMkb: () => null,
        lookupVisit: (visitId) => processedById.get(visitId) ?? null,
    });
    const mkbUnits = buildAggregateUnits(selected, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) => {
            const processed = processedById.get(visitId);
            const normalized = normalizeMkbCode(mkbCode) || mkbCode;
            return (
                processed?.diagnoses.find(
                    (item) => (normalizeMkbCode(item.mkbCode) || item.mkbCode) === normalized
                ) ?? null
            );
        },
        lookupVisit: (visitId) => processedById.get(visitId) ?? null,
    });

    const doctorRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_ASSIGNED_BEYOND_KR, METRIC_ASSIGNED_TOTAL],
    });
    const specialtyRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "specialty",
        metrics: [METRIC_ASSIGNED_BEYOND_KR, METRIC_ASSIGNED_TOTAL],
    });
    const nosologyRows = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "nosology",
        metrics: [METRIC_ASSIGNED_BEYOND_KR, METRIC_ASSIGNED_TOTAL],
    });
    const doctorWithin = aggregateAnalyticalUnits(mkbUnits, {
        groupBy: "doctor-within-nosology",
        metrics: [METRIC_ASSIGNED_BEYOND_KR, METRIC_ASSIGNED_TOTAL],
    });
    const visitRows = aggregateAnalyticalUnits(visitUnits, {
        groupBy: "visit",
        metrics: [METRIC_ASSIGNED_BEYOND_KR, METRIC_ASSIGNED_TOTAL],
    });

    const sumMetric = (rows, id) =>
        rows.reduce((total, row) => total + (row.metrics[id] ?? 0), 0);

    const visitBeyond = sumMetric(visitRows, METRIC_ASSIGNED_BEYOND_KR);
    const doctorBeyond = sumMetric(doctorRows, METRIC_ASSIGNED_BEYOND_KR);
    const specialtyBeyond = sumMetric(specialtyRows, METRIC_ASSIGNED_BEYOND_KR);
    const nosologyBeyond = sumMetric(nosologyRows, METRIC_ASSIGNED_BEYOND_KR);
    const doctorWithinBeyond = sumMetric(doctorWithin, METRIC_ASSIGNED_BEYOND_KR);

    let doctorExceeds = 0;
    for (const row of doctorRows) {
        const beyond = row.metrics[METRIC_ASSIGNED_BEYOND_KR];
        const assigned = row.metrics[METRIC_ASSIGNED_TOTAL];
        if (beyond != null && assigned != null && beyond > assigned) doctorExceeds += 1;
    }

    return {
        visitLevelBeyondKr: visitBeyond,
        doctorBeyondKr: doctorBeyond,
        specialtyBeyondKr: specialtyBeyond,
        nosologyBeyondKr: nosologyBeyond,
        doctorWithinNosologyBeyondKr: doctorWithinBeyond,
        doctorsEqualVisits: doctorBeyond === visitBeyond,
        specialtiesEqualVisits: specialtyBeyond === visitBeyond,
        nosologyEqualsDoctorWithin: nosologyBeyond === doctorWithinBeyond,
        nosologyGreaterOrEqualVisit: nosologyBeyond >= visitBeyond,
        doctorBeyondExceedsAssigned: doctorExceeds,
        assignedTotalDoctors: sumMetric(doctorRows, METRIC_ASSIGNED_TOTAL),
        assignedTotalNosology: sumMetric(nosologyRows, METRIC_ASSIGNED_TOTAL),
        oukrVisit: sumMetric(
            aggregateAnalyticalUnits(visitUnits, {
                groupBy: "none",
                metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY, METRIC_AVG_ASSIGNMENTS_PER_VISIT, METRIC_VISITS_WITHOUT_ASSIGNMENTS],
            }),
            METRIC_OUKR
        ),
    };
}

async function main() {
    const { visits, technicalExcluded } = buildAnalyticalVisits();
    const mkbCodes = Array.from(
        new Set(
            visits.flatMap((visit) =>
                visit.mkbCodes.map((code) => normalizeMkbCode(code) || code)
            )
        )
    ).sort();

    const { snapshot, fetched } = await ensureKrSnapshot(mkbCodes);
    /** @type {Map<string, any>} */
    const processedById = new Map();

    for (const visit of visits) {
        const krByMkb = {};
        for (const raw of visit.mkbCodes) {
            const code = normalizeMkbCode(raw) || raw;
            krByMkb[code] = resolveKr(snapshot, code);
            krByMkb[raw] = krByMkb[code];
        }
        processedById.set(visit.id, processVisit({ visit, krByMkb }));
    }

    const full = summarize(visits, processedById, null);
    const october = summarize(visits, processedById, OCTOBER);

    const multiMkb = visits.find((visit) => {
        const processed = processedById.get(visit.id);
        return (
            processed?.status === "ok" &&
            (visit.mkbCodes?.length ?? 0) > 1 &&
            (processed.metrics[METRIC_ASSIGNED_BEYOND_KR] ?? 0) >= 0
        );
    });

    const report = {
        generatedAt: new Date().toISOString(),
        rules: {
            unit: "visit-service line",
            qtyMultiplier: false,
            technicalExcluded: "serviceID=0 and qty=0",
            krCategories: "all selected KR measures",
            visitLevel: "unmatched against any selected KR of the visit",
            missingOrPartial: "null, excluded from aggregates",
        },
        dataset: {
            analyticalVisits: visits.length,
            uniqueMkb: mkbCodes.length,
            technicalExcluded,
            krFetched: fetched,
        },
        previousResearch: {
            full: { okVisits: 13389, okWithBeyondKr: 11910, unmatchedRecords: 15451 },
            october: { okVisits: 1965, okWithBeyondKr: 1745, unmatchedRecords: 2226 },
        },
        fullPeriod: full,
        october,
        aggregation: {
            full: aggregateCheck(visits, processedById, null),
            october: aggregateCheck(visits, processedById, OCTOBER),
        },
        examples: {
            org1_211111: exampleFor(processedById, "org1:211111"),
            org1_212733: exampleFor(processedById, "org1:212733"),
            org2_870422: exampleFor(processedById, "org2:870422"),
            org1_246445: exampleFor(processedById, "org1:246445"),
            multiMkb: multiMkb ? exampleFor(processedById, multiMkb.id) : null,
            emptyAssignments: exampleFor(
                processedById,
                visits.find((visit) => visit.services.length === 0)?.id
            ),
            missingKr: exampleFor(
                processedById,
                visits.find((visit) => processedById.get(visit.id)?.status === "missing-kr")?.id
            ),
            partial: exampleFor(
                processedById,
                visits.find((visit) => processedById.get(visit.id)?.status === "partial")?.id
            ),
        },
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify({
        fullPeriod: full,
        october,
        aggregation: report.aggregation,
        examples: {
            org1_211111: report.examples.org1_211111,
            org1_246445: report.examples.org1_246445,
        },
    }, null, 2));
    console.log(`[stage3] Wrote ${outPath}`);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
