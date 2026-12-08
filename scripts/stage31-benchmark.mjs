/**
 * Stage 3.1 memory/CPU benchmark on real Excel data.
 *
 * Usage:
 *   node --expose-gc scripts/stage31-benchmark.mjs              # measure current modules
 *   node --expose-gc scripts/stage31-benchmark.mjs --phase=before
 *   node --expose-gc scripts/stage31-benchmark.mjs --phase=after
 *
 * Loads KR from tmp/stage31-kr-snapshot.json when present (preferred for fair compare).
 * Otherwise fetches a limited set from upstream (credentials from .env.local).
 *
 * Does not print PHI or credentials.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { processVisitMkb } from "../src/lib/analytics/process/processVisitMkb.js";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import { selectAnalyticalVisits } from "../src/lib/analytics/filters/index.js";
import { normalizeUpstreamRecommendations } from "../src/lib/clinicalRecommendations/normalizeUpstream.js";
import { normalizeMkbCode } from "../src/lib/clinicalRecommendations/normalizeText.js";
import {
    METRIC_OUKR,
    METRIC_OUKR_ASSIGNABILITY,
} from "../src/lib/analytics/metrics/definitions/oukr.js";
import {
    aggregateAnalyticalUnits,
    buildAggregateUnits,
} from "../src/lib/analytics/service/aggregateBy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const phase = (process.argv.find((a) => a.startsWith("--phase=")) || "--phase=current").split("=")[1];
const outPath = path.join(root, "tmp", `stage31-benchmark-${phase}.json`);
const krSnapshotPath = path.join(root, "tmp", "stage31-kr-snapshot.json");
const envPath = path.join(root, ".env.local");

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
        return {
            status: "ok",
            mkbCode: code,
            recommendations,
        };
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
        return { snapshot, fetched: 0, fromCache: mkbCodes.length };
    }

    loadEnvLocal();
    const username = process.env.EASYMED_API_USERNAME?.trim();
    const password = process.env.EASYMED_API_PASSWORD?.trim();
    if (!username || !password) {
        console.warn(
            `[stage31] Missing credentials; ${missing.length} MKB codes have no KR snapshot`
        );
        return { snapshot, fetched: 0, fromCache: mkbCodes.length - missing.length };
    }

    console.log(`[stage31] Fetching KR for ${missing.length} MKB codes...`);
    let fetched = 0;
    const concurrency = 6;
    let index = 0;
    async function worker() {
        while (index < missing.length) {
            const current = index;
            index += 1;
            const code = missing[current];
            const record = await fetchKr(code, { username, password });
            snapshot[code] = record;
            fetched += 1;
            if (fetched % 25 === 0) {
                console.log(`[stage31] KR progress ${fetched}/${missing.length}`);
                fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
                fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
            }
        }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
    fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
    return { snapshot, fetched, fromCache: mkbCodes.length - missing.length };
}

function mem() {
    if (typeof global.gc === "function") global.gc();
    const usage = process.memoryUsage();
    return {
        heapUsed: usage.heapUsed,
        heapTotal: usage.heapTotal,
        rss: usage.rss,
        external: usage.external,
        arrayBuffers: usage.arrayBuffers ?? 0,
        heapUsedMiB: Number((usage.heapUsed / (1024 * 1024)).toFixed(1)),
        rssMiB: Number((usage.rss / (1024 * 1024)).toFixed(1)),
    };
}

function estimateJsonBytes(value) {
    try {
        return Buffer.byteLength(JSON.stringify(value), "utf8");
    } catch {
        return 0;
    }
}

function resolveKr(snapshot, mkbCode) {
    const code = normalizeMkbCode(mkbCode) || mkbCode;
    const record = snapshot[code];
    if (!record) return { status: "pending", candidates: [], error: null };
    if (record.status === "error") {
        return { status: "error", candidates: [], error: record.error ?? "error" };
    }
    if (record.status === "empty") {
        return { status: "empty", candidates: [], error: null };
    }
    return { status: "ok", candidates: record.recommendations ?? [], error: null };
}

function collectPairs(visits) {
    /** @type {Array<{ visit: any, mkbCode: string }>} */
    const pairs = [];
    for (const visit of visits) {
        const seen = new Set();
        for (const raw of visit.mkbCodes ?? []) {
            const normalized = normalizeMkbCode(raw) || String(raw).trim();
            if (!normalized || seen.has(normalized)) continue;
            seen.add(normalized);
            pairs.push({ visit, mkbCode: normalized });
        }
    }
    return pairs;
}

