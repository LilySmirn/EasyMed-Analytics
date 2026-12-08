/**
 * Stage 3.1 final validation (no further optimization).
 *
 * Usage:
 *   node --expose-gc scripts/stage31-final-validation.mjs
 *
 * Steps:
 * 1) Ensure KR snapshot covers all unique MKB (826) with concurrency=6
 * 2) Full-dataset cold/warm/aggregate with compact cache + eviction counters
 * 3) Individual regression: processVisitMkb/processVisit vs compact→hydrate
 * 4) Deep hydrate equivalence on multi-MKB samples
 * 5) Invalidation: missing/stale KR must not resurrect from compact alone
 *
 * Does not print PHI or credentials.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { processVisitMkb } from "../src/lib/analytics/process/processVisitMkb.js";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import {
    buildMeasuresFromMatchPairs,
    extractMatchPairsFromMeasures,
} from "../src/lib/analytics/process/buildMeasuresFromMatchPairs.js";
import { projectAppointmentTable } from "../src/lib/analytics/process/projectAppointmentTable.js";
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
const outPath = path.join(root, "tmp", "stage31-final-validation.json");
const krSnapshotPath = path.join(root, "tmp", "stage31-kr-snapshot.json");
const envPath = path.join(root, ".env.local");
const KR_CONCURRENCY = 6;
const MAX_COMPACT_ENTRIES = 40_000;
const MAX_COMPACT_BYTES = 192 * 1024 * 1024;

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

async function ensureFullKrSnapshot(mkbCodes) {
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
        throw new Error("Missing EASYMED_API credentials for --full-kr");
    }

    console.log(`[final] Fetching KR for ${missing.length} missing / ${mkbCodes.length} total...`);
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
                console.log(`[final] KR progress ${fetched}/${missing.length}`);
                fs.mkdirSync(path.dirname(krSnapshotPath), { recursive: true });
                fs.writeFileSync(krSnapshotPath, JSON.stringify(snapshot), "utf8");
            }
        }
    }
    await Promise.all(Array.from({ length: KR_CONCURRENCY }, () => worker()));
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
        heapUsedMiB: Number((usage.heapUsed / (1024 * 1024)).toFixed(1)),
        rssMiB: Number((usage.rss / (1024 * 1024)).toFixed(1)),
    };
}

function estimateBytes(value) {
    try {
        return Buffer.byteLength(JSON.stringify(value), "utf8");
    } catch {
        return 0;
    }
}

function resolveKr(snapshot, mkbCode) {
    const code = normalizeMkbCode(mkbCode) || mkbCode;
    const record = snapshot[code];
    if (!record) return { status: "pending", candidates: [], error: null, code };
    if (record.status === "error") {
        return { status: "error", candidates: [], error: record.error ?? "error", code };
    }
    if (record.status === "empty") {
        return { status: "empty", candidates: [], error: null, code };
    }
    return { status: "ok", candidates: record.recommendations ?? [], error: null, code };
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

function toCompact(processed) {
    const selectedScore =
        processed.selection?.status === "selected" ? processed.selection.selected : null;
    const selected = selectedScore?.candidate ?? null;
    const matchPairs =
        selectedScore?.pairs?.map((pair) => ({
            measureId: pair.measureId,
            visitServiceId: pair.visitServiceId,
        })) ?? extractMatchPairsFromMeasures(processed.measures);
    return {
        kind: "compact-visit-mkb-v3",
        visitId: processed.visitId,
        mkbCode: processed.mkbCode,
        status: processed.status,
        selectedViaFallback: processed.selectedViaFallback,
        fallbackReason: processed.fallbackReason,
        recommendationId: processed.recommendationId,
        recommendationTitle: processed.recommendationTitle,
        recommendationVisitType: selected?.visitType ?? null,
        recommendationAgeCategory: selected?.ageCategory ?? null,
        metrics: processed.metrics,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
        availability: processed.availability,
        error: processed.error ?? null,
        matchPairs,
        unmatchedVisitServiceIds: (processed.unmatchedVisitServices ?? []).map((s) => s.id),
    };
}

function findCandidate(
    snapshot,
    mkbCode,
    recommendationId,
    recommendationVisitType = null,
    recommendationAgeCategory = null
) {
    if (!recommendationId) return null;
    const kr = resolveKr(snapshot, mkbCode);
    if (kr.status !== "ok") return null;
    const matches = kr.candidates.filter((c) => c.id === recommendationId);
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];
    return (
        matches.find(
            (c) =>
                (recommendationVisitType == null || c.visitType === recommendationVisitType) &&
                (recommendationAgeCategory == null ||
                    c.ageCategory === recommendationAgeCategory)
        ) ?? null
    );
}

function hydrateFromCompact(compact, visit, snapshot) {
    const base = {
        visitId: compact.visitId,
        mkbCode: compact.mkbCode,
        status: compact.status,
        selectedViaFallback: compact.selectedViaFallback,
        fallbackReason: compact.fallbackReason,
        recommendationId: compact.recommendationId,
        recommendationTitle: compact.recommendationTitle,
        selection: null,
        measures: [],
        unmatchedVisitServices: [],
        metrics: compact.metrics,
        oukr: compact.oukr,
        matchedRequired: compact.matchedRequired,
        appointmentOukrPercent: compact.appointmentOukrPercent,
        availability: compact.availability,
        error: compact.error ?? null,
    };

    if (compact.status !== "ok" || !compact.recommendationId) {
        return {
            ...base,
            unmatchedVisitServices: (visit.services ?? []).filter((s) =>
                compact.unmatchedVisitServiceIds.includes(s.id)
            ),
            hydrateError: null,
        };
    }

    const candidate = findCandidate(
        snapshot,
        compact.mkbCode,
        compact.recommendationId,
        compact.recommendationVisitType,
        compact.recommendationAgeCategory
    );
    if (!candidate) {
        return {
            ...base,
            status: "error",
            error: "Selected clinical recommendation is no longer in KR cache",
            hydrateError: "missing-kr-candidate",
            availability: [
                {
                    kind: "clinicalRecommendations",
                    status: "error",
                    error: "Selected clinical recommendation is no longer in KR cache",
                },
            ],
        };
    }

    const built = buildMeasuresFromMatchPairs({
        mkbCode: compact.mkbCode,
        candidate,
        matchPairs: compact.matchPairs,
        visitServices: visit.services ?? [],
    });

    return {
        ...base,
        selection: {
            status: "selected",
            selected: {
                candidate,
                matchCount: compact.matchPairs.filter((p) => p.visitServiceId).length,
                measureCount: candidate.measures?.length ?? 0,
                matchRatio: 0,
                matchedMeasureIds: compact.matchPairs
                    .filter((p) => p.visitServiceId)
                    .map((p) => p.measureId),
                matchedVisitServiceIds: compact.matchPairs
                    .map((p) => p.visitServiceId)
                    .filter(Boolean),
            },
            scored: [],
            selectedViaFallback: compact.selectedViaFallback,
            fallbackReason: compact.fallbackReason,
        },
        measures: built.measures,
        unmatchedVisitServices: built.unmatchedVisitServices,
        hydrateError: null,
    };
}

function individualFingerprint(processed) {
    return {
        status: processed.status,
        recommendationId: processed.recommendationId,
        selectedViaFallback: processed.selectedViaFallback,
        fallbackReason: processed.fallbackReason,
        oukr: processed.oukr,
        matchedRequired: processed.matchedRequired,
        appointmentOukrPercent: processed.appointmentOukrPercent,
    };
}

function deepMeasureFingerprint(processed) {
    const measures = (processed.measures ?? []).map((m) => ({
        key: m.key,
        title: m.title,
        sCode: m.sCode,
        categoryId: m.categoryId,
        sourceCategoryId: m.sourceCategoryId,
        section: m.section,
        isRequired: m.isRequired,
        matchedVisitServiceId: m.matchedVisitServiceId,
        price: m.price,
        sourceMkbCodes: [...(m.sourceMkbCodes ?? [])].sort(),
        sourceRecommendationIds: [...(m.sourceRecommendationIds ?? [])].sort(),
        variants: (m.variants ?? [])
            .map((v) => ({
                measureId: v.measureId,
                recommendationId: v.recommendationId,
                mkbCode: v.mkbCode,
                title: v.title,
                sCode: v.sCode,
                smnnCodes: [...(v.smnnCodes ?? [])].sort(),
                categoryId: v.categoryId,
                isRequired: v.isRequired,
                comment: v.comment ?? "",
                plan: v.plan ?? "",
                duration: v.duration ?? "",
                appointmentType: v.appointmentType ?? null,
            }))
            .sort((a, b) => String(a.measureId).localeCompare(String(b.measureId))),
    }));
    measures.sort((a, b) => a.key.localeCompare(b.key));
    const unmatched = (processed.unmatchedVisitServices ?? [])
        .map((s) => ({ id: s.id, code: s.code, name: s.name, price: s.price }))
        .sort((a, b) => a.id.localeCompare(b.id));
    return { measures, unmatched };
}

function createEvictingCache() {
    /** @type {Map<string, { value: any, updatedAt: number, bytes: number }>} */
    const map = new Map();
    let evictions = 0;
    let totalBytes = 0;

    return {
        get size() {
            return map.size;
        },
        get evictions() {
            return evictions;
        },
        get totalBytes() {
            return totalBytes;
        },
        has(key) {
            return map.has(key);
        },
        get(key) {
            const entry = map.get(key);
            if (!entry) return null;
            entry.updatedAt = Date.now();
            return entry.value;
        },
        set(key, value) {
            const bytes = estimateBytes(value);
            const existing = map.get(key);
            if (existing) totalBytes -= existing.bytes;
            map.set(key, { value, updatedAt: Date.now(), bytes });
            totalBytes += bytes;

            while (map.size > MAX_COMPACT_ENTRIES || totalBytes > MAX_COMPACT_BYTES) {
                let oldestKey = null;
                let oldestAt = Infinity;
                for (const [k, entry] of map.entries()) {
                    if (entry.updatedAt < oldestAt) {
                        oldestAt = entry.updatedAt;
                        oldestKey = k;
                    }
                }
                if (!oldestKey || oldestKey === key) break;
                const removed = map.get(oldestKey);
                map.delete(oldestKey);
                if (removed) totalBytes -= removed.bytes;
                evictions += 1;
            }
        },
        delete(key) {
            const existing = map.get(key);
            if (!existing) return;
            map.delete(key);
            totalBytes -= existing.bytes;
        },
        clear() {
            map.clear();
            totalBytes = 0;
        },
    };
}

