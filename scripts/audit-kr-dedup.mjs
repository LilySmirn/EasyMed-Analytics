/**
 * Diagnostic audit of clinical recommendation measure deduplication.
 * Read-only. Does not change application code.
 *
 * Usage: node scripts/audit-kr-dedup.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

// Load .env.local without depending on dotenv
const envPath = path.join(root, ".env.local");
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) {
        process.env[m[1].trim()] = m[2].trim();
    }
}

const {
    normalizeUpstreamRecommendations,
} = await import("../src/lib/clinicalRecommendations/normalizeUpstream.js");
const {
    measureIdentityKey,
    buildAppointmentTable,
} = await import("../src/lib/clinicalRecommendations/buildAppointmentTable.js");
const {
    selectBestRecommendation,
} = await import("../src/lib/clinicalRecommendations/selectRecommendation.js");
const {
    appointmentMatchesVisit,
    classifyUpstreamAppointment,
    mapAppointmentVisitType,
} = await import("../src/lib/clinicalRecommendations/classifyMeasure.js");
const {
    normalizeServiceCode,
    normalizeServiceName,
    normalizeMkbCode,
} = await import("../src/lib/clinicalRecommendations/normalizeText.js");

const BASE = process.env.AUDIT_BASE_URL || "http://localhost:3000";
const PRIMARY_APPOINTMENT = "org2:938439";
const OUT_DIR = path.join(root, "tmp-audit");
fs.mkdirSync(OUT_DIR, { recursive: true });

function loadXlsx() {
    return require("xlsx");
}

async function fetchJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
}

async function fetchUpstream(mkbCode) {
    const username = process.env.EASYMED_API_USERNAME;
    const password = process.env.EASYMED_API_PASSWORD;
    const url = new URL("https://easymed.pro/php/API/get-mkb.php");
    url.searchParams.set("code", mkbCode);
    url.searchParams.set("username", username);
    url.searchParams.set("password", password);
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`upstream ${mkbCode} -> ${res.status}`);
    return res.json();
}

function summarizeSmnn(value) {
    if (value == null) return { kind: "null", display: null };
    if (Array.isArray(value)) {
        if (value.length === 0) return { kind: "empty-array", display: "[]" };
        return { kind: "array", display: JSON.stringify(value) };
    }
    if (typeof value === "string") {
        const t = value.trim();
        return { kind: t ? "string" : "empty-string", display: t || "" };
    }
    return { kind: typeof value, display: String(value) };
}

function rawMeasureFingerprint(item, source) {
    const smnn = summarizeSmnn(item.SMNN_CODE);
    return {
        source,
        name: item.name ?? null,
        comment: item.comment ?? null,
        plan: item.plan ?? null,
        duration: item.duration ?? null,
        stage: item.stage ?? null,
        is_required: item.is_required ?? null,
        category_name: item.category_name ?? null,
        type: item.type ?? null,
        S_CODE: item.S_CODE ?? null,
        SMNN_CODE: smnn.display,
        SMNN_kind: smnn.kind,
        cr_db_id: item.cr_db_id ?? null,
        is_stationary: item.is_stationary ?? null,
        age: item.age ?? null,
        group_id: item.group_id ?? null,
        pers: item.pers ?? null,
    };
}

function collectRawMeasuresForVisit(standard, visit) {
    const out = [];
    for (const [source, list] of [
        ["examination", standard.examinations || []],
        ["treatment", standard.treatments || []],
    ]) {
        list.forEach((item, index) => {
            if (!appointmentMatchesVisit(item, visit, source)) return;
            const classification = classifyUpstreamAppointment(item, source);
            out.push({
                index,
                ...rawMeasureFingerprint(item, source),
                categoryId: classification.categoryId,
                categoryTitle: classification.categoryTitle,
                isRequired: classification.isRequired,
                identityKey: measureIdentityKey({
                    sCode: typeof item.S_CODE === "string" ? item.S_CODE : null,
                    title: item.name || "Назначение",
                }),
                normalizedSCode: normalizeServiceCode(item.S_CODE),
                normalizedName: normalizeServiceName(item.name || "Назначение"),
            });
        });
    }
    return out;
}

function groupBy(items, keyFn) {
    const map = new Map();
    for (const item of items) {
        const key = keyFn(item);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(item);
    }
    return map;
}

function countBy(items, keyFn) {
    const map = new Map();
    for (const item of items) {
        const key = keyFn(item);
        map.set(key, (map.get(key) || 0) + 1);
    }
    return Object.fromEntries([...map.entries()].sort((a, b) => b[1] - a[1]));
}

function diffsInGroup(group) {
    const fields = [
        "name",
        "comment",
        "plan",
        "duration",
        "stage",
        "is_required",
        "category_name",
        "categoryId",
        "isRequired",
        "type",
        "S_CODE",
        "SMNN_CODE",
        "SMNN_kind",
        "cr_db_id",
        "source",
        "age",
        "group_id",
    ];
    const differing = [];
    for (const field of fields) {
        const values = [...new Set(group.map((g) => JSON.stringify(g[field])))];
        if (values.length > 1) differing.push({ field, values: values.map((v) => JSON.parse(v)) });
    }
    return differing;
}

function mergeReason(group) {
    const codes = [...new Set(group.map((g) => g.normalizedSCode).filter(Boolean))];
    const names = [...new Set(group.map((g) => g.normalizedName))];
    if (codes.length === 1) {
        return {
            type: "same-S_CODE",
            detail: `code:${codes[0]}`,
            note: names.length > 1 ? "названия различаются при одинаковом S_CODE" : "одинаковый S_CODE",
        };
    }
    if (codes.length === 0) {
        return {
            type: "same-normalized-name-no-S_CODE",
            detail: `name:${names[0]}`,
            note: "S_CODE отсутствует у всех; ключ = нормализованное название",
        };
    }
    return {
        type: "mixed",
        detail: group[0].identityKey,
        note: "неожиданная смесь кодов в одной группе",
    };
}

function analyzeDedup(rawMeasures) {
    const byKey = groupBy(rawMeasures, (m) => m.identityKey);
    const mergedGroups = [...byKey.entries()]
        .filter(([, items]) => items.length > 1)
        .map(([key, items]) => {
            const differing = diffsInGroup(items);
            const reason = mergeReason(items);
            const smnnValues = [...new Set(items.map((i) => i.SMNN_CODE))];
            const titles = [...new Set(items.map((i) => i.name))];
            return {
                key,
                count: items.length,
                reason,
                titles,
                sCodes: [...new Set(items.map((i) => i.S_CODE))],
                smnnValues,
                smnnKinds: [...new Set(items.map((i) => i.SMNN_kind))],
                categories: [...new Set(items.map((i) => i.categoryId))],
                differingFields: differing,
                hasTitleDiff: differing.some((d) => d.field === "name"),
                hasCommentDiff: differing.some((d) => d.field === "comment"),
                hasPlanDiff: differing.some((d) => d.field === "plan"),
                hasDurationDiff: differing.some((d) => d.field === "duration"),
                hasRequiredDiff: differing.some(
                    (d) => d.field === "is_required" || d.field === "isRequired"
                ),
                hasSmnnDiff: differing.some((d) => d.field === "SMNN_CODE"),
                hasCategoryDiff: differing.some((d) => d.field === "categoryId"),
                items: items.map((i) => ({
                    source: i.source,
                    name: i.name,
                    comment: i.comment,
                    plan: i.plan,
                    duration: i.duration,
                    S_CODE: i.S_CODE,
                    SMNN_CODE: i.SMNN_CODE,
                    SMNN_kind: i.SMNN_kind,
                    categoryId: i.categoryId,
                    isRequired: i.isRequired,
                    is_required: i.is_required,
                    cr_db_id: i.cr_db_id,
                    stage: i.stage,
                })),
            };
        })
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

    const beforeByCategory = countBy(rawMeasures, (m) => m.categoryId);
    const afterKeys = [...byKey.keys()];
    const afterByCategory = {};
    for (const key of afterKeys) {
        const items = byKey.get(key);
        // Mirror app: first occurrence kept, but category may upgrade via preferSection only across MKBs.
        // Within one KR, first wins for the kept measure object; section prefer only on later merges.
        // For category counts after dedup we count unique keys with the "preferred" category:
        // required-diagnostics > indicated-diagnostics > others (same as preferSection for diagnostics).
        const preferred = items.reduce((acc, cur) => {
            const rank = {
                "required-diagnostics": 0,
                "indicated-diagnostics": 1,
            };
            const ar = rank[acc.categoryId] ?? 2;
            const cr = rank[cur.categoryId] ?? 2;
            if (cr < ar) return cur;
            if (cr === ar && cur.isRequired && !acc.isRequired) return cur;
            return acc;
        }, items[0]);
        afterByCategory[preferred.categoryId] = (afterByCategory[preferred.categoryId] || 0) + 1;
    }

    const noCodeBefore = rawMeasures.filter((m) => !m.normalizedSCode);
    const noCodeKeys = new Set(noCodeBefore.map((m) => m.identityKey));
    const noCodeAfter = noCodeKeys.size;

    const drugMergesSameEmptyCode = mergedGroups.filter((g) => {
        const drugs = g.items.filter((i) => i.categoryId === "medications" || i.type === "drug");
        return drugs.length >= 2 && g.reason.type === "same-normalized-name-no-S_CODE";
    });

    const drugMergesIgnoringSmnn = mergedGroups.filter((g) => {
        const drugs = g.items.filter((i) => i.categoryId === "medications" || i.type === "drug");
        if (drugs.length < 2) return false;
        return g.hasSmnnDiff || g.smnnValues.filter((v) => v && v !== "[]").length > 1;
    });

    const differentDrugsSameKey = mergedGroups.filter((g) => {
        const titles = new Set(
            g.items
                .filter((i) => i.categoryId === "medications" || i.type === "drug")
                .map((i) => normalizeServiceName(i.name))
        );
        // Same key but — if names differ and they're drugs, or SMNN differs
        return (
            g.items.some((i) => i.categoryId === "medications" || i.type === "drug") &&
            (g.hasTitleDiff || g.hasSmnnDiff)
        );
    });

    return {
        beforeTotal: rawMeasures.length,
        afterTotal: byKey.size,
        removed: rawMeasures.length - byKey.size,
        beforeByCategory,
        afterByCategory,
        noCodeBefore: noCodeBefore.length,
        noCodeAfter,
        noCodeLost: noCodeBefore.length - noCodeAfter,
        mergedGroupCount: mergedGroups.length,
        mergedGroups,
        drugMergesSameEmptyCode,
        drugMergesIgnoringSmnn,
        differentDrugsSameKey,
        mergeReasonCounts: countBy(mergedGroups, (g) => g.reason.type),
        groupsWithTitleDiff: mergedGroups.filter((g) => g.hasTitleDiff).length,
        groupsWithCommentDiff: mergedGroups.filter((g) => g.hasCommentDiff).length,
        groupsWithPlanDiff: mergedGroups.filter((g) => g.hasPlanDiff).length,
        groupsWithDurationDiff: mergedGroups.filter((g) => g.hasDurationDiff).length,
        groupsWithRequiredDiff: mergedGroups.filter((g) => g.hasRequiredDiff).length,
        groupsWithSmnnDiff: mergedGroups.filter((g) => g.hasSmnnDiff).length,
        groupsWithCategoryDiff: mergedGroups.filter((g) => g.hasCategoryDiff).length,
    };
}

function analyzeNormalizedDedup(candidate) {
    const measures = candidate.measures;
    const byKey = groupBy(measures, (m) => measureIdentityKey(m));
    return {
        beforeTotal: measures.length,
        afterTotal: byKey.size,
        beforeByCategory: countBy(measures, (m) => m.categoryId),
        afterByCategory: (() => {
            const counts = {};
            for (const items of byKey.values()) {
                const preferred = items.reduce((acc, cur) => {
                    const rank = { "required-diagnostics": 0, "indicated-diagnostics": 1 };
                    const ar = rank[acc.categoryId] ?? 2;
                    const cr = rank[cur.categoryId] ?? 2;
                    return cr < ar ? cur : acc;
                }, items[0]);
                counts[preferred.categoryId] = (counts[preferred.categoryId] || 0) + 1;
            }
            return counts;
        })(),
        smnnNullCount: measures.filter((m) => !m.smnnCode).length,
        smnnPresentCount: measures.filter((m) => m.smnnCode).length,
        sCodeNullCount: measures.filter((m) => !m.sCode).length,
        sCodePresentCount: measures.filter((m) => m.sCode).length,
    };
}

async function auditPrimaryAppointment() {
    console.log("\n=== PRIMARY APPOINTMENT", PRIMARY_APPOINTMENT, "===");
    const appointment = await fetchJson(
        `${BASE}/api/appointments/${encodeURIComponent(PRIMARY_APPOINTMENT)}`
    );
    const mkb = appointment.mkbCodes[0];
    const upstream = await fetchUpstream(mkb);
    const normalized = normalizeUpstreamRecommendations(upstream, mkb);
    const selection = selectBestRecommendation({
        candidates: normalized,
        visitServices: appointment.services,
        visitType: appointment.visitType,
        allowedRecommendationIds: appointment.clinicalRecommendationIds,
    });

    if (selection.status !== "selected") {
        return {
            appointmentId: PRIMARY_APPOINTMENT,
            appointment,
            selectionStatus: selection.status,
            reason: selection.reason,
            scored: (selection.scored || []).map((s) => ({
                id: s.candidate.id,
                title: s.candidate.title,
                age: s.candidate.ageCategory,
                visitType: s.candidate.visitType,
                matchCount: s.matchCount,
                measureCount: s.measureCount,
            })),
        };
    }

    const selected = selection.selected.candidate;
    const visit = mapAppointmentVisitType(appointment.visitType);
    const standard =
        (upstream.grownup?.standards || []).find((s) => String(s.cr_m_id) === String(selected.id)) ||
        (upstream.child?.standards || []).find((s) => String(s.cr_m_id) === String(selected.id));

    const rawMeasures = collectRawMeasuresForVisit(standard, visit);
    const rawAudit = analyzeDedup(rawMeasures);
    const normAudit = analyzeNormalizedDedup(selected);

    const table = buildAppointmentTable({
        selectedByMkb: [{ mkbCode: mkb, selection }],
        visitServices: appointment.services,
    });

    const krRows = table.rows.filter((r) => r.isClinicalRecommendation);
    const visitOnlyRows = table.rows.filter((r) => !r.isClinicalRecommendation);

    // Identity key uses only sCode/title — SMNN never part of key
    const identityKeyUsesSmnn = false;

    const examples = rawAudit.mergedGroups.slice(0, 20).map((g, idx) => ({
        n: idx + 1,
        key: g.key,
        mergeCount: g.count,
        reason: g.reason,
        titles: g.titles,
        sCodes: g.sCodes,
        smnnValues: g.smnnValues,
        categories: g.categories,
        differingFields: g.differingFields.map((d) => d.field),
        differing: g.differingFields,
        sampleItems: g.items.slice(0, 5),
    }));

    const report = {
        appointmentId: PRIMARY_APPOINTMENT,
        localUrl: `${BASE}/appointments/${encodeURIComponent(PRIMARY_APPOINTMENT)}`,
        mkbCodes: appointment.mkbCodes,
        visitType: appointment.visitType,
        mappedVisitType: visit,
        visitServicesCount: appointment.services.length,
        selectedKr: {
            id: selected.id,
            title: selected.title,
            ageCategory: selected.ageCategory,
            visitType: selected.visitType,
            matchCount: selection.selected.matchCount,
            measureCount: selection.selected.measureCount,
            matchRatio: selection.selected.matchRatio,
        },
        candidatesConsidered: selection.scored.map((s) => ({
            id: s.candidate.id,
            title: s.candidate.title,
            age: s.candidate.ageCategory,
            visitType: s.candidate.visitType,
            matchCount: s.matchCount,
            measureCount: s.measureCount,
            matchRatio: s.matchRatio,
        })),
        uniquenessRule: {
            description:
                "measureIdentityKey: если есть S_CODE → code:<normalized S_CODE>; иначе name:<normalized title>. SMNN_CODE НЕ входит в ключ.",
            fields: ["S_CODE (preferred)", "title (fallback)"],
            ignoredFields: [
                "SMNN_CODE",
                "comment",
                "plan",
                "duration",
                "is_required",
                "category",
                "cr_db_id",
                "name when S_CODE present",
            ],
            identityKeyUsesSmnn,
            codeSnippet:
                'export function measureIdentityKey(measure) {\n  const code = normalizeServiceCode(measure.sCode);\n  if (code) return `code:${code}`;\n  return `name:${normalizeServiceName(measure.title)}`;\n}',
        },
        countsRaw: {
            beforeTotal: rawAudit.beforeTotal,
            afterTotal: rawAudit.afterTotal,
            removed: rawAudit.removed,
            beforeByCategory: rawAudit.beforeByCategory,
            afterByCategory: rawAudit.afterByCategory,
        },
        countsNormalizedPipeline: {
            beforeTotal: normAudit.beforeTotal,
            afterTotal: normAudit.afterTotal,
            beforeByCategory: normAudit.beforeByCategory,
            afterByCategory: normAudit.afterByCategory,
            sCodePresent: normAudit.sCodePresentCount,
            sCodeNull: normAudit.sCodeNullCount,
            smnnPresent: normAudit.smnnPresentCount,
            smnnNull: normAudit.smnnNullCount,
        },
        tableOutput: {
            totalRows: table.rows.length,
            krRows: krRows.length,
            visitOnlyRows: visitOnlyRows.length,
            note: "Итоговая таблица = уникальные KR-мероприятия после dedup + услуги визита без match",
        },
        noCodeMeasures: {
            before: rawAudit.noCodeBefore,
            after: rawAudit.noCodeAfter,
            lostAsSeparateRows: rawAudit.noCodeLost,
            explanation:
                "Мероприятия без S_CODE не удаляются: они остаются, если уникально название; при одинаковом нормализованном названии схлопываются.",
        },
        mergeStats: {
            mergedGroupCount: rawAudit.mergedGroupCount,
            mergeReasonCounts: rawAudit.mergeReasonCounts,
            groupsWithTitleDiff: rawAudit.groupsWithTitleDiff,
            groupsWithCommentDiff: rawAudit.groupsWithCommentDiff,
            groupsWithPlanDiff: rawAudit.groupsWithPlanDiff,
            groupsWithDurationDiff: rawAudit.groupsWithDurationDiff,
            groupsWithRequiredDiff: rawAudit.groupsWithRequiredDiff,
            groupsWithSmnnDiff: rawAudit.groupsWithSmnnDiff,
            groupsWithCategoryDiff: rawAudit.groupsWithCategoryDiff,
            drugMergesSameEmptyCode: rawAudit.drugMergesSameEmptyCode.length,
            drugMergesIgnoringSmnn: rawAudit.drugMergesIgnoringSmnn.length,
            differentDrugsSameKey: rawAudit.differentDrugsSameKey.length,
        },
        smnnHandling: {
            inIdentityKey: false,
            normalizeBehavior:
                "getStringOrEmpty(SMNN_CODE): массивы (включая []) → пустая строка → smnnCode=null. Реальные SMNN-коды в виде массива теряются при нормализации.",
            rawSmnnKindCounts: countBy(rawMeasures, (m) => m.SMNN_kind),
            examplesIgnoringSmnn: rawAudit.drugMergesIgnoringSmnn.slice(0, 10),
            examplesDifferentDrugs: rawAudit.differentDrugsSameKey.slice(0, 10),
        },
        examplesAtLeast10: examples,
        allMergedGroups: rawAudit.mergedGroups,
    };

    fs.writeFileSync(
        path.join(OUT_DIR, "primary-org2-938439.json"),
        JSON.stringify(report, null, 2),
        "utf8"
    );
    fs.writeFileSync(
        path.join(OUT_DIR, "primary-merged-groups.json"),
        JSON.stringify(rawAudit.mergedGroups, null, 2),
        "utf8"
    );

    console.log(
        JSON.stringify(
            {
                selected: report.selectedKr,
                countsRaw: report.countsRaw,
                tableOutput: report.tableOutput,
                mergeStats: report.mergeStats,
                noCodeMeasures: report.noCodeMeasures,
                smnn: report.smnnHandling.rawSmnnKindCounts,
                exampleCount: examples.length,
            },
            null,
            2
        )
    );

    return report;
}

function listExcelVisitCandidates() {
    const XLSX = loadXlsx();
    const dataDir = path.join(root, "data");
    // Discover org folders
    const orgs = fs
        .readdirSync(dataDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name.startsWith("organization"))
        .map((d) => d.name);

    /** @type {Map<string, { id: string, orgKey: string, visitType: string, mkbCodes: Set<string>, doctorId: string|null }>} */
    const visits = new Map();

    for (const orgKey of orgs) {
        const orgPrefix = orgKey === "organization1" ? "org1" : orgKey === "organization2" ? "org2" : orgKey;
        const dir = path.join(dataDir, orgKey);
        const files = fs.readdirSync(dir);
        const visitsFile = files.find((f) => /visits/i.test(f) && f.endsWith(".xlsx"));
        const mkbFile = files.find((f) => /mkb|мкб/i.test(f) && f.endsWith(".xlsx"));
        if (!visitsFile || !mkbFile) {
            console.warn("Missing files for", orgKey, { visitsFile, mkbFile, files });
            continue;
        }

        const visitsWb = XLSX.readFile(path.join(dir, visitsFile));
        const visitsSheet = visitsWb.Sheets[visitsWb.SheetNames[0]];
        const visitRows = XLSX.utils.sheet_to_json(visitsSheet, { defval: null });

        const mkbWb = XLSX.readFile(path.join(dir, mkbFile));
        const mkbSheet = mkbWb.Sheets[mkbWb.SheetNames[0]];
        const mkbRows = XLSX.utils.sheet_to_json(mkbSheet, { defval: null });

        // Heuristic column names
        const visitIdKey = Object.keys(visitRows[0] || {}).find((k) =>
            /visit.*id|id.*visit|VISIT_ID|VisitId/i.test(k)
        );
        // Fall back: inspect keys
        if (visitRows[0]) {
            // noop, logged below if needed
        }

        const sampleVisitKeys = visitRows[0] ? Object.keys(visitRows[0]) : [];
        const sampleMkbKeys = mkbRows[0] ? Object.keys(mkbRows[0]) : [];

        return { orgKey, sampleVisitKeys, sampleMkbKeys, visitsFile, mkbFile };
    }
    return null;
}