function runScenario(name, visits, snapshot, options = {}) {
    const keepMeasures = options.keepMeasures !== false;
    const keepCandidate = options.keepCandidate !== false;
    const storeVisitLevel = options.storeVisitLevel !== false;

    const pairs = collectPairs(visits);
    const uniqueMkb = Array.from(new Set(pairs.map((p) => p.mkbCode)));

    const before = mem();
    const t0 = Date.now();

    /** @type {Map<string, any>} */
    const visitMkbCache = new Map();
    let matchingRuns = 0;
    let pendingKr = 0;
    let missingKr = 0;
    let errors = 0;

    for (const pair of pairs) {
        const kr = resolveKr(snapshot, pair.mkbCode);
        if (kr.status === "pending") {
            pendingKr += 1;
            continue;
        }
        matchingRuns += 1;
        const processed = processVisitMkb({
            visitId: pair.visit.id,
            mkbCode: pair.mkbCode,
            visitType: pair.visit.visitType,
            visitServices: pair.visit.services,
            krStatus: kr.status,
            candidates: kr.candidates,
            krError: kr.error,
        });
        if (processed.status === "missing-kr") missingKr += 1;
        if (processed.status === "error") errors += 1;

        const key = `${pair.visit.id}||${pair.mkbCode}`;
        const stored = compactForStore(processed, { keepMeasures, keepCandidate });
        visitMkbCache.set(key, stored);
    }

    const processMs = Date.now() - t0;
    const afterProcess = mem();

    // Warm: re-read only
    const tWarm0 = Date.now();
    let warmHits = 0;
    for (const pair of pairs) {
        const key = `${pair.visit.id}||${pair.mkbCode}`;
        if (visitMkbCache.has(key)) warmHits += 1;
    }
    const warmMs = Date.now() - tWarm0;

    // Visit-level rollup from diagnoses (current shape)
    /** @type {Map<string, any>} */
    const visitCache = new Map();
    const tVisit0 = Date.now();
    if (storeVisitLevel) {
        for (const visit of visits) {
            const diagnoses = [];
            const krByMkb = {};
            for (const raw of visit.mkbCodes ?? []) {
                const mkb = normalizeMkbCode(raw) || raw;
                const cached = visitMkbCache.get(`${visit.id}||${mkb}`);
                if (cached) diagnoses.push(expandFromStore(cached, snapshot, visit));
                const kr = resolveKr(snapshot, mkb);
                krByMkb[mkb] = {
                    status: kr.status,
                    candidates: kr.candidates,
                    error: kr.error,
                };
            }
            if (diagnoses.length === 0) continue;
            const processed = processVisit({ visit, diagnoses, krByMkb });
            visitCache.set(
                visit.id,
                compactVisitForStore(processed, { keepMeasures, keepCandidate })
            );
        }
    }
    const visitRollupMs = Date.now() - tVisit0;

    const tAgg0 = Date.now();
    const units = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) => {
            const cached = visitMkbCache.get(
                `${visitId}||${normalizeMkbCode(mkbCode) || mkbCode}`
            );
            return cached ? expandFromStore(cached, snapshot, { id: visitId, services: [] }) : null;
        },
        lookupVisit: () => null,
    });
    const groups = aggregateAnalyticalUnits(units, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
    });
    const aggregateMs = Date.now() - tAgg0;

    const afterAll = mem();
    const cacheJsonBytes = estimateJsonBytes(Array.from(visitMkbCache.values())) +
        estimateJsonBytes(Array.from(visitCache.values()));

    // Regression fingerprint (deterministic)
    const oukrSum = groups.reduce((sum, row) => sum + (row.metrics[METRIC_OUKR] ?? 0), 0);
    const assignSamples = groups
        .map((row) => row.metrics[METRIC_OUKR_ASSIGNABILITY])
        .filter((value) => value != null && Number.isFinite(value));
    const assignAvg =
        assignSamples.length > 0
            ? assignSamples.reduce((a, b) => a + b, 0) / assignSamples.length
            : null;

    return {
        name,
        visits: visits.length,
        visitMkbPairs: pairs.length,
        uniqueMkb: uniqueMkb.length,
        matchingRuns,
        pendingKr,
        missingKr,
        errors,
        warmHits,
        processMs,
        warmMs,
        visitRollupMs,
        aggregateMs,
        cacheEntriesVisitMkb: visitMkbCache.size,
        cacheEntriesVisit: visitCache.size,
        cacheJsonBytes,
        cacheJsonMiB: Number((cacheJsonBytes / (1024 * 1024)).toFixed(2)),
        memoryBefore: before,
        memoryAfterProcess: afterProcess,
        memoryAfterAll: afterAll,
        heapDeltaProcessMiB: Number(
            ((afterProcess.heapUsed - before.heapUsed) / (1024 * 1024)).toFixed(1)
        ),
        heapDeltaAllMiB: Number(
            ((afterAll.heapUsed - before.heapUsed) / (1024 * 1024)).toFixed(1)
        ),
        regression: {
            groupCount: groups.length,
            oukrSum: Number(oukrSum.toFixed(6)),
            assignAvgOfGroupAvgs:
                assignAvg == null ? null : Number(assignAvg.toFixed(6)),
            sampleGroups: groups
                .slice()
                .sort((a, b) => a.key.localeCompare(b.key))
                .slice(0, 20)
                .map((row) => ({
                    key: row.key,
                    oukr: row.metrics[METRIC_OUKR],
                    assign: row.metrics[METRIC_OUKR_ASSIGNABILITY],
                    status: row.status,
                })),
        },
    };
}

