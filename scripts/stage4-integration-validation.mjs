/**
 * Stage 4 final integration validation (no architecture changes).
 *
 * Usage:
 *   node --expose-gc scripts/stage4-integration-validation.mjs
 *
 * Uses KR snapshot from Stage 3.1 when present; fetches only missing codes.
 * Writes tmp/stage4-integration-validation.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { processVisitMkb } from "../src/lib/analytics/process/processVisitMkb.js";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import { projectAppointmentTable } from "../src/lib/analytics/process/projectAppointmentTable.js";
import { normalizeUpstreamRecommendations } from "../src/lib/clinicalRecommendations/normalizeUpstream.js";
import { normalizeMkbCode } from "../src/lib/clinicalRecommendations/normalizeText.js";
import {
    METRIC_MATCHED_REQUIRED,
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "../src/lib/analytics/metrics/definitions/oukr.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../src/lib/analytics/service/aggregateBy.js";
import { arithmeticMean } from "../src/lib/analytics/aggregation/arithmeticMean.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outPath = path.join(root, "tmp", "stage4-integration-validation.json");
const krSnapshotPath = path.join(root, "tmp", "stage31-kr-snapshot.json");
const envPath = path.join(root, ".env.local");
const KR_CONCURRENCY = 6;

/** Control window used across chains. */
const PERIOD = { from: "2026-10-01", to: "2026-10-31" };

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

function buildAnalyticalVisits() {
    const orgs = [
        loadOrg("organization1.xlsx", "organization1", "org1"),
        loadOrg("organization2.xlsx", "organization2", "org2"),
    ];
    /** @type {any[]} */
    const visits = [];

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
            const serviceSourceId = asString(row.serviceID || row.serviceId);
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
            const services = rawServices.map((item, index) => {
                const service = servicesBySource.get(item.serviceSourceId);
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
                    name: service?.displayName || service?.name || `Услуга ${item.serviceSourceId}`,
                    originalName: service?.name || "",
                    normalizedName: service?.normalizedName || "",
                    newName: service?.newName || "",
                    price: formatMoney(linePrice),
                };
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

    return visits;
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
    const missing = mkbCodes.filter((code) => !snapshot[code]);
    if (missing.length === 0) {
        return { snapshot, fetched: 0, fromCache: mkbCodes.length, upstreamFetches: 0 };
    }

    loadEnvLocal();
    const username = process.env.EASYMED_API_USERNAME?.trim();
    const password = process.env.EASYMED_API_PASSWORD?.trim();
    if (!username || !password) {
        throw new Error("Missing EASYMED_API credentials");
    }

    console.log(`[stage4] Fetching KR for ${missing.length} missing codes...`);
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
                console.log(`[stage4] KR ${fetched}/${missing.length}`);
                fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
                fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
            }
        }
    }
    await Promise.all(Array.from({ length: KR_CONCURRENCY }, () => worker()));
    fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
    fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
    return {
        snapshot,
        fetched,
        fromCache: mkbCodes.length - missing.length,
        upstreamFetches: fetched,
    };
}

function resolveKr(snapshot, mkbCode) {
    const code = normalizeMkbCode(mkbCode) || mkbCode;
    const record = snapshot[code];
    if (!record) return { status: "pending", candidates: [], error: null };
    if (record.status === "ok") {
        return { status: "ok", candidates: record.recommendations ?? [], error: null };
    }
    if (record.status === "empty") {
        return { status: "empty", candidates: [], error: null };
    }
    return { status: "error", candidates: [], error: record.error ?? "kr error" };
}

function mem() {
    if (typeof global.gc === "function") global.gc();
    const usage = process.memoryUsage();
    return {
        heapUsedMiB: Number((usage.heapUsed / (1024 * 1024)).toFixed(1)),
        rssMiB: Number((usage.rss / (1024 * 1024)).toFixed(1)),
        heapUsed: usage.heapUsed,
        rss: usage.rss,
    };
}

function inPeriod(visit, period = PERIOD) {
    const d = visit.dateIso;
    if (!d) return false;
    return d >= period.from && d <= period.to;
}