async function findInterestingAppointmentsViaApi(primaryReport) {
    console.log("\n=== SEARCH INTERESTING APPOINTMENTS ===");

    // Use excel dataset module through local APIs where possible.
    // 1) Find multi-MKB appointments from appointments list isn't enough — need details.
    // Load dataset via a small dynamic import of excel helpers.

    // Register ts via next is hard; use XLSX with same column mapping as the app.
    const { getExcelDataset } = await import("../src/lib/excelDataset/cache.ts").catch(() => ({
        getExcelDataset: null,
    }));

    let multiMkbVisits = [];
    let allVisitIds = [];

    if (getExcelDataset) {
        const dataset = await getExcelDataset();
        for (const org of dataset.organizations) {
            /** @type {Map<string, Set<string>>} */
            const mkbByVisit = new Map();
            for (const row of org.visitMkb || []) {
                const vid = String(row.visitId);
                if (!mkbByVisit.has(vid)) mkbByVisit.set(vid, new Set());
                if (row.codeMkb) mkbByVisit.get(vid).add(normalizeMkbCode(row.codeMkb));
            }
            for (const [vid, codes] of mkbByVisit) {
                const appointmentId = `${org.prefix || (org.key === "organization2" ? "org2" : "org1")}:${vid}`;
                // org structure may differ — use visits map
            }
        }
    }

    // Prefer typed excel appointments helper
    let queryExcelAppointments = null;
    let getExcelAppointmentDetailsPayload = null;
    try {
        const mod = await import("../src/lib/excelDataset/appointments.ts");
        queryExcelAppointments = mod.queryExcelAppointments;
        getExcelAppointmentDetailsPayload = mod.getExcelAppointmentDetailsPayload;
    } catch (e) {
        console.warn("Cannot import appointments.ts directly:", e.message);
    }

    // Fallback: use API list + probe details for multi-mkb via headers / payload
    // First, discover multi-MKB by scanning a broad appointments list from both orgs.
    const listUrls = [
        `${BASE}/api/appointments?page=1&pageSize=all&sort=date&order=desc`,
    ];

    /** @type {any[]} */
    const allAppointments = [];
    for (const url of listUrls) {
        const data = await fetchJson(url);
        allAppointments.push(...(data.items || data || []));
    }

    console.log("Listed appointments:", allAppointments.length);

    // Multi-MKB from list item diagnosisType if present
    const multiMkbFromList = allAppointments.filter((a) => {
        const codes = new Set(
            (a.diagnosisType || [])
                .map((d) => normalizeMkbCode(d.mkbCode || d.code || d))
                .filter(Boolean)
        );
        return codes.size >= 2;
    });

    console.log("Multi-MKB from list:", multiMkbFromList.length);

    // Cache KR by mkb
    /** @type {Map<string, any>} */
    const krCache = new Map();
    async function getKr(code) {
        const c = normalizeMkbCode(code);
        if (krCache.has(c)) return krCache.get(c);
        const data = await fetchJson(
            `${BASE}/api/clinical-recommendations?code=${encodeURIComponent(c)}`
        );
        krCache.set(c, data);
        return data;
    }

    // Probe multi-MKB appointments for successful multi-KR selection
    const multiMkbCandidates = multiMkbFromList.slice(0, 80);
    /** @type {any[]} */
    const multiMkbWithSelectedKr = [];

    for (const item of multiMkbCandidates) {
        const details = await fetchJson(
            `${BASE}/api/appointments/${encodeURIComponent(item.id)}`
        );
        const codes = [...new Set((details.mkbCodes || []).map(normalizeMkbCode).filter(Boolean))];
        if (codes.length < 2) continue;

        const selectedByMkb = [];
        let selectedCount = 0;
        const selections = [];

        for (const code of codes) {
            let kr;
            try {
                kr = await getKr(code);
            } catch {
                continue;
            }
            const selection = selectBestRecommendation({
                candidates: kr.recommendations || [],
                visitServices: details.services || [],
                visitType: details.visitType,
                allowedRecommendationIds: details.clinicalRecommendationIds,
            });
            selectedByMkb.push({ mkbCode: code, selection });
            selections.push({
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
                          }
                        : null,
                candidateCount: (selection.scored || []).length,
                distinctKrIds: [
                    ...new Set((selection.scored || []).map((s) => s.candidate.id)),
                ],
            });
            if (selection.status === "selected") selectedCount += 1;
        }

        if (selectedCount >= 2) {
            const table = buildAppointmentTable({
                selectedByMkb,
                visitServices: details.services || [],
            });
            const measureTotal = selectedByMkb
                .filter((e) => e.selection.status === "selected")
                .reduce((sum, e) => sum + e.selection.selected.candidate.measures.length, 0);
            const krRows = table.rows.filter((r) => r.isClinicalRecommendation).length;
            multiMkbWithSelectedKr.push({
                appointmentId: item.id,
                localUrl: `${BASE}/appointments/${encodeURIComponent(item.id)}`,
                mkbCodes: codes,
                visitType: details.visitType,
                doctorId: details.doctorId,
                visitDate: details.visitDate,
                servicesCount: (details.services || []).length,
                selections,
                measuresBeforeDedupAcrossMkbs: measureTotal,
                krRowsAfterDedup: krRows,
                removedByCrossMkbDedup: measureTotal - krRows,
            });
            if (multiMkbWithSelectedKr.length >= 3) break;
        }
    }

    // Find appointment with multiple different KR candidates for one MKB
    // Prefer appointments where scored filtered candidates have >=2 distinct ids and ideally selected or ambiguous
    /** @type {any[]} */
    const multiCandidateExamples = [];

    // Reuse I48.0 primary — check how many candidates it had
    if (primaryReport?.candidatesConsidered?.length >= 2) {
        multiCandidateExamples.push({
            appointmentId: PRIMARY_APPOINTMENT,
            localUrl: primaryReport.localUrl,
            mkbCode: primaryReport.mkbCodes[0],
            note: "primary already has multiple scored candidates",
            candidates: primaryReport.candidatesConsidered,
        });
    }

    // Probe appointments that share popular MKBs / from same doctor list
    const probeList = allAppointments
        .filter((a) => a.id !== PRIMARY_APPOINTMENT)
        .slice(0, 120);

    for (const item of probeList) {
        if (multiCandidateExamples.length >= 3) break;
        const details = await fetchJson(
            `${BASE}/api/appointments/${encodeURIComponent(item.id)}`
        );
        const codes = [...new Set((details.mkbCodes || []).map(normalizeMkbCode).filter(Boolean))];
        if (codes.length === 0) continue;

        for (const code of codes) {
            let kr;
            try {
                kr = await getKr(code);
            } catch {
                continue;
            }
            const selection = selectBestRecommendation({
                candidates: kr.recommendations || [],
                visitServices: details.services || [],
                visitType: details.visitType,
                allowedRecommendationIds: details.clinicalRecommendationIds,
            });
            const scored = selection.scored || [];
            const distinctIds = [...new Set(scored.map((s) => s.candidate.id))];
            if (distinctIds.length < 2) continue;

            multiCandidateExamples.push({
                appointmentId: item.id,
                localUrl: `${BASE}/appointments/${encodeURIComponent(item.id)}`,
                mkbCodes: codes,
                focusMkb: code,
                visitType: details.visitType,
                doctorId: details.doctorId,
                visitDate: details.visitDate,
                servicesCount: (details.services || []).length,
                selectionStatus: selection.status,
                reason: selection.reason,
                distinctCandidateIds: distinctIds,
                candidates: scored.map((s) => ({
                    id: s.candidate.id,
                    title: s.candidate.title,
                    age: s.candidate.ageCategory,
                    visitType: s.candidate.visitType,
                    matchCount: s.matchCount,
                    measureCount: s.measureCount,
                    matchRatio: Number(s.matchRatio.toFixed(4)),
                })),
                selected:
                    selection.status === "selected"
                        ? {
                              id: selection.selected.candidate.id,
                              title: selection.selected.candidate.title,
                              matchCount: selection.selected.matchCount,
                          }
                        : null,
            });
            break;
        }
    }

    // Also specifically look for adult+child or multiple standards for same visit type
    // by scanning KR responses we've cached
    const richMkbCodes = [...krCache.entries()]
        .filter(([, data]) => (data.recommendations || []).length >= 2)
        .map(([code]) => code);

    // Find appointment whose MKB has many candidates
    if (multiCandidateExamples.length < 2) {
        for (const item of allAppointments.slice(0, 200)) {
            if (multiCandidateExamples.length >= 3) break;
            const details = await fetchJson(
                `${BASE}/api/appointments/${encodeURIComponent(item.id)}`
            );
            for (const code of details.mkbCodes || []) {
                const c = normalizeMkbCode(code);
                if (!richMkbCodes.includes(c) && !(await getKr(c)).recommendations?.length) continue;
                const kr = await getKr(c);
                const selection = selectBestRecommendation({
                    candidates: kr.recommendations || [],
                    visitServices: details.services || [],
                    visitType: details.visitType,
                });
                const distinctIds = [
                    ...new Set((selection.scored || []).map((s) => s.candidate.id)),
                ];
                if (distinctIds.length < 2) continue;
                if (multiCandidateExamples.some((e) => e.appointmentId === item.id)) continue;
                multiCandidateExamples.push({
                    appointmentId: item.id,
                    localUrl: `${BASE}/appointments/${encodeURIComponent(item.id)}`,
                    mkbCodes: details.mkbCodes,
                    focusMkb: c,
                    visitType: details.visitType,
                    selectionStatus: selection.status,
                    reason: selection.reason,
                    distinctCandidateIds: distinctIds,
                    candidates: (selection.scored || []).map((s) => ({
                        id: s.candidate.id,
                        title: s.candidate.title,
                        age: s.candidate.ageCategory,
                        visitType: s.candidate.visitType,
                        matchCount: s.matchCount,
                        measureCount: s.measureCount,
                    })),
                });
            }
        }
    }

    const result = {
        multiMkbWithSelectedKr,
        multiCandidateExamples,
        listedAppointments: allAppointments.length,
        multiMkbFromListCount: multiMkbFromList.length,
        krCacheSize: krCache.size,
    };

    fs.writeFileSync(
        path.join(OUT_DIR, "interesting-appointments.json"),
        JSON.stringify(result, null, 2),
        "utf8"
    );

    console.log(
        JSON.stringify(
            {
                multiMkbFound: multiMkbWithSelectedKr.length,
                multiCandidateFound: multiCandidateExamples.length,
                multiMkbFromListCount: multiMkbFromList.length,
            },
            null,
            2
        )
    );

    return result;
}