function compactForStore(processed, options) {
    if (options.keepMeasures && options.keepCandidate) {
        // Current stage-3 shape: drop scored only
        if (!processed.selection || processed.selection.status !== "selected") {
            return processed;
        }
        return {
            ...processed,
            selection: {
                ...processed.selection,
                scored: [],
            },
        };
    }

    // Optimized compact shape (stage 3.1)
    const matchPairs = [];
    for (const measure of processed.measures ?? []) {
        for (const variant of measure.variants ?? []) {
            if (!variant?.measureId) continue;
            matchPairs.push({
                measureId: variant.measureId,
                visitServiceId: measure.matchedVisitServiceId,
            });
        }
        if ((measure.variants ?? []).length === 0 && measure.matchedVisitServiceId) {
            matchPairs.push({
                measureId: measure.key,
                visitServiceId: measure.matchedVisitServiceId,
            });
        }
    }

    // Deduplicate measureId → first service id
    const byMeasure = new Map();
    for (const pair of matchPairs) {
        if (!byMeasure.has(pair.measureId)) {
            byMeasure.set(pair.measureId, pair.visitServiceId ?? null);
        }
    }

    return {
        _compact: true,
        visitId: processed.visitId,
        mkbCode: processed.mkbCode,
        status: processed.status,
        selectedViaFallback: processed.selectedViaFallback,
        fallbackReason: processed.fallbackReason,
        recommendationId: processed.recommendationId,
        recommendationTitle: processed.recommendationTitle,
        metrics: processed.metrics,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
        availability: processed.availability,
        error: processed.error ?? null,
        matchPairs: Array.from(byMeasure.entries()).map(([measureId, visitServiceId]) => ({
            measureId,
            visitServiceId,
        })),
        unmatchedVisitServiceIds: (processed.unmatchedVisitServices ?? []).map((s) => s.id),
    };
}

function compactVisitForStore(processed, options) {
    if (options.keepMeasures && options.keepCandidate) {
        return {
            ...processed,
            diagnoses: (processed.diagnoses ?? []).map((d) =>
                compactForStore(d, options)
            ),
        };
    }
    return {
        _compact: true,
        visitId: processed.visitId,
        visitType: processed.visitType,
        status: processed.status,
        coverage: processed.coverage,
        metrics: processed.metrics,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
        availability: processed.availability,
        diagnosisKeys: (processed.diagnoses ?? []).map((d) => ({
            mkbCode: d.mkbCode,
            status: d.status,
            recommendationId: d.recommendationId,
        })),
    };
}

function expandFromStore(stored, snapshot, visit) {
    if (!stored?._compact) {
        return stored;
    }
    // Compact → synthetic unit sufficient for aggregation metrics
    return {
        visitId: stored.visitId,
        mkbCode: stored.mkbCode,
        status: stored.status,
        selectedViaFallback: stored.selectedViaFallback,
        fallbackReason: stored.fallbackReason,
        recommendationId: stored.recommendationId,
        recommendationTitle: stored.recommendationTitle,
        selection: null,
        measures: [],
        unmatchedVisitServices: [],
        metrics: stored.metrics,
        oukr: stored.oukr,
        matchedRequired: stored.matchedRequired,
        appointmentOukrPercent: stored.appointmentOukrPercent,
        availability: stored.availability,
        error: stored.error,
    };
}