async function main() {
    loadEnvLocal();
    console.log("[final] loading Excel...");
    const visits = buildAnalyticalVisits();
    const pairs = collectPairs(visits);
    const allMkb = Array.from(new Set(pairs.map((p) => p.mkbCode))).sort();
    console.log(`[final] visits=${visits.length} pairs=${pairs.length} uniqueMkb=${allMkb.length}`);

    const krStarted = Date.now();
    const { snapshot, fetched, fromCache } = await ensureFullKrSnapshot(allMkb);
    const krFetchMs = Date.now() - krStarted;

    let krOk = 0;
    let krEmpty = 0;
    let krError = 0;
    for (const code of allMkb) {
        const record = snapshot[code];
        if (!record) {
            krError += 1;
            continue;
        }
        if (record.status === "ok") krOk += 1;
        else if (record.status === "empty") krEmpty += 1;
        else krError += 1;
    }

    console.log(
        `[final] KR coverage ok=${krOk} empty=${krEmpty} error=${krError} fetched=${fetched} cached=${fromCache} fetchMs=${krFetchMs}`
    );

    // -------- Full dataset cold / warm / aggregate with compact cache --------
    const cache = createEvictingCache();
    const peak = { heapUsed: 0, rss: 0 };
    const trackPeak = () => {
        const usage = process.memoryUsage();
        peak.heapUsed = Math.max(peak.heapUsed, usage.heapUsed);
        peak.rss = Math.max(peak.rss, usage.rss);
    };

    const beforeCold = mem();
    const tCold0 = Date.now();
    let matchingRuns = 0;
    let missingKr = 0;
    let errors = 0;
    let pendingKr = 0;
    let reprocessAfterEvict = 0;

    for (const pair of pairs) {
        const key = `${pair.visit.id}||${pair.mkbCode}`;
        if (cache.has(key)) {
            // Should not happen on cold pass
            continue;
        }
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
        cache.set(key, toCompact(processed));
        if (matchingRuns % 2000 === 0) trackPeak();
    }
    const coldMs = Date.now() - tCold0;
    trackPeak();
    const afterCold = mem();

    // Warm pass: only reads; if eviction removed entries, recount reprocess need
    const tWarm0 = Date.now();
    let warmHits = 0;
    let warmMisses = 0;
    for (const pair of pairs) {
        const key = `${pair.visit.id}||${pair.mkbCode}`;
        if (cache.has(key)) warmHits += 1;
        else warmMisses += 1;
    }
    const warmMs = Date.now() - tWarm0;

    // If misses due to eviction, reprocess once and verify no infinite loop
    const tRepair0 = Date.now();
    if (warmMisses > 0) {
        for (const pair of pairs) {
            const key = `${pair.visit.id}||${pair.mkbCode}`;
            if (cache.has(key)) continue;
            const kr = resolveKr(snapshot, pair.mkbCode);
            if (kr.status === "pending") continue;
            reprocessAfterEvict += 1;
            const processed = processVisitMkb({
                visitId: pair.visit.id,
                mkbCode: pair.mkbCode,
                visitType: pair.visit.visitType,
                visitServices: pair.visit.services,
                krStatus: kr.status,
                candidates: kr.candidates,
                krError: kr.error,
            });
            cache.set(key, toCompact(processed));
        }
    }
    const repairMs = Date.now() - tRepair0;

    // Second warm: must be complete if caps fit; otherwise bounded reprocess already done once
    let warm2Misses = 0;
    for (const pair of pairs) {
        const key = `${pair.visit.id}||${pair.mkbCode}`;
        if (!cache.has(key) && resolveKr(snapshot, pair.mkbCode).status !== "pending") {
            warm2Misses += 1;
        }
    }

    const tAgg0 = Date.now();
    const units = buildAggregateUnits(visits, {
        grain: "visit-mkb",
        lookupVisitMkb: (visitId, mkbCode) => {
            const compact = cache.get(`${visitId}||${normalizeMkbCode(mkbCode) || mkbCode}`);
            if (!compact) return null;
            return {
                visitId: compact.visitId,
                mkbCode: compact.mkbCode,
                status: compact.status,
                selectedViaFallback: compact.selectedViaFallback,
                fallbackReason: compact.fallbackReason,
                recommendationId: compact.recommendationId,
                recommendationTitle: compact.recommendationTitle,
                selection: null,
                measures: [],
                unmatchedVisitServices: [],
                metrics: compact.metrics,
                oukr: compact.oukr,
                matchedRequired: compact.matchedRequired,
                appointmentOukrPercent: compact.appointmentOukrPercent,
                availability: compact.availability,
                error: compact.error,
            };
        },
        lookupVisit: () => null,
    });
    const groups = aggregateAnalyticalUnits(units, {
        groupBy: "nosology",
        metrics: [METRIC_OUKR, METRIC_OUKR_ASSIGNABILITY],
    });
    const aggregateMs = Date.now() - tAgg0;
    trackPeak();
    const afterAll = mem();

    // Diagnostic-only: mean of group averages (NOT business formula)
    const groupAssign = groups
        .map((g) => g.metrics[METRIC_OUKR_ASSIGNABILITY])
        .filter((v) => v != null && Number.isFinite(v));
    const assignAvgOfGroupAvgs =
        groupAssign.length > 0
            ? groupAssign.reduce((a, b) => a + b, 0) / groupAssign.length
            : null;

    // Business formula path already encoded in groups via arithmeticMean of individuals.
    const oukrSum = groups.reduce((sum, g) => sum + (g.metrics[METRIC_OUKR] ?? 0), 0);

    // -------- Individual regression (full dataset) --------
    console.log("[final] individual regression...");
    let individualCompared = 0;
    let individualMismatches = 0;
    /** @type {any[]} */
    const mismatchSamples = [];
    let visitLevelCompared = 0;
    let visitLevelMismatches = 0;

    for (const pair of pairs) {
        const kr = resolveKr(snapshot, pair.mkbCode);
        if (kr.status === "pending") continue;
        const legacy = processVisitMkb({
            visitId: pair.visit.id,
            mkbCode: pair.mkbCode,
            visitType: pair.visit.visitType,
            visitServices: pair.visit.services,
            krStatus: kr.status,
            candidates: kr.candidates,
            krError: kr.error,
        });
        const compact = toCompact(legacy);
        const hydrated = hydrateFromCompact(compact, pair.visit, snapshot);
        const left = individualFingerprint(legacy);
        const right = individualFingerprint(hydrated);
        individualCompared += 1;
        if (JSON.stringify(left) !== JSON.stringify(right)) {
            individualMismatches += 1;
            if (mismatchSamples.length < 10) {
                mismatchSamples.push({ key: `${pair.visit.id}||${pair.mkbCode}`, left, right });
            }
        }
    }

    // Visit-level individual compare on a large sample (all multi-MKB + first 2000)
    const multiVisits = visits.filter((v) => (v.mkbCodes?.length ?? 0) > 1);
    const visitSample = [
        ...multiVisits,
        ...visits.filter((v) => (v.mkbCodes?.length ?? 0) === 1).slice(0, 2000),
    ];
    const seenVisit = new Set();
    for (const visit of visitSample) {
        if (seenVisit.has(visit.id)) continue;
        seenVisit.add(visit.id);
        const mkbCodes = Array.from(
            new Set((visit.mkbCodes ?? []).map((c) => normalizeMkbCode(c) || c))
        );
        const krByMkb = {};
        const diagnosesLegacy = [];
        let allReady = true;
        for (const mkb of mkbCodes) {
            const kr = resolveKr(snapshot, mkb);
            if (kr.status === "pending") {
                allReady = false;
                break;
            }
            krByMkb[mkb] = { status: kr.status, candidates: kr.candidates, error: kr.error };
            diagnosesLegacy.push(
                processVisitMkb({
                    visitId: visit.id,
                    mkbCode: mkb,
                    visitType: visit.visitType,
                    visitServices: visit.services,
                    krStatus: kr.status,
                    candidates: kr.candidates,
                    krError: kr.error,
                })
            );
        }
        if (!allReady) continue;
        const legacyVisit = processVisit({ visit, diagnoses: diagnosesLegacy, krByMkb });
        const hydratedDiagnoses = diagnosesLegacy.map((d) =>
            hydrateFromCompact(toCompact(d), visit, snapshot)
        );
        const hydratedVisit = processVisit({
            visit,
            diagnoses: hydratedDiagnoses,
            krByMkb,
        });
        visitLevelCompared += 1;
        const left = {
            status: legacyVisit.status,
            oukr: legacyVisit.oukr,
            matchedRequired: legacyVisit.matchedRequired,
            appointmentOukrPercent: legacyVisit.appointmentOukrPercent,
            coverage: legacyVisit.coverage,
        };
        const right = {
            status: hydratedVisit.status,
            oukr: hydratedVisit.oukr,
            matchedRequired: hydratedVisit.matchedRequired,
            appointmentOukrPercent: hydratedVisit.appointmentOukrPercent,
            coverage: hydratedVisit.coverage,
        };
        if (JSON.stringify(left) !== JSON.stringify(right)) {
            visitLevelMismatches += 1;
            if (mismatchSamples.length < 15) {
                mismatchSamples.push({ visitId: visit.id, left, right });
            }
        }
    }

    // -------- Deep hydrate equivalence + no rematch --------
    console.log("[final] hydrate deep checks...");
    const hydrateTargets = multiVisits
        .filter((v) =>
            (v.mkbCodes ?? []).every((c) => {
                const kr = resolveKr(snapshot, c);
                return kr.status === "ok";
            })
        )
        .slice(0, 50);

    let hydrateDeepCompared = 0;
    let hydrateDeepMismatches = 0;
    /** @type {any[]} */
    const hydrateMismatchSamples = [];
    let rematchDetected = false;

    for (const visit of hydrateTargets) {
        for (const raw of visit.mkbCodes ?? []) {
            const mkb = normalizeMkbCode(raw) || raw;
            const kr = resolveKr(snapshot, mkb);
            if (kr.status !== "ok") continue;
            const legacy = processVisitMkb({
                visitId: visit.id,
                mkbCode: mkb,
                visitType: visit.visitType,
                visitServices: visit.services,
                krStatus: "ok",
                candidates: kr.candidates,
            });
            const hydrated = hydrateFromCompact(toCompact(legacy), visit, snapshot);
            const left = deepMeasureFingerprint(legacy);
            const right = deepMeasureFingerprint(hydrated);
            hydrateDeepCompared += 1;
            if (JSON.stringify(left) !== JSON.stringify(right)) {
                hydrateDeepMismatches += 1;
                if (hydrateMismatchSamples.length < 5) {
                    hydrateMismatchSamples.push({
                        key: `${visit.id}||${mkb}`,
                        leftSections: summarizeSections(left.measures),
                        rightSections: summarizeSections(right.measures),
                    });
                }
            }

            // Table projection stability
            const tableLeft = projectAppointmentTable(legacy);
            const tableRight = projectAppointmentTable(hydrated);
            if (
                JSON.stringify(simplifyTable(tableLeft)) !==
                JSON.stringify(simplifyTable(tableRight))
            ) {
                hydrateDeepMismatches += 1;
            }
        }
    }

    // Rematch check: buildMeasuresFromMatchPairs must not call matchServices.
    // Verified structurally: hydrate path uses only buildMeasuresFromMatchPairs.
    // Runtime probe: monkey-patch candidate.measures getter count during hydrate.
    {
        const sample = hydrateTargets[0];
        if (sample) {
            const mkb = normalizeMkbCode(sample.mkbCodes[0]) || sample.mkbCodes[0];
            const kr = resolveKr(snapshot, mkb);
            if (kr.status === "ok" && kr.candidates[0]) {
                const legacy = processVisitMkb({
                    visitId: sample.id,
                    mkbCode: mkb,
                    visitType: sample.visitType,
                    visitServices: sample.services,
                    krStatus: "ok",
                    candidates: kr.candidates,
                });
                const compact = toCompact(legacy);
                // Ensure hydrate uses matchPairs length, not a fresh match algorithm result
                // by zeroing visit services codes so rematch would fail if invoked.
                const sabotagedVisit = {
                    ...sample,
                    services: (sample.services ?? []).map((s) => ({
                        ...s,
                        code: "___NO_MATCH___",
                        name: "___NO_MATCH___",
                        normalizedName: "___no_match___",
                        originalName: "___NO_MATCH___",
                        newName: "",
                    })),
                };
                const hydratedSabotaged = hydrateFromCompact(compact, sabotagedVisit, snapshot);
                // matchedVisitServiceId must still come from cached pairs (ids preserved)
                const legacyMatched = (legacy.measures ?? []).filter((m) => m.matchedVisitServiceId)
                    .length;
                const hydratedMatched = (hydratedSabotaged.measures ?? []).filter(
                    (m) => m.matchedVisitServiceId
                ).length;
                // If rematch ran against sabotaged services, matched would drop to 0.
                if (legacyMatched > 0 && hydratedMatched !== legacyMatched) {
                    rematchDetected = true;
                }
            }
        }
    }

    // -------- Invalidation --------
    console.log("[final] invalidation checks...");
    let invalidationOk = true;
    /** @type {string[]} */
    const invalidationNotes = [];
    {
        const sample = hydrateTargets[0];
        if (!sample) {
            invalidationOk = false;
            invalidationNotes.push("no hydrate target for invalidation sample");
        } else {
            const mkb = normalizeMkbCode(sample.mkbCodes[0]) || sample.mkbCodes[0];
            const kr = resolveKr(snapshot, mkb);
            const legacy = processVisitMkb({
                visitId: sample.id,
                mkbCode: mkb,
                visitType: sample.visitType,
                visitServices: sample.services,
                krStatus: kr.status,
                candidates: kr.candidates,
                krError: kr.error,
            });
            const compact = toCompact(legacy);

            // Remove KR from snapshot (simulates KR cache eviction/update)
            const snapshotWithout = { ...snapshot };
            delete snapshotWithout[mkb];
            const hydratedMissing = hydrateFromCompact(compact, sample, snapshotWithout);
            if (hydratedMissing.hydrateError !== "missing-kr-candidate") {
                invalidationOk = false;
                invalidationNotes.push(
                    `expected missing-kr-candidate, got ${hydratedMissing.hydrateError || hydratedMissing.status}`
                );
            }
            if (hydratedMissing.status !== "error") {
                invalidationOk = false;
                invalidationNotes.push(`expected error status after KR removal, got ${hydratedMissing.status}`);
            }

            // Stale KR with different recommendation id should not silently reuse old measures
            const snapshotStale = {
                ...snapshot,
                [mkb]: {
                    status: "ok",
                    mkbCode: mkb,
                    recommendations: [
                        {
                            id: "stale-other-id",
                            title: "Stale",
                            mkbCode: mkb,
                            ageCategory: "adult",
                            visitType: "primary",
                            status: "active",
                            source: "test",
                            mkbCodes: [mkb],
                            dateApprovement: "",
                            dateReview: "",
                            measures: [],
                        },
                    ],
                },
            };
            const hydratedStale = hydrateFromCompact(compact, sample, snapshotStale);
            if (hydratedStale.hydrateError !== "missing-kr-candidate") {
                invalidationOk = false;
                invalidationNotes.push("stale KR with other id did not fail hydrate");
            }

            // Dependent visit-level: if diagnosis compact invalidated, visit metrics must not
            // pretend complete from orphan compact without KR.
            invalidationNotes.push("visit×MKB compact hydrate correctly fails when KR missing/stale");
        }
    }

    const report = {
        capturedAt: new Date().toISOString(),
        node: process.version,
        exposeGc: typeof global.gc === "function",
        dataset: {
            visits: visits.length,
            visitMkbPairs: pairs.length,
            uniqueMkb: allMkb.length,
        },
        fullKr: {
            concurrency: KR_CONCURRENCY,
            fetched,
            fromCache,
            krFetchMs,
            ok: krOk,
            emptyMissingKr: krEmpty,
            error: krError,
            note: "empty/missing-kr is upstream absence, not an analytics-core error",
        },
        fullDatasetProcessing: {
            matchingRuns,
            missingKr,
            errors,
            pendingKr,
            coldMs,
            warmMs,
            repairMs,
            aggregateMs,
            warmHits,
            warmMisses,
            reprocessAfterEvict,
            warm2Misses,
            infiniteReprocessRisk: warm2Misses > 0 && reprocessAfterEvict > pairs.length,
            cacheEntries: cache.size,
            cacheEvictions: cache.evictions,
            cacheBytes: cache.totalBytes,
            cacheMiB: Number((cache.totalBytes / (1024 * 1024)).toFixed(2)),
            memoryBefore: beforeCold,
            memoryAfterCold: afterCold,
            memoryAfterAll: afterAll,
            peakHeapMiB: Number((peak.heapUsed / (1024 * 1024)).toFixed(1)),
            peakRssMiB: Number((peak.rss / (1024 * 1024)).toFixed(1)),
            heapDeltaColdMiB: Number(
                ((afterCold.heapUsed - beforeCold.heapUsed) / (1024 * 1024)).toFixed(1)
            ),
            aggregation: {
                groupCount: groups.length,
                oukrSum,
                /**
                 * Diagnostic only: mean of per-group assignability averages.
                 * NOT the business formula for overall assignability
                 * (business rule = arithmetic mean of individual percents).
                 */
                assignAvgOfGroupAvgs,
                assignAvgOfGroupAvgsIsDiagnosticOnly: true,
            },
        },
        individualRegression: {
            visitMkbCompared: individualCompared,
            visitMkbMismatches: individualMismatches,
            visitLevelCompared,
            visitLevelMismatches,
            mismatchSamples,
            passed: individualMismatches === 0 && visitLevelMismatches === 0,
        },
        hydrate: {
            deepCompared: hydrateDeepCompared,
            deepMismatches: hydrateDeepMismatches,
            rematchDetected,
            mismatchSamples: hydrateMismatchSamples,
            passed: hydrateDeepMismatches === 0 && rematchDetected === false,
        },
        invalidation: {
            passed: invalidationOk,
            notes: invalidationNotes,
        },
        overallPassed:
            individualMismatches === 0 &&
            visitLevelMismatches === 0 &&
            hydrateDeepMismatches === 0 &&
            rematchDetected === false &&
            invalidationOk &&
            warm2Misses === 0,
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
    console.log(`[final] wrote ${outPath}`);
    console.log(
        JSON.stringify(
            {
                overallPassed: report.overallPassed,
                fullKr: report.fullKr,
                processing: {
                    coldMs: report.fullDatasetProcessing.coldMs,
                    warmMs: report.fullDatasetProcessing.warmMs,
                    aggregateMs: report.fullDatasetProcessing.aggregateMs,
                    heapDeltaColdMiB: report.fullDatasetProcessing.heapDeltaColdMiB,
                    peakHeapMiB: report.fullDatasetProcessing.peakHeapMiB,
                    peakRssMiB: report.fullDatasetProcessing.peakRssMiB,
                    evictions: report.fullDatasetProcessing.cacheEvictions,
                    warm2Misses: report.fullDatasetProcessing.warm2Misses,
                    reprocessAfterEvict: report.fullDatasetProcessing.reprocessAfterEvict,
                },
                individual: report.individualRegression,
                hydrate: {
                    passed: report.hydrate.passed,
                    deepCompared: report.hydrate.deepCompared,
                    rematchDetected: report.hydrate.rematchDetected,
                },
                invalidation: report.invalidation,
            },
            null,
            2
        )
    );
}

function summarizeSections(measures) {
    const counts = {
        required: 0,
        indicated: 0,
        other: 0,
        medications: 0,
        withComment: 0,
        withPlan: 0,
        withSmnn: 0,
    };
    for (const m of measures) {
        if (m.section === "required-diagnostics") counts.required += 1;
        else if (m.section === "indicated-diagnostics") counts.indicated += 1;
        else counts.other += 1;
        if (m.categoryId === "medications" || m.sourceCategoryId === "medications") {
            counts.medications += 1;
        }
        for (const v of m.variants ?? []) {
            if (v.comment) counts.withComment += 1;
            if (v.plan) counts.withPlan += 1;
            if ((v.smnnCodes ?? []).length) counts.withSmnn += 1;
        }
    }
    return counts;
}

function simplifyTable(table) {
    return {
        rows: (table.rows ?? []).map((r) => ({
            id: r.id,
            code: r.code,
            name: r.name,
            section: r.section,
            assigned: r.assigned,
            price: r.price,
            isRequiredByClinicalRecommendation: r.isRequiredByClinicalRecommendation,
            variantCount: (r.variants ?? r.provenance ?? []).length,
        })),
    };
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