async function deepDiveInteresting(interesting) {
    const digests = [];

    for (const item of interesting.multiMkbWithSelectedKr.slice(0, 2)) {
        const details = await fetchJson(
            `${BASE}/api/appointments/${encodeURIComponent(item.appointmentId)}`
        );
        const selectedByMkb = [];
        for (const sel of item.selections) {
            if (sel.status !== "selected") {
                selectedByMkb.push({
                    mkbCode: sel.mkbCode,
                    selection: { status: sel.status, reason: sel.reason, scored: [] },
                });
                continue;
            }
            const kr = await fetchJson(
                `${BASE}/api/clinical-recommendations?code=${encodeURIComponent(sel.mkbCode)}`
            );
            const selection = selectBestRecommendation({
                candidates: kr.recommendations || [],
                visitServices: details.services || [],
                visitType: details.visitType,
            });
            selectedByMkb.push({ mkbCode: sel.mkbCode, selection });
        }
        const table = buildAppointmentTable({
            selectedByMkb,
            visitServices: details.services || [],
        });

        // Cross-MKB merge examples: provenance length > 1
        const crossMerged = table.rows
            .filter((r) => r.isClinicalRecommendation && (r.provenance || []).length > 1)
            .slice(0, 15)
            .map((r) => ({
                code: r.code,
                name: r.name,
                section: r.section,
                provenance: r.provenance,
            }));

        digests.push({
            type: "multi-mkb",
            appointmentId: item.appointmentId,
            localUrl: item.localUrl,
            mkbCodes: item.mkbCodes,
            selections: item.selections,
            measuresBeforeDedupAcrossMkbs: item.measuresBeforeDedupAcrossMkbs,
            krRowsAfterDedup: item.krRowsAfterDedup,
            crossMkbMergedExamples: crossMerged,
        });
    }

    for (const item of interesting.multiCandidateExamples.slice(0, 2)) {
        digests.push({
            type: "multi-candidate",
            appointmentId: item.appointmentId,
            localUrl: item.localUrl,
            focusMkb: item.focusMkb || item.mkbCode,
            visitType: item.visitType,
            selectionStatus: item.selectionStatus,
            reason: item.reason,
            candidates: item.candidates,
            selected: item.selected,
            algorithmNote:
                "selectBestRecommendation фильтрует по visitType, скорит по unique matchCount/matchRatio, при ничьей → ambiguous.",
        });
    }

    fs.writeFileSync(
        path.join(OUT_DIR, "interesting-digests.json"),
        JSON.stringify(digests, null, 2),
        "utf8"
    );
    return digests;
}