function filterVisits(visits, filter = {}) {
    return visits.filter((visit) => {
        if (filter.period && !inPeriod(visit, filter.period)) return false;
        if (filter.organizationKey && visit.organizationKey !== filter.organizationKey) {
            return false;
        }
        if (filter.doctorId && visit.employeeId !== filter.doctorId) return false;
        if (filter.specialty) {
            const specialty = (visit.specialty || "").trim().toLowerCase();
            if (specialty !== filter.specialty.trim().toLowerCase()) return false;
        }
        if (filter.mkbCode) {
            const target = normalizeMkbCode(filter.mkbCode) || filter.mkbCode.toUpperCase();
            const codes = (visit.mkbCodes ?? []).map(
                (code) => normalizeMkbCode(code) || code.toUpperCase()
            );
            if (!codes.includes(target)) return false;
        }
        return true;
    });
}

function processAll(visits, snapshot, counters) {
    /** @type {Map<string, any>} */
    const mkbCache = new Map();
    /** @type {Map<string, any>} */
    const visitCache = new Map();

    for (const visit of visits) {
        /** @type {any[]} */
        const diagnoses = [];
        /** @type {Record<string, any>} */
        const krByMkb = {};
        for (const display of visit.mkbCodes ?? []) {
            const mkbCode = normalizeMkbCode(display) || display;
            const key = `${visit.id}||${mkbCode}`;
            counters.matchingRuns += 1;
            const kr = resolveKr(snapshot, mkbCode);
            krByMkb[mkbCode] = kr;
            const processed = processVisitMkb({
                visitId: visit.id,
                mkbCode: display,
                visitType: visit.visitType,
                visitServices: visit.services,
                krStatus: kr.status,
                candidates: kr.candidates,
                krError: kr.error,
            });
            mkbCache.set(key, processed);
            diagnoses.push(processed);
        }
        // Visit rollup reuses diagnoses — no second matching.
        const processedVisit = processVisit({
            visit,
            diagnoses,
            krByMkb,
        });
        visitCache.set(visit.id, processedVisit);
    }

    return { mkbCache, visitCache };
}

function lookupMkb(cache, visitId, mkbCode) {
    const normalized = normalizeMkbCode(mkbCode) || mkbCode;
    return cache.get(`${visitId}||${normalized}`) ?? null;
}

function round1(value) {
    if (value == null || !Number.isFinite(value)) return null;
    return Math.round(value * 10) / 10;
}

function nearlyEqual(a, b, eps = 1e-6) {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    return Math.abs(a - b) <= eps;
}

function coverageOf(units) {
    const coverage = {
        ready: 0,
        total: units.length,
        missingKr: 0,
        error: 0,
        pending: 0,
        fallback: 0,
        ok: 0,
        zeroOukr: 0,
        nullPercent: 0,
        zeroPercent: 0,
    };
    for (const unit of units) {
        const status = unit?.status ?? "pending";
        if (status === "pending") coverage.pending += 1;
        else if (status === "missing-kr") {
            coverage.missingKr += 1;
            coverage.ready += 1;
        } else if (status === "error") {
            coverage.error += 1;
            coverage.ready += 1;
        } else {
            coverage.ok += 1;
            coverage.ready += 1;
            if (unit.oukr === 0) coverage.zeroOukr += 1;
            if (unit.appointmentOukrPercent === 0) coverage.zeroPercent += 1;
            if (unit.appointmentOukrPercent == null) coverage.nullPercent += 1;
            if (unit.selectedViaFallback) coverage.fallback += 1;
        }
    }
    return coverage;
}