async function main() {
    loadEnvLocal();
    console.log(`[stage31] phase=${phase} loading Excel...`);
    const allVisits = buildAnalyticalVisits();
    console.log(`[stage31] analytical visits: ${allVisits.length}`);

    const doctor = allVisits.find((v) => v.organizationKey === "organization1")?.employeeId;
    const scenarios = [
        {
            name: "doctor-oct",
            filter: {
                doctor,
                dateFrom: "2026-10-01",
                dateTo: "2026-10-31",
            },
        },
        {
            name: "org1-oct",
            filter: {
                branch: "organization1",
                dateFrom: "2026-10-01",
                dateTo: "2026-10-31",
            },
        },
        {
            name: "both-orgs-oct",
            filter: {
                dateFrom: "2026-10-01",
                dateTo: "2026-10-31",
            },
        },
        {
            name: "full-both-orgs",
            filter: {},
        },
    ];

    // Collect MKB codes for scenarios we will run; prefer snapshot covering full set.
    const allPairs = collectPairs(allVisits);
    const allMkb = Array.from(new Set(allPairs.map((p) => p.mkbCode)));
    console.log(`[stage31] unique MKB in dataset: ${allMkb.length}`);

    // For first run, snapshot KR for October MKBs first (faster), then expand if needed.
    const octVisits = selectAnalyticalVisits(allVisits, {
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
    }).visits;
    const octMkb = Array.from(new Set(collectPairs(octVisits).map((p) => p.mkbCode)));
    const { snapshot, fetched, fromCache } = await ensureKrSnapshot(octMkb);
    console.log(
        `[stage31] KR snapshot: octMkb=${octMkb.length} fetched=${fetched} cached=${fromCache}`
    );

    // Optionally extend to full dataset MKBs when snapshot already warm enough / requested
    const extendFull = process.argv.includes("--full-kr");
    if (extendFull) {
        const extended = await ensureKrSnapshot(allMkb);
        Object.assign(snapshot, extended.snapshot);
        console.log(`[stage31] extended KR snapshot fetched=${extended.fetched}`);
    }

    const storeMode =
        phase === "after"
            ? { keepMeasures: false, keepCandidate: false, storeVisitLevel: true }
            : { keepMeasures: true, keepCandidate: true, storeVisitLevel: true };

    const results = [];
    for (const scenario of scenarios) {
        // Skip full dataset if KR coverage for full is poor unless --full-kr
        const selected = selectAnalyticalVisits(allVisits, scenario.filter).visits;
        if (scenario.name === "full-both-orgs" && !extendFull) {
            const pairs = collectPairs(selected);
            const covered = pairs.filter((p) => snapshot[p.mkbCode]).length;
            const coverage = pairs.length ? covered / pairs.length : 1;
            if (coverage < 0.85) {
                console.log(
                    `[stage31] skip ${scenario.name}: KR coverage ${(coverage * 100).toFixed(1)}% (use --full-kr)`
                );
                results.push({
                    name: scenario.name,
                    skipped: true,
                    reason: "insufficient-kr-coverage",
                    visits: selected.length,
                    visitMkbPairs: pairs.length,
                    krCoverage: Number(coverage.toFixed(4)),
                });
                continue;
            }
        }

        console.log(`[stage31] scenario ${scenario.name}: visits=${selected.length}`);
        const result = runScenario(scenario.name, selected, snapshot, storeMode);
        results.push(result);
        console.log(
            `[stage31]   process=${result.processMs}ms heapDelta=${result.heapDeltaProcessMiB}MiB jsonCache=${result.cacheJsonMiB}MiB matching=${result.matchingRuns}`
        );
    }

    const payload = {
        capturedAt: new Date().toISOString(),
        phase,
        storeMode,
        node: process.version,
        exposeGc: typeof global.gc === "function",
        note: "heapUsed is factual V8 heap; cacheJsonMiB is UTF-8 JSON estimate only",
        analyticalVisitCount: allVisits.length,
        krSnapshotMkb: Object.keys(snapshot).length,
        results,
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
    console.log(`[stage31] wrote ${outPath}`);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
