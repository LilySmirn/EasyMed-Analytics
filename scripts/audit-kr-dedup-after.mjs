/**
 * Post-fix audit for KR measure aggregation / SMNN preservation.
 * Usage: node scripts/audit-kr-dedup-after.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

for (const line of fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
}

const { normalizeUpstreamRecommendations } = await import(
    "../src/lib/clinicalRecommendations/normalizeUpstream.js"
);
const { buildAppointmentTable } = await import(
    "../src/lib/clinicalRecommendations/buildAppointmentTable.js"
);
const { selectBestRecommendation } = await import(
    "../src/lib/clinicalRecommendations/selectRecommendation.js"
);
const { normalizeMkbCode } = await import(
    "../src/lib/clinicalRecommendations/normalizeText.js"
);

const BASE = process.env.AUDIT_BASE_URL || "http://localhost:3000";
const APPOINTMENTS = ["org2:938439", "org1:274705", "org1:251157", "org1:249501"];
const OUT = path.join(root, "tmp-audit", "after-fix-report.json");

async function fetchJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
}

async function fetchUpstream(mkbCode) {
    const url = new URL("https://easymed.pro/php/API/get-mkb.php");
    url.searchParams.set("code", mkbCode);
    url.searchParams.set("username", process.env.EASYMED_API_USERNAME);
    url.searchParams.set("password", process.env.EASYMED_API_PASSWORD);
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`upstream ${mkbCode} -> ${res.status}`);
    return res.json();
}

const krCache = new Map();
async function getKrNormalized(code) {
    const c = normalizeMkbCode(code);
    if (krCache.has(c)) return krCache.get(c);
    // Prefer local API (uses same normalize path as app)
    const data = await fetchJson(
        `${BASE}/api/clinical-recommendations?code=${encodeURIComponent(c)}`
    );
    krCache.set(c, data);
    return data;
}

function summarizeAppointment(appointmentId, details, selectedByMkb, table, selectionMeta) {
    const krRows = table.rows.filter((r) => r.isClinicalRecommendation);
    const visitRows = table.rows.filter((r) => !r.isClinicalRecommendation);
    const variantsTotal = krRows.reduce((sum, row) => sum + (row.variants?.length || 0), 0);
    const sourceMeasures = selectedByMkb
        .filter((e) => e.selection.status === "selected")
        .reduce((sum, e) => sum + e.selection.selected.candidate.measures.length, 0);

    const smnnStats = { withCodes: 0, empty: 0, sample: [] };
    for (const entry of selectedByMkb) {
        if (entry.selection.status !== "selected") continue;
        for (const measure of entry.selection.selected.candidate.measures) {
            if (measure.smnnCodes?.length) {
                smnnStats.withCodes += 1;
                if (smnnStats.sample.length < 3) {
                    smnnStats.sample.push({
                        title: measure.title,
                        smnnCodes: measure.smnnCodes,
                    });
                }
            } else {
                smnnStats.empty += 1;
            }
        }
    }

    const clinicalFields = { withComment: 0, withPlan: 0, withDuration: 0 };
    for (const row of krRows) {
        for (const v of row.variants || []) {
            if (v.comment) clinicalFields.withComment += 1;
            if (v.plan) clinicalFields.withPlan += 1;
            if (v.duration) clinicalFields.withDuration += 1;
        }
    }

    const medTreatmentSameName = (() => {
        const names = new Map();
        for (const row of krRows) {
            const name = (row.name || "").toLocaleLowerCase("ru");
            const cat = row.variants?.[0]?.categoryId;
            if (!names.has(name)) names.set(name, new Set());
            names.get(name).add(cat);
        }
        return [...names.entries()]
            .filter(([, cats]) => cats.has("medications") && cats.has("treatment"))
            .map(([name]) => name);
    })();

    // Rows that incorrectly mixed medications+treatment in one aggregate
    const mixedTypeRows = krRows.filter((row) => {
        const cats = new Set((row.variants || []).map((v) => v.categoryId));
        return cats.has("medications") && cats.has("treatment");
    });

    const priced = krRows.filter((r) => r.price != null);
    const priceByService = new Map();
    for (const row of krRows) {
        if (!row.matchedVisitServiceId || row.price == null) continue;
        priceByService.set(
            row.matchedVisitServiceId,
            (priceByService.get(row.matchedVisitServiceId) || 0) + 1
        );
    }
    const duplicatedPrices = [...priceByService.entries()].filter(([, n]) => n > 1);

    return {
        appointmentId,
        localUrl: `${BASE}/appointments/${encodeURIComponent(appointmentId)}`,
        mkbCodes: details.mkbCodes,
        visitType: details.visitType,
        selections: selectionMeta,
        sourceMeasures,
        aggregatedKrRows: krRows.length,
        visitOnlyRows: visitRows.length,
        totalTableRows: table.rows.length,
        variantsPreservedInRows: variantsTotal,
        variantsEqualSourceMeasures: variantsTotal === sourceMeasures,
        smnnStats,
        clinicalFields,
        medAndTreatmentSeparateForSameName: medTreatmentSameName,
        mixedTypeRows: mixedTypeRows.length,
        pricedKrRows: priced.length,
        duplicatedPrices: duplicatedPrices.length,
    };
}

async function auditOne(appointmentId) {
    const details = await fetchJson(
        `${BASE}/api/appointments/${encodeURIComponent(appointmentId)}`
    );
    const codes = [...new Set((details.mkbCodes || []).map(normalizeMkbCode).filter(Boolean))];
    const selectedByMkb = [];
    const selectionMeta = [];

    for (const code of codes) {
        const kr = await getKrNormalized(code);
        const selection = selectBestRecommendation({
            candidates: kr.recommendations || [],
            visitServices: details.services || [],
            visitType: details.visitType,
            allowedRecommendationIds: details.clinicalRecommendationIds,
        });
        selectedByMkb.push({ mkbCode: code, selection });
        selectionMeta.push({
            mkbCode: code,
            status: selection.status,
            reason: selection.reason,
            selected:
                selection.status === "selected"
                    ? {
                          id: selection.selected.candidate.id,
                          title: selection.selected.candidate.title,
                          matchCount: selection.selected.matchCount,
                          measureCount: selection.selected.measureCount,
                          matchRatio: Number(selection.selected.matchRatio.toFixed(6)),
                          rawMeasures: selection.selected.candidate.measures.length,
                      }
                    : null,
            candidateIds: [...new Set((selection.scored || []).map((s) => s.candidate.id))],
        });
    }

    const table = buildAppointmentTable({
        selectedByMkb,
        visitServices: details.services || [],
    });

    const summary = summarizeAppointment(
        appointmentId,
        details,
        selectedByMkb,
        table,
        selectionMeta
    );

    // Extra deep check for primary I48.0 appointment
    if (appointmentId === "org2:938439") {
        const sel = selectedByMkb[0]?.selection;
        const candidate = sel?.status === "selected" ? sel.selected.candidate : null;
        const upstream = await fetchUpstream("I48.0");
        const normalizedDirect = normalizeUpstreamRecommendations(upstream, "I48.0");
        const repeatAdult = normalizedDirect.find(
            (c) => c.id === "382_2" && c.visitType === "repeat" && c.ageCategory === "adult"
        );

        summary.primaryDeepDive = {
            selectedId: candidate?.id,
            selectedTitle: candidate?.title,
            rawMeasuresInSelected: candidate?.measures.length,
            expectedRaw: 236,
            allRawPreserved: candidate?.measures.length === 236,
            directNormalizeCount: repeatAdult?.measures.length,
            smnnWithCodes: candidate?.measures.filter((m) => m.smnnCodes.length > 0).length,
            smnnEmpty: candidate?.measures.filter((m) => m.smnnCodes.length === 0).length,
            anticoagulantRows: table.rows
                .filter((r) =>
                    (r.name || "").toLocaleLowerCase("ru").includes("антикоагулянтная терапия")
                )
                .map((r) => ({
                    name: r.name,
                    categories: [...new Set((r.variants || []).map((v) => v.categoryId))],
                    variants: (r.variants || []).length,
                })),
            apixaban: (() => {
                const row = table.rows.find(
                    (r) => (r.name || "").toLocaleLowerCase("ru") === "апиксабан"
                );
                if (!row) return null;
                return {
                    variants: row.variants.length,
                    plans: row.variants.map((v) => v.plan).filter(Boolean),
                    durations: row.variants.map((v) => v.duration).filter(Boolean),
                    comments: row.variants.filter((v) => v.comment).length,
                    smnn: row.variants[0]?.smnnCodes,
                };
            })(),
            ecg: (() => {
                const row = table.rows.find((r) => r.code === "A05.10.006");
                if (!row) return null;
                return {
                    section: row.section,
                    variants: row.variants.length,
                    categories: row.variants.map((v) => v.categoryId),
                    requiredFlags: row.variants.map((v) => v.isRequired),
                };
            })(),
        };
    }

    return summary;
}

const reports = [];
for (const id of APPOINTMENTS) {
    console.log("Auditing", id);
    reports.push(await auditOne(id));
}

const before = {
    org2_938439: {
        sourceMeasures: 236,
        aggregatedKrRows: 114,
        variantsPreserved: 114,
        note: "before fix: variants were collapsed; SMNN lost",
    },
};

const payload = {
    generatedAt: new Date().toISOString(),
    before,
    after: reports,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(payload, null, 2), "utf8");
console.log(JSON.stringify(payload, null, 2));
console.log("Wrote", OUT);