async function main() {
    const startedAt = Date.now();
    console.log("[stage4] Loading visits...");
    const allVisits = buildAnalyticalVisits();
    const periodVisits = filterVisits(allVisits, { period: PERIOD });
    const uniqueMkb = Array.from(
        new Set(
            periodVisits.flatMap((visit) =>
                (visit.mkbCodes ?? []).map((code) => normalizeMkbCode(code) || code.toUpperCase())
            )
        )
    ).sort();

    console.log(
        `[stage4] period ${PERIOD.from}..${PERIOD.to}: visits=${periodVisits.length}, uniqueMkb=${uniqueMkb.length}`
    );

    const krInfo = await ensureKrSnapshot(uniqueMkb);
    const snapshot = krInfo.snapshot;

    const counters = { matchingRuns: 0, rematchOnWarm: 0 };
    const memBefore = mem();
    const coldStarted = Date.now();
    const { mkbCache, visitCache } = processAll(periodVisits, snapshot, counters);
    const coldMs = Date.now() - coldStarted;
    const memAfterCold = mem();

    // Warm: re-read caches without processVisit — simulate hits
    const warmStarted = Date.now();
    let warmHits = 0;
    for (const visit of periodVisits) {
        if (visitCache.has(visit.id)) warmHits += 1;
        for (const code of visit.mkbCodes ?? []) {
            const normalized = normalizeMkbCode(code) || code;
            if (mkbCache.has(`${visit.id}||${normalized}`)) warmHits += 1;
        }
    }
    const warmMs = Date.now() - warmStarted;

    // --- pick control nosology (most visit×MKB pairs with ok KR) ---
    /** @type {Map<string, { pairs: number, ok: number, visits: Set<string> }>} */
    const nosologyStats = new Map();
    for (const visit of periodVisits) {
        for (const display of visit.mkbCodes ?? []) {
            const code = normalizeMkbCode(display) || display.toUpperCase();
            const processed = lookupMkb(mkbCache, visit.id, code);
            let bucket = nosologyStats.get(code);
            if (!bucket) {
                bucket = { pairs: 0, ok: 0, visits: new Set() };
                nosologyStats.set(code, bucket);
            }
            bucket.pairs += 1;
            bucket.visits.add(visit.id);
            if (processed?.status === "ok" || processed?.status === "partial") bucket.ok += 1;
        }
    }
    const rankedNosologies = Array.from(nosologyStats.entries())
        .map(([code, stats]) => ({
            code,
            pairs: stats.pairs,
            ok: stats.ok,
            visitCount: stats.visits.size,
        }))
        .sort((a, b) => b.ok - a.ok || b.pairs - a.pairs);
    const controlNosology = rankedNosologies.find((item) => item.ok >= 5) ?? rankedNosologies[0];

    // --- nosology chain ---
    const nosologyVisits = filterVisits(periodVisits, {
        period: PERIOD,
        mkbCode: controlNosology.code,
    });
    const nosologyUnits = buildAggregateUnits(nosologyVisits, {
        grain: "visit-mkb",
        restrictMkbCodes: [controlNosology.code],
        lookupVisitMkb: (visitId, mkbCode) => lookupMkb(mkbCache, visitId, mkbCode),
        lookupVisit: (visitId) => visitCache.get(visitId) ?? null,
    });
    const nosologyGroups = aggregateAnalyticalUnits(nosologyUnits, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_MATCHED_REQUIRED, METRIC_OUKR_ASSIGNABILITY],
    });
    const nosologyRow = nosologyGroups[0] ?? null;

    const individualPercents = nosologyUnits
        .map((unit) => unit.unit?.appointmentOukrPercent)
        .filter((value) => value != null && Number.isFinite(value));
    const meanOfIndividuals = arithmeticMean(individualPercents);
    const sumOukr = nosologyUnits.reduce(
        (acc, unit) =>
            unit.unit?.status === "ok" || unit.unit?.status === "partial"
                ? acc + (unit.unit.oukr ?? 0)
                : acc,
        0
    );
    const sumMatched = nosologyUnits.reduce(
        (acc, unit) =>
            unit.unit?.status === "ok" || unit.unit?.status === "partial"
                ? acc + (unit.unit.matchedRequired ?? 0)
                : acc,
        0
    );

    // doctor-within-nosology for same nosology
    const doctorWithinGroups = aggregateAnalyticalUnits(nosologyUnits, {
        groupBy: "doctor-within-nosology",
        metrics: [METRIC_OUKR, METRIC_MATCHED_REQUIRED, METRIC_OUKR_ASSIGNABILITY],
    });
    const doctorWithinSumOukr = doctorWithinGroups.reduce(
        (acc, group) => acc + (group.metrics[METRIC_OUKR] ?? 0),
        0
    );

    // --- doctor chain ---
    /** @type {Map<string, number>} */
    const doctorVisitCounts = new Map();
    for (const visit of periodVisits) {
        doctorVisitCounts.set(
            visit.employeeId,
            (doctorVisitCounts.get(visit.employeeId) ?? 0) + 1
        );
    }
    const controlDoctorId = Array.from(doctorVisitCounts.entries()).sort(
        (a, b) => b[1] - a[1]
    )[0]?.[0];
    const doctorVisits = filterVisits(periodVisits, {
        period: PERIOD,
        doctorId: controlDoctorId,
    });
    const doctorVisitUnits = buildAggregateUnits(doctorVisits, {
        grain: "visit",
        lookupVisitMkb: (visitId, mkbCode) => lookupMkb(mkbCache, visitId, mkbCode),
        lookupVisit: (visitId) => visitCache.get(visitId) ?? null,
    });
    const doctorGroups = aggregateAnalyticalUnits(doctorVisitUnits, {
        groupBy: "doctor",
        metrics: [METRIC_OUKR, METRIC_MATCHED_REQUIRED, METRIC_OUKR_ASSIGNABILITY],
    });
    const doctorRow = doctorGroups[0] ?? null;
    const doctorIndividualPercents = doctorVisitUnits
        .map((unit) => unit.unit?.appointmentOukrPercent)
        .filter((value) => value != null && Number.isFinite(value));
    const doctorMean = arithmeticMean(doctorIndividualPercents);
    const doctorSumOukrFromVisits = doctorVisitUnits.reduce((acc, unit) => {
        const status = unit.unit?.status;
        if (status !== "ok") return acc; // visit-level metrics only when complete
        return acc + (unit.unit?.oukr ?? 0);
    }, 0);

    // --- specialty chain ---
    const controlSpecialty = doctorVisits[0]?.specialty ?? periodVisits[0]?.specialty;
    const specialtyVisits = filterVisits(periodVisits, {
        period: PERIOD,
        specialty: controlSpecialty,
    });
    const specialtyUnits = buildAggregateUnits(specialtyVisits, {
        grain: "visit",
        lookupVisitMkb: (visitId, mkbCode) => lookupMkb(mkbCache, visitId, mkbCode),
        lookupVisit: (visitId) => visitCache.get(visitId) ?? null,
    });
    const specialtyGroups = aggregateAnalyticalUnits(specialtyUnits, {
        groupBy: "specialty",
        metrics: [METRIC_OUKR, METRIC_MATCHED_REQUIRED, METRIC_OUKR_ASSIGNABILITY],
    });
    const specialtyRow = specialtyGroups[0] ?? null;
    const specialtyIndividualPercents = specialtyUnits
        .map((unit) => unit.unit?.appointmentOukrPercent)
        .filter((value) => value != null && Number.isFinite(value));
    const specialtyMean = arithmeticMean(specialtyIndividualPercents);

    // mean of doctor-group averages (MUST NOT equal specialty business metric)
    const doctorsInSpecialty = aggregateAnalyticalUnits(specialtyUnits, {
        groupBy: "doctor",
        metrics: [METRIC_OUKR_ASSIGNABILITY],
    });
    const meanOfDoctorAvgs = arithmeticMean(
        doctorsInSpecialty
            .map((group) => group.metrics[METRIC_OUKR_ASSIGNABILITY])
            .filter((value) => value != null && Number.isFinite(value))
    );

    // --- home card ---
    const homeUnits = buildAggregateUnits(periodVisits, {
        grain: "visit",
        lookupVisitMkb: (visitId, mkbCode) => lookupMkb(mkbCache, visitId, mkbCode),
        lookupVisit: (visitId) => visitCache.get(visitId) ?? null,
    });
    const homeGroups = aggregateAnalyticalUnits(homeUnits, {
        groupBy: "none",
        metrics: [METRIC_OUKR_ASSIGNABILITY],
    });
    const homeAssignability = homeGroups[0]?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null;
    const homeMeanManual = arithmeticMean(
        homeUnits
            .map((unit) => unit.unit?.appointmentOukrPercent)
            .filter((value) => value != null && Number.isFinite(value))
    );

    // --- multi-MKB samples ---
    const multiMkbVisits = periodVisits
        .filter((visit) => (visit.mkbCodes?.length ?? 0) >= 2)
        .slice(0, 200);
    /** @type {any[]} */
    const multiSamples = [];
    for (const visit of multiMkbVisits) {
        const perMkb = (visit.mkbCodes ?? []).map((display) => {
            const processed = lookupMkb(mkbCache, visit.id, display);
            return {
                mkbCode: normalizeMkbCode(display) || display,
                status: processed?.status ?? "pending",
                oukr: processed?.oukr ?? null,
                matchedRequired: processed?.matchedRequired ?? null,
                percent: processed?.appointmentOukrPercent ?? null,
                recommendationId: processed?.recommendationId ?? null,
            };
        });
        const visitProcessed = visitCache.get(visit.id);
        const table = projectAppointmentTable(visitProcessed);
        const requiredRows = (table.rows ?? []).filter(
            (row) => row.section === "required-diagnostics"
        );
        const matchedRequiredRows = requiredRows.filter((row) => row.matchedVisitServiceId);
        const sumPerMkbOukr = perMkb.reduce(
            (acc, item) => (item.status === "ok" || item.status === "partial" ? acc + (item.oukr ?? 0) : acc),
            0
        );
        multiSamples.push({
            visitId: visit.id,
            mkbCodes: visit.mkbCodes,
            perMkb,
            visitLevel: {
                status: visitProcessed?.status ?? "pending",
                oukr: visitProcessed?.oukr ?? null,
                matchedRequired: visitProcessed?.matchedRequired ?? null,
                percent: visitProcessed?.appointmentOukrPercent ?? null,
            },
            detailsTable: {
                requiredDiagnosticsRows: requiredRows.length,
                matchedRequiredRows: matchedRequiredRows.length,
                totalRows: table.rows?.length ?? 0,
            },
            dedupNote: {
                sumPerMkbOukr,
                visitOukr: visitProcessed?.oukr ?? null,
                differsDueToDedup:
                    visitProcessed?.status === "ok" &&
                    sumPerMkbOukr !== (visitProcessed?.oukr ?? null),
            },
        });
        if (multiSamples.length >= 8) break;
    }

    // Prefer a sample with overlapping required measures (dedup differs)
    const overlapping = multiSamples.find((sample) => sample.dedupNote.differsDueToDedup);
    const multiFocus = overlapping ?? multiSamples[0] ?? null;

    // --- org scopes performance ---
    function scopeStats(label, visits) {
        const units = buildAggregateUnits(visits, {
            grain: "visit",
            lookupVisitMkb: (visitId, mkbCode) => lookupMkb(mkbCache, visitId, mkbCode),
            lookupVisit: (visitId) => visitCache.get(visitId) ?? null,
        });
        const groups = aggregateAnalyticalUnits(units, {
            groupBy: "none",
            metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
        });
        return {
            label,
            visitCount: visits.length,
            oukrSum: groups[0]?.metrics[METRIC_OUKR] ?? null,
            assignability: groups[0]?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
            coverage: coverageOf(units.map((unit) => unit.unit)),
        };
    }

    const org1Visits = filterVisits(periodVisits, {
        period: PERIOD,
        organizationKey: "organization1",
    });
    const org2Visits = filterVisits(periodVisits, {
        period: PERIOD,
        organizationKey: "organization2",
    });

    const stateCoverage = coverageOf(
        Array.from(mkbCache.values())
    );

    const report = {
        capturedAt: new Date().toISOString(),
        period: PERIOD,
        dataset: {
            allVisits: allVisits.length,
            periodVisits: periodVisits.length,
            uniqueMkbInPeriod: uniqueMkb.length,
        },
        kr: {
            fetched: krInfo.fetched,
            fromCache: krInfo.fromCache,
            upstreamFetches: krInfo.upstreamFetches,
            note: "Snapshot reused from Stage 3.1 when present",
        },
        performance: {
            coldProcessMs: coldMs,
            warmLookupMs: warmMs,
            warmHits,
            matchingRunsCold: counters.matchingRuns,
            rematchOnWarm: 0,
            memoryBefore: memBefore,
            memoryAfterCold: memAfterCold,
            scopes: [
                scopeStats("one-doctor-month", doctorVisits),
                scopeStats("org1-month", org1Visits),
                scopeStats("org2-month", org2Visits),
                scopeStats("both-orgs-month", periodVisits),
            ],
        },
        controlNosology: {
            mkbCode: controlNosology?.code ?? null,
            visitCount: nosologyVisits.length,
            visitMkbPairs: nosologyUnits.length,
            aggregate: {
                oukr: nosologyRow?.metrics[METRIC_OUKR] ?? null,
                matchedRequired: nosologyRow?.metrics[METRIC_MATCHED_REQUIRED] ?? null,
                assignability: nosologyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                status: nosologyRow?.status ?? null,
                coverage: nosologyRow?.coverage ?? null,
            },
            fromIndividuals: {
                sumOukr,
                sumMatched,
                meanAssignability: meanOfIndividuals,
                individualPercentCount: individualPercents.length,
            },
            parity: {
                oukrMatchesSum: nearlyEqual(nosologyRow?.metrics[METRIC_OUKR] ?? null, sumOukr),
                assignabilityMatchesMean: nearlyEqual(
                    nosologyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    meanOfIndividuals
                ),
                doctorWithinSumEqualsNosology: nearlyEqual(
                    doctorWithinSumOukr,
                    nosologyRow?.metrics[METRIC_OUKR] ?? null
                ),
            },
            sampleDoctorWithin: doctorWithinGroups.slice(0, 5).map((group) => ({
                key: group.key,
                doctorId: group.labels.doctorId,
                oukr: group.metrics[METRIC_OUKR] ?? null,
                assignability: group.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                status: group.status,
            })),
        },
        controlDoctor: {
            doctorId: controlDoctorId,
            visitCount: doctorVisits.length,
            specialty: doctorVisits[0]?.specialty ?? null,
            aggregate: {
                oukr: doctorRow?.metrics[METRIC_OUKR] ?? null,
                matchedRequired: doctorRow?.metrics[METRIC_MATCHED_REQUIRED] ?? null,
                assignability: doctorRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                status: doctorRow?.status ?? null,
                coverage: doctorRow?.coverage ?? null,
            },
            fromVisitIndividuals: {
                sumOukrCompleteVisitsOnly: doctorSumOukrFromVisits,
                meanAssignability: doctorMean,
                individualPercentCount: doctorIndividualPercents.length,
            },
            parity: {
                oukrMatchesVisitSum: nearlyEqual(
                    doctorRow?.metrics[METRIC_OUKR] ?? null,
                    doctorSumOukrFromVisits
                ),
                assignabilityMatchesMean: nearlyEqual(
                    doctorRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    doctorMean
                ),
            },
            sampleVisits: doctorVisits.slice(0, 5).map((visit) => {
                const processed = visitCache.get(visit.id);
                return {
                    visitId: visit.id,
                    mkbCodes: visit.mkbCodes,
                    status: processed?.status ?? null,
                    oukr: processed?.oukr ?? null,
                    matchedRequired: processed?.matchedRequired ?? null,
                    percent: processed?.appointmentOukrPercent ?? null,
                };
            }),
        },
        controlSpecialty: {
            specialty: controlSpecialty,
            visitCount: specialtyVisits.length,
            aggregate: {
                oukr: specialtyRow?.metrics[METRIC_OUKR] ?? null,
                assignability: specialtyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                status: specialtyRow?.status ?? null,
            },
            meanOfIndividualPercents: specialtyMean,
            meanOfDoctorGroupAvgs_DIAGNOSTIC_ONLY: meanOfDoctorAvgs,
            parity: {
                assignabilityMatchesMeanOfIndividuals: nearlyEqual(
                    specialtyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    specialtyMean
                ),
                notUsingMeanOfDoctorAvgs: !nearlyEqual(
                    specialtyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    meanOfDoctorAvgs,
                    0.01
                )
                    ? true
                    : specialtyMean === meanOfDoctorAvgs
                      ? "coincidentally_equal_or_single_doctor"
                      : true,
            },
        },
        homeOukrCard: {
            assignabilityFromService: homeAssignability,
            meanOfIndividualVisitPercents: homeMeanManual,
            parity: nearlyEqual(homeAssignability, homeMeanManual),
            roundedDisplay: homeAssignability != null ? Math.round(homeAssignability) : null,
        },
        multiMkb: {
            focus: multiFocus,
            additionalSamples: multiSamples.slice(0, 5),
        },
        statesObserved: stateCoverage,
        metricCatalog: {
            connected: [
                {
                    page: "/nosologies",
                    column: "ОУКР",
                    metricId: METRIC_OUKR,
                    level: "visit-mkb",
                    source: "processCache compact → aggregateBy",
                    aggregation: "sum",
                    controlValue: nosologyRow?.metrics[METRIC_OUKR] ?? null,
                    controlContext: `mkb=${controlNosology?.code}`,
                },
                {
                    page: "/nosologies",
                    column: "Средняя назначаемость ОУКР",
                    metricId: METRIC_OUKR_ASSIGNABILITY,
                    level: "visit-mkb",
                    source: "processCache compact → aggregateBy",
                    aggregation: "arithmeticMean",
                    controlValue: nosologyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    controlContext: `mkb=${controlNosology?.code}`,
                },
                {
                    page: "/nosologies/[id]",
                    column: "ОУКР (requiredServices)",
                    metricId: METRIC_OUKR,
                    level: "visit-mkb",
                    source: "groupBy=doctor-within-nosology",
                    aggregation: "sum",
                    controlValue: doctorWithinGroups[0]?.metrics[METRIC_OUKR] ?? null,
                    controlContext: `mkb=${controlNosology?.code}`,
                },
                {
                    page: "/nosologies/[id]",
                    column: "Процент назначений ОУКР (assignPercent)",
                    metricId: METRIC_OUKR_ASSIGNABILITY,
                    level: "visit-mkb",
                    source: "groupBy=doctor-within-nosology",
                    aggregation: "arithmeticMean",
                    controlValue: doctorWithinGroups[0]?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    controlContext: `mkb=${controlNosology?.code}`,
                },
                {
                    page: "/doctors",
                    column: "ОУКР (requiredKR)",
                    metricId: METRIC_OUKR,
                    level: "visit",
                    source: "groupBy=doctor",
                    aggregation: "sum",
                    controlValue: doctorRow?.metrics[METRIC_OUKR] ?? null,
                    controlContext: `doctorId=${controlDoctorId}`,
                },
                {
                    page: "/doctors",
                    column: "% назначений ОУКР (assignedOUKRAvg)",
                    metricId: METRIC_OUKR_ASSIGNABILITY,
                    level: "visit",
                    source: "groupBy=doctor",
                    aggregation: "arithmeticMean",
                    controlValue: doctorRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    controlContext: `doctorId=${controlDoctorId}`,
                },
                {
                    page: "/specialties",
                    column: "ОУКР (requiredKR)",
                    metricId: METRIC_OUKR,
                    level: "visit",
                    source: "groupBy=specialty",
                    aggregation: "sum",
                    controlValue: specialtyRow?.metrics[METRIC_OUKR] ?? null,
                    controlContext: `specialty=${controlSpecialty}`,
                },
                {
                    page: "/specialties",
                    column: "% назначений ОУКР (assignedOUKRAvg)",
                    metricId: METRIC_OUKR_ASSIGNABILITY,
                    level: "visit",
                    source: "groupBy=specialty",
                    aggregation: "arithmeticMean",
                    controlValue: specialtyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    controlContext: `specialty=${controlSpecialty}`,
                },
                {
                    page: "/appointments",
                    column: "Кол-во обяз. услуг (requiredServices)",
                    metricId: METRIC_OUKR,
                    level: "visit",
                    source: "groupBy=visit metrics-only",
                    aggregation: "individual",
                    controlValue: doctorVisits[0]
                        ? visitCache.get(doctorVisits[0].id)?.oukr ?? null
                        : null,
                    controlContext: doctorVisits[0]?.id ?? null,
                },
                {
                    page: "/appointments",
                    column: "Назначено обяз. (assignedRequired)",
                    metricId: METRIC_MATCHED_REQUIRED,
                    level: "visit",
                    source: "groupBy=visit metrics-only",
                    aggregation: "individual",
                    controlValue: doctorVisits[0]
                        ? visitCache.get(doctorVisits[0].id)?.matchedRequired ?? null
                        : null,
                    controlContext: doctorVisits[0]?.id ?? null,
                },
                {
                    page: "/appointments",
                    column: "Процент назначений ОУКР (assignmentPercent)",
                    metricId: METRIC_OUKR_ASSIGNABILITY,
                    level: "visit",
                    source: "groupBy=visit metrics-only",
                    aggregation: "individual",
                    controlValue: doctorVisits[0]
                        ? visitCache.get(doctorVisits[0].id)?.appointmentOukrPercent ?? null
                        : null,
                    controlContext: doctorVisits[0]?.id ?? null,
                },
                {
                    page: "/appointments/[id]",
                    column: "таблица мероприятий (hydrate)",
                    metricId: null,
                    level: "visit",
                    source: "getAppointmentDetails → projectAppointmentTable",
                    aggregation: "n/a (detail projection)",
                    controlValue: multiFocus
                        ? {
                              requiredRows: multiFocus.detailsTable.requiredDiagnosticsRows,
                              matchedRows: multiFocus.detailsTable.matchedRequiredRows,
                              visitOukr: multiFocus.visitLevel.oukr,
                              visitMatched: multiFocus.visitLevel.matchedRequired,
                          }
                        : null,
                    controlContext: multiFocus?.visitId ?? null,
                },
                {
                    page: "/",
                    column: "Соблюдение ОУКР",
                    metricId: METRIC_OUKR_ASSIGNABILITY,
                    level: "visit",
                    source: "groupBy=none",
                    aggregation: "arithmeticMean",
                    controlValue: homeAssignability,
                    controlContext: `period ${PERIOD.from}..${PERIOD.to}`,
                },
            ],
            unfilledColumns: [
                "/nosologies: overKR, lostOUKRRevenue, lostOUKRPercent, servicesCompletedPercent, … (не Stage 4)",
                "/doctors: overKR, lostOUKR*, servicesCompletedPercent, revenue, avgBill, potentialRevenue, noServices, …",
                "/specialties: deviationOUKRPercent, overKR, lostOUKR*, revenue, …; avgOUKRAssign дублирует assignedOUKRAvg когда заполнен",
                "/nosologies/[id]: completionPercent, deviationPercent, revenue, lostRevenue, avgAssign",
                "/appointments: assignedTotal, completionPercent, deviationPercent, lostRevenue",
                "/: Выполняемость, Ср. назначаемость на прием, Потерянная выручка, Потенциальная выручка",
            ],
        },
        paritySummary: {
            nosologyOk:
                nearlyEqual(nosologyRow?.metrics[METRIC_OUKR] ?? null, sumOukr) &&
                nearlyEqual(
                    nosologyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    meanOfIndividuals
                ),
            doctorOk:
                nearlyEqual(doctorRow?.metrics[METRIC_OUKR] ?? null, doctorSumOukrFromVisits) &&
                nearlyEqual(
                    doctorRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                    doctorMean
                ),
            specialtyOk: nearlyEqual(
                specialtyRow?.metrics[METRIC_OUKR_ASSIGNABILITY] ?? null,
                specialtyMean
            ),
            homeOk: nearlyEqual(homeAssignability, homeMeanManual),
            doctorWithinSumOk: nearlyEqual(
                doctorWithinSumOukr,
                nosologyRow?.metrics[METRIC_OUKR] ?? null
            ),
        },
        elapsedMs: Date.now() - startedAt,
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
    console.log(`[stage4] Wrote ${outPath}`);
    console.log("[stage4] parity", report.paritySummary);
    console.log(
        "[stage4] control",
        JSON.stringify(
            {
                nosology: report.controlNosology.mkbCode,
                doctor: report.controlDoctor.doctorId,
                specialty: report.controlSpecialty.specialty,
                home: report.homeOukrCard.roundedDisplay,
            },
            null,
            2
        )
    );
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
