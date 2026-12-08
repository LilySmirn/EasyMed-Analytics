/**
 * Recompute baseline visits through the new processVisit core and compare.
 * Usage: node scripts/compare-stage1-baseline.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { processVisit } from "../src/lib/analytics/process/processVisit.js";
import { normalizeUpstreamRecommendations } from "../src/lib/clinicalRecommendations/normalizeUpstream.js";
import { normalizeMkbCode } from "../src/lib/clinicalRecommendations/normalizeText.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const baselinePath = path.join(root, "tmp", "stage1-baseline.json");

const username = process.env.EASYMED_API_USERNAME?.trim();
const password = process.env.EASYMED_API_PASSWORD?.trim();

function asString(value) {
    return value == null ? "" : String(value).trim();
}

function asNumber(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const parsed = Number(String(value).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
}

function money(value) {
    return value == null ? null : String(value);
}

function readSheet(workbook, name) {
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: null });
}

function scoped(organizationId, sourceId) {
    return `${organizationId}:${sourceId}`;
}

function mapVisitType(raw) {
    const value = asString(raw).toLowerCase();
    if (value === "primary") return "primary";
    if (value === "repeated" || value === "repeat") return "repeated";
    return value || null;
}

async function fetchKr(code) {
    const url = new URL("https://easymed.pro/php/API/get-mkb.php");
    url.searchParams.set("code", code);
    url.searchParams.set("username", username);
    url.searchParams.set("password", password);
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) return { status: "error", error: `HTTP ${response.status}`, candidates: [] };
    const json = await response.json();
    const recommendations = normalizeUpstreamRecommendations(json, code);
    return {
        status: recommendations.length > 0 ? "ok" : "empty",
        candidates: recommendations,
    };
}

function loadVisit(visitId) {
    const [organizationId, sourceId] = visitId.split(":");
    const organizationKey = organizationId === "org1" ? "organization1" : "organization2";
    const fileName = `${organizationKey}.xlsx`;
    const filePath = path.join(root, "data", "clinic-import", fileName);
    const workbook = XLSX.read(fs.readFileSync(filePath), { type: "buffer", cellDates: false });
    const visits = readSheet(workbook, "visit");
    const visitMkb = readSheet(workbook, "visit-mkb");
    const visitService = readSheet(workbook, "visit-service");
    const service = readSheet(workbook, "service");

    const servicesById = new Map();
    for (const row of service) {
        const id = asString(row.id);
        if (!id) continue;
        servicesById.set(scoped(organizationId, id), {
            code: asString(row.code),
            name: asString(row.name),
            normalizedName: asString(row["нормализация"]),
            newName: asString(row.new_name),
            price: asNumber(row.price),
        });
    }

    const visitRow = visits.find((row) => asString(row.id) === sourceId);
    if (!visitRow) throw new Error(`Visit ${visitId} not found`);

    const mkbCodes = [];
    for (const row of visitMkb) {
        if (asString(row.id) !== sourceId) continue;
        const code = asString(row.codeMkb);
        if (code && !mkbCodes.includes(code)) mkbCodes.push(code);
    }

    const services = [];
    let index = 0;
    for (const row of visitService) {
        if (asString(row.visitID) !== sourceId) continue;
        const serviceSourceId = asString(row.serviceID);
        const serviceId = scoped(organizationId, serviceSourceId);
        const meta = servicesById.get(serviceId);
        const originalName = meta?.name || "";
        const normalizedName = meta?.normalizedName || "";
        const newName = meta?.newName || "";
        const linePrice =
            asNumber(row.totalPrice) ??
            (asNumber(row.price) != null && asNumber(row.qty) != null
                ? asNumber(row.price) * asNumber(row.qty)
                : asNumber(row.price) ?? meta?.price ?? null);
        services.push({
            id: `${visitId}-${serviceSourceId}-${index}`,
            serviceId,
            code: meta?.code || serviceSourceId,
            name: newName || normalizedName || originalName || `Услуга ${serviceSourceId}`,
            originalName,
            normalizedName,
            newName,
            price: money(linePrice),
        });
        index += 1;
    }

    return {
        id: visitId,
        visitType: mapVisitType(visitRow.type),
        dateIso: null,
        employeeId: null,
        organizationKey,
        mkbCodes,
        services,
    };
}

function sameNumber(a, b) {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    return Math.abs(Number(a) - Number(b)) < 1e-9;
}

async function main() {
    if (!username || !password) throw new Error("Missing API credentials");
    const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
    const krCache = new Map();

    async function getKr(code) {
        const normalized = normalizeMkbCode(code) || code;
        if (!krCache.has(normalized)) {
            krCache.set(normalized, await fetchKr(normalized));
            await new Promise((r) => setTimeout(r, 100));
        }
        return krCache.get(normalized);
    }

    const diffs = [];

    for (const sample of baseline.visitBaselines) {
        const visit = loadVisit(sample.visitId);
        /** @type {Record<string, any>} */
        const krByMkb = {};
        for (const mkbCode of visit.mkbCodes) {
            const normalized = normalizeMkbCode(mkbCode) || mkbCode;
            const kr = await getKr(mkbCode);
            krByMkb[normalized] = {
                status: kr.status,
                candidates: kr.candidates ?? [],
                error: kr.error ?? null,
            };
        }

        const processed = processVisit({ visit, krByMkb });

        for (const old of sample.perMkb) {
            const normalized = normalizeMkbCode(old.mkbCode) || old.mkbCode;
            const neu = processed.diagnoses.find(
                (item) => item.mkbCode === normalized || item.mkbCode === old.mkbCode
            );
            const oldC = old.contribution;
            const pair = {
                visitId: sample.visitId,
                mkbCode: old.mkbCode,
                old: {
                    status: oldC.status,
                    oukr: oldC.oukr,
                    matched: oldC.matchedRequired,
                    pct: oldC.appointmentOukrPercent,
                    kr: oldC.recommendationId,
                },
                neu: neu
                    ? {
                          status: neu.status,
                          oukr: neu.oukr,
                          matched: neu.matchedRequired,
                          pct: neu.appointmentOukrPercent,
                          kr: neu.recommendationId,
                      }
                    : null,
            };

            const mismatch =
                !neu ||
                pair.old.status !== pair.neu.status ||
                !sameNumber(pair.old.oukr, pair.neu.oukr) ||
                !sameNumber(pair.old.matched, pair.neu.matched) ||
                !sameNumber(pair.old.pct, pair.neu.pct) ||
                pair.old.kr !== pair.neu.kr;

            if (mismatch) diffs.push({ level: "visit-mkb", ...pair });
        }

        const allOk = sample.perMkb.every((item) => item.contribution.status === "ok");
        const expectedVisit = allOk
            ? {
                  oukr: sample.visitLevelFromTable.oukr,
                  matched: sample.visitLevelFromTable.matchedRequired,
                  pct: sample.visitLevelFromTable.appointmentOukrPercent,
              }
            : { oukr: null, matched: null, pct: null };

        const actualVisit = {
            oukr: processed.oukr,
            matched: processed.matchedRequired,
            pct: processed.appointmentOukrPercent,
            status: processed.status,
        };

        if (
            !sameNumber(expectedVisit.oukr, actualVisit.oukr) ||
            !sameNumber(expectedVisit.matched, actualVisit.matched) ||
            !sameNumber(expectedVisit.pct, actualVisit.pct)
        ) {
            diffs.push({
                level: "visit",
                visitId: sample.visitId,
                expectedVisit,
                actualVisit,
                note: allOk
                    ? "all MKB ok → compare to table rollup"
                    : "incomplete KR → visit metrics must be null",
            });
        }
    }

    const out = {
        comparedAt: new Date().toISOString(),
        baselineCapturedAt: baseline.capturedAt,
        visitsCompared: baseline.visitBaselines.length,
        diffs,
    };
    const outPath = path.join(root, "tmp", "stage1-baseline-compare.json");
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    if (diffs.length > 0) process.exitCode = 1;
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