async function main() {
    console.log("Base URL:", BASE);
    // Quick check excel column discovery if needed
    try {
        const probe = listExcelVisitCandidates();
        fs.writeFileSync(path.join(OUT_DIR, "excel-columns-probe.json"), JSON.stringify(probe, null, 2));
    } catch (e) {
        console.warn("excel probe failed", e.message);
    }

    const primary = await auditPrimaryAppointment();
    const interesting = await findInterestingAppointmentsViaApi(primary);
    const digests = await deepDiveInteresting(interesting);

    const summary = {
        generatedAt: new Date().toISOString(),
        primaryAppointment: PRIMARY_APPOINTMENT,
        primaryLocalUrl: `${BASE}/appointments/${encodeURIComponent(PRIMARY_APPOINTMENT)}`,
        primaryCounts: primary.countsRaw,
        primaryTable: primary.tableOutput,
        uniquenessRule: primary.uniquenessRule,
        mergeStats: primary.mergeStats,
        smnnHandling: {
            inIdentityKey: false,
            rawSmnnKindCounts: primary.smnnHandling?.rawSmnnKindCounts,
            drugMergesIgnoringSmnn: primary.mergeStats?.drugMergesIgnoringSmnn,
            normalizeBehavior: primary.smnnHandling?.normalizeBehavior,
        },
        noCodeMeasures: primary.noCodeMeasures,
        examples: primary.examplesAtLeast10?.slice(0, 12),
        interestingAppointments: {
            multiCandidate: interesting.multiCandidateExamples.slice(0, 3),
            multiMkbSelected: interesting.multiMkbWithSelectedKr.slice(0, 3),
        },
        digests,
    };

    fs.writeFileSync(path.join(OUT_DIR, "SUMMARY.json"), JSON.stringify(summary, null, 2), "utf8");
    console.log("\nWrote", path.join(OUT_DIR, "SUMMARY.json"));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
