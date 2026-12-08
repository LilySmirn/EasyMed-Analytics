/**
 * Capture Stage 1 regression baseline BEFORE analytical-core changes.
 *
 * Usage: node --env-file=.env.local scripts/capture-stage1-baseline.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { computeOukrContribution } from "../src/lib/analytics/oukr/computeContribution.js";
import { computeRequiredDiagnosticsStats } from "../src/lib/analytics/oukr/requiredDiagnosticsStats.js";
import { buildAppointmentTable } from "../src/lib/clinicalRecommendations/buildAppointmentTable.js";
import { selectBestRecommendation } from "../src/lib/clinicalRecommendations/selectRecommendation.js";
import { normalizeUpstreamRecommendations } from "../src/lib/clinicalRecommendations/normalizeUpstream.js";
import { normalizeMkbCode } from "../src/lib/clinicalRecommendations/normalizeText.js";
import { arithmeticMean } from "../src/lib/analytics/aggregation/arithmeticMean.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outPath = path.join(root, "tmp", "stage1-baseline.json");

const username = process.env.EASYMED_API_USERNAME?.trim();
const password = process.env.EASYMED_API_PASSWORD?.trim();

function asString(value) {
    if (value == null) return "";
    return String(value).trim();
}

function asNumber(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const parsed = Number(String(value).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
}

function money(value) {
    if (value == null) return null;
    return String(value);
}

function readSheet(workbook, name) {
    const sheet = workbook.Sheets[name];
    if (!sheet) throw new Error(`Missing sheet ${name}`);
    return XLSX.utils.sheet_to_json(sheet, { defval: null });
}

function loadOrg(fileName, organizationKey, organizationId) {
    const filePath = path.join(root, "data", "clinic-import", fileName);
    const buf = fs.readFileSync(filePath);
    const workbook = XLSX.read(buf, { type: "buffer", cellDates: false });
    return {
        organizationKey,
        organizationId,
        visits: readSheet(workbook, "visit"),
        visitService: readSheet(workbook, "visit-service"),
        visitMkb: readSheet(workbook, "visit-mkb"),
        service: readSheet(workbook, "service"),
    };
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

function uniqueCodes(codes) {
    const seen = new Set();
    const out = [];
    for (const raw of codes) {
        const code = asString(raw);
        if (!code || seen.has(code)) continue;
        seen.add(code);
        out.push(code);
    }
    return out;
}

async function fetchKr(code) {
    const url = new URL("https://easymed.pro/php/API/get-mkb.php");
    url.searchParams.set("code", code);
    url.searchParams.set("username", username);
    url.searchParams.set("password", password);
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) {
        return { status: "error", mkbCode: code, error: `HTTP ${response.status}` };
    }
    const json = await response.json();
    const recommendations = normalizeUpstreamRecommendations(json, code);
    return {
        status: recommendations.length > 0 ? "ok" : "empty",
        data: { code, recommendations },
    };
}

async function main() {
    if (!username || !password) {
        throw new Error("EASYMED_API_USERNAME / EASYMED_API_PASSWORD required");
    }

    const orgs = [
        loadOrg("organization1.xlsx", "organization1", "org1"),
        loadOrg("organization2.xlsx", "organization2", "org2"),
    ];

    /** @type {Array<{id:string, visitType:string|null, mkbCodes:string[], services:any[], organizationKey:string}>} */
    const analytical = [];

    for (const org of orgs) {
        const servicesById = new Map();
        for (const row of org.service) {
            const sourceId = asString(row.id);
            if (!sourceId) continue;
            servicesById.set(scoped(org.organizationId, sourceId), {
                id: scoped(org.organizationId, sourceId),
                sourceId,
                name: asString(row.name),
                normalizedName: asString(row["нормализация"]),
                newName: asString(row.new_name),
                code: asString(row.code),
                price: asNumber(row.price),
            });
        }

        const mkbByVisit = new Map();
        for (const row of org.visitMkb) {
            const visitSourceId = asString(row.id);
            const codeMkb = asString(row.codeMkb);
            if (!visitSourceId || !codeMkb) continue;
            const visitId = scoped(org.organizationId, visitSourceId);
            if (!mkbByVisit.has(visitId)) mkbByVisit.set(visitId, []);
            mkbByVisit.get(visitId).push(codeMkb);
        }

        const svcByVisit = new Map();
        for (const row of org.visitService) {
            const visitSourceId = asString(row.visitID);
            const serviceSourceId = asString(row.serviceID);
            if (!visitSourceId || !serviceSourceId) continue;
            const visitId = scoped(org.organizationId, visitSourceId);
            if (!svcByVisit.has(visitId)) svcByVisit.set(visitId, []);
            svcByVisit.get(visitId).push({
                serviceSourceId,
                serviceId: scoped(org.organizationId, serviceSourceId),
                price: asNumber(row.price),
                qty: asNumber(row.qty),
                totalPrice: asNumber(row.totalPrice),
            });
        }

        for (const row of org.visits) {
            const sourceId = asString(row.id);
            if (!sourceId) continue;
            const id = scoped(org.organizationId, sourceId);
            const mkbCodes = uniqueCodes(mkbByVisit.get(id) ?? []);
            if (mkbCodes.length === 0) continue;

            const visitServices = svcByVisit.get(id) ?? [];
            const services = visitServices.map((item, index) => {
                const service = servicesById.get(item.serviceId);
                const originalName = service?.name || "";
                const normalizedName = service?.normalizedName || "";
                const newName = service?.newName || "";
                const display = newName || normalizedName || originalName || `Услуга ${item.serviceSourceId}`;
                const linePrice =
                    item.totalPrice != null
                        ? item.totalPrice
                        : item.price != null && item.qty != null
                          ? item.price * item.qty
                          : item.price ?? service?.price ?? null;
                return {
                    id: `${id}-${item.serviceSourceId}-${index}`,
                    serviceId: item.serviceId,
                    code: service?.code || item.serviceSourceId,
                    name: display,
                    originalName,
                    normalizedName,
                    newName,
                    price: money(linePrice),
                };
            });

            analytical.push({
                id,
                visitType: mapVisitType(row.type),
                mkbCodes,
                services,
                organizationKey: org.organizationKey,
            });
        }
    }

    const multi = analytical.filter((v) => v.mkbCodes.length >= 2);
    const single = analytical.filter((v) => v.mkbCodes.length === 1);
    const sample = [
        ...multi.filter((v) => v.services.length > 0).slice(0, 4),
        ...multi.filter((v) => v.services.length === 0).slice(0, 1),
        ...single.filter((v) => v.services.length > 0).slice(0, 3),
    ].slice(0, 8);

    const krCache = new Map();
    async function getKr(code) {
        const normalized = normalizeMkbCode(code) || code;
        if (krCache.has(normalized)) return krCache.get(normalized);
        const result = await fetchKr(normalized);
        krCache.set(normalized, result);
        await new Promise((r) => setTimeout(r, 120));
        return result;
    }

    const visitBaselines = [];

    for (const visit of sample) {
        const perMkb = [];
        const selectedByMkb = [];

        for (const mkbCode of visit.mkbCodes) {
            const kr = await getKr(mkbCode);
            const contribution = computeOukrContribution({
                mkbCode,
                visitType: visit.visitType,
                visitServices: visit.services,
                krStatus: kr.status === "ok" || kr.status === "empty" ? kr.status : "error",
                candidates: kr.status === "ok" || kr.status === "empty" ? kr.data.recommendations : [],
                krError: kr.status === "error" ? kr.error : null,
            });

            let selection = null;
            if (kr.status === "ok" || kr.status === "empty") {
                selection = selectBestRecommendation({
                    candidates: kr.data.recommendations,
                    visitServices: visit.services,
                    visitType: visit.visitType,
                });
                selectedByMkb.push({ mkbCode, selection });
            }

            const stats =
                selection && selection.status === "selected"
                    ? computeRequiredDiagnosticsStats(mkbCode, selection, visit.services)
                    : null;

            perMkb.push({
                mkbCode,
                krStatus: kr.status,
                contribution,
                stats,
                recommendationId: contribution.recommendationId,
                recommendationTitle: contribution.recommendationTitle,
            });
        }

        const table =
            selectedByMkb.length > 0
                ? buildAppointmentTable({ selectedByMkb, visitServices: visit.services })
                : { rows: [], unresolvedMkb: [] };

        const requiredRows = table.rows.filter(
            (row) => row.isClinicalRecommendation && row.section === "required-diagnostics"
        );
        const matchedRequired = requiredRows.filter((row) => row.matchedVisitServiceId).length;

        visitBaselines.push({
            visitId: visit.id,
            organizationKey: visit.organizationKey,
            visitType: visit.visitType,
            mkbCodes: visit.mkbCodes,
            serviceCount: visit.services.length,
            perMkb,
            visitLevelFromTable: {
                oukr: requiredRows.length,
                matchedRequired,
                appointmentOukrPercent:
                    requiredRows.length > 0
                        ? (Math.min(matchedRequired, requiredRows.length) / requiredRows.length) * 100
                        : null,
                requiredNames: requiredRows.map((row) => ({
                    name: row.name,
                    code: row.code,
                    matched: Boolean(row.matchedVisitServiceId),
                })),
            },
        });
    }

    const nosologyCodes = Array.from(
        new Set(sample.flatMap((visit) => visit.mkbCodes.map((c) => normalizeMkbCode(c) || c)))
    ).slice(0, 5);

    const nosologyBaselines = [];
    for (const mkbCode of nosologyCodes) {
        const related = analytical
            .filter((visit) =>
                visit.mkbCodes.some((code) => (normalizeMkbCode(code) || code) === mkbCode)
            )
            .slice(0, 25);

        const percents = [];
        let oukrSum = 0;
        let ok = 0;
        let missing = 0;
        let error = 0;

        for (const visit of related) {
            const kr = await getKr(mkbCode);
            const contribution = computeOukrContribution({
                mkbCode,
                visitType: visit.visitType,
                visitServices: visit.services,
                krStatus: kr.status === "ok" || kr.status === "empty" ? kr.status : "error",
                candidates: kr.status === "ok" || kr.status === "empty" ? kr.data.recommendations : [],
                krError: kr.status === "error" ? kr.error : null,
            });
            if (contribution.status === "ok") {
                ok += 1;
                oukrSum += contribution.oukr ?? 0;
                if (contribution.appointmentOukrPercent != null) {
                    percents.push(contribution.appointmentOukrPercent);
                }
            } else if (contribution.status === "missing-kr") {
                missing += 1;
            } else if (contribution.status === "error") {
                error += 1;
            }
        }

        nosologyBaselines.push({
            mkbCode,
            sampleVisitCount: related.length,
            ok,
            missing,
            error,
            oukrSum,
            assignedOUKRAvg: arithmeticMean(percents),
        });
    }

    const payload = {
        capturedAt: new Date().toISOString(),
        purpose: "Stage 1 regression baseline before analytics core refactor",
        note: "perMkb uses computeOukrContribution; visitLevelFromTable uses multi-MKB buildAppointmentTable",
        visitBaselines,
        nosologyBaselines,
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
    console.log(`Wrote ${outPath}`);
    console.log(
        JSON.stringify(
            {
                visits: visitBaselines.map((v) => ({
                    id: v.visitId,
                    mkb: v.mkbCodes,
                    services: v.serviceCount,
                    perMkb: v.perMkb.map((p) => ({
                        mkb: p.mkbCode,
                        status: p.contribution.status,
                        oukr: p.contribution.oukr,
                        matched: p.contribution.matchedRequired,
                        pct: p.contribution.appointmentOukrPercent,
                        kr: p.recommendationId,
                    })),
                    visitLevel: {
                        oukr: v.visitLevelFromTable.oukr,
                        matched: v.visitLevelFromTable.matchedRequired,
                        pct: v.visitLevelFromTable.appointmentOukrPercent,
                    },
                })),
                nosologies: nosologyBaselines,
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
