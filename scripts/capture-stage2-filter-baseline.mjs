/**
 * Stage 2 filter parity snapshot on real Excel data (no TS path aliases).
 * Usage: load .env.local into env, then `node scripts/capture-stage2-filter-baseline.mjs`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { selectAnalyticalVisits } from "../src/lib/analytics/filters/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outPath = path.join(root, "tmp", "stage2-filter-baseline.json");

function asString(value) {
    return value == null ? "" : String(value).trim();
}

function readSheet(workbook, name) {
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: null });
}

function scoped(organizationId, sourceId) {
    return `${organizationId}:${sourceId}`;
}

function loadOrg(fileName, organizationKey, organizationId) {
    const filePath = path.join(root, "data", "clinic-import", fileName);
    const workbook = XLSX.read(fs.readFileSync(filePath), { type: "buffer", cellDates: false });
    return {
        organizationKey,
        organizationId,
        visits: readSheet(workbook, "visit"),
        visitMkb: readSheet(workbook, "visit-mkb"),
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

        const mkbByVisitSource = new Map();
        for (const row of org.visitMkb) {
            const visitSourceId = asString(row.id);
            const code = asString(row.codeMkb);
            if (!visitSourceId || !code) continue;
            if (!mkbByVisitSource.has(visitSourceId)) mkbByVisitSource.set(visitSourceId, []);
            const list = mkbByVisitSource.get(visitSourceId);
            if (!list.includes(code)) list.push(code);
        }

        for (const row of org.visits) {
            const sourceId = asString(row.id);
            const employeeSourceId = asString(row.employeeID);
            if (!sourceId || !employeeSourceId) continue;
            const mkbCodes = mkbByVisitSource.get(sourceId) ?? [];
            if (mkbCodes.length === 0) continue;

            const employee = employeesBySource.get(employeeSourceId);
            const dateIso = toDateIso(row.date);
            visits.push({
                id: scoped(org.organizationId, sourceId),
                visitType: asString(row.type) || null,
                type: asString(row.type) || "unknown",
                dateIso,
                employeeId: scoped(org.organizationId, employeeSourceId),
                organizationKey: org.organizationKey,
                specialty: employee?.position ?? null,
                mkbCodes,
            });
        }
    }

    return visits;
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

function hashIds(ids) {
    let hash = 0;
    for (const id of ids) {
        for (let i = 0; i < id.length; i += 1) {
            hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
        }
        hash = (hash * 31 + 7) >>> 0;
    }
    return `${ids.length}:${hash.toString(16)}`;
}

function main() {
    const visits = buildAnalyticalVisits();
    const scenarios = [
        { name: "all", filter: {} },
        { name: "oct", filter: { dateFrom: "2026-10-01", dateTo: "2026-10-31" } },
        { name: "org1-oct", filter: { branch: "Филиал 1", dateFrom: "2026-10-01", dateTo: "2026-10-31" } },
        { name: "org2-oct", filter: { branch: "Филиал 2", dateFrom: "2026-10-01", dateTo: "2026-10-31" } },
        { name: "both-orgs-oct", filter: { branch: "Филиал 1,Филиал 2", dateFrom: "2026-10-01", dateTo: "2026-10-31" } },
        { name: "primary-oct", filter: { type: "primary", dateFrom: "2026-10-01", dateTo: "2026-10-31" } },
        { name: "repeated-oct", filter: { type: "repeated", dateFrom: "2026-10-01", dateTo: "2026-10-31" } },
    ];

    const results = scenarios.map((scenario) => {
        const selected = selectAnalyticalVisits(visits, scenario.filter);
        const ids = [...selected.visitIds].sort();
        return {
            name: scenario.name,
            filter: scenario.filter,
            visitCount: ids.length,
            visitIdFingerprint: hashIds(ids),
            sampleIds: ids.slice(0, 15),
        };
    });

    const oct = selectAnalyticalVisits(visits, {
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
    }).visits;

    // Cross-org same source employee id check
    const org1Doctor = oct.find((v) => v.organizationKey === "organization1")?.employeeId;
    const sourceId = org1Doctor?.split(":")[1];
    const org2Twin = sourceId ? `org2:${sourceId}` : null;
    const doctorOnlyOrg1 = org1Doctor
        ? selectAnalyticalVisits(oct, { doctor: org1Doctor }).visits
        : [];
    const crossOrgLeak =
        org2Twin != null && doctorOnlyOrg1.some((visit) => visit.employeeId === org2Twin);

    // Multi-MKB nosology filter preserves other codes
    const multi = oct.find((visit) => visit.mkbCodes.length > 1);
    const nosologyFiltered = multi
        ? selectAnalyticalVisits(oct, { nosology: multi.mkbCodes[0] }).visits.find(
              (visit) => visit.id === multi.id
          )
        : null;

    // Boundary dates included
    const onFrom = oct.some((visit) => visit.dateIso === "2026-10-01");
    const onTo = oct.some((visit) => visit.dateIso === "2026-10-31");

    const payload = {
        capturedAt: new Date().toISOString(),
        purpose: "Stage 2 unified filter selection snapshot",
        analyticalVisitCount: visits.length,
        results,
        checks: {
            doctorScopedNoCrossOrgLeak: {
                doctorId: org1Doctor,
                org2Twin,
                selectedCount: doctorOnlyOrg1.length,
                crossOrgLeak,
            },
            multiMkbPreservesCodes: nosologyFiltered
                ? {
                      visitId: nosologyFiltered.id,
                      filterCode: multi.mkbCodes[0],
                      mkbCodes: nosologyFiltered.mkbCodes,
                  }
                : null,
            inclusiveBoundsPresentInData: { onFrom, onTo },
            emptySelection: selectAnalyticalVisits(visits, {
                emptySelection: true,
                organizationKeys: null,
                doctorIds: [],
                specialties: [],
                visitTypes: [],
                dateFrom: null,
                dateTo: null,
                mkbCodes: [],
            }).visitIds.length,
        },
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
    console.log(JSON.stringify(payload, null, 2));
}

main();
