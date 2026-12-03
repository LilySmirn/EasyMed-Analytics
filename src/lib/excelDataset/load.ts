import fs from "fs";
import * as XLSX from "xlsx";
import {
    filterOrganizationDatasetForAnalytics,
} from "@/lib/excelDataset/filterAnalytical";
import { normalizeOrganizationSheetData } from "@/lib/excelDataset/normalize";
import { getOrganizationExcelPath, parseAllowedOrganizations } from "@/lib/excelDataset/paths";
import type {
    ExcelDataset,
    ExcelOrganizationDataset,
    OrganizationKey,
} from "@/lib/excelDataset/types";

function readSheetRows(workbook: XLSX.WorkBook, sheetName: string): Record<string, unknown>[] {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) {
        throw new Error(`Sheet "${sheetName}" not found`);
    }

    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
}

function loadOrganizationDataset(organizationKey: OrganizationKey): ExcelOrganizationDataset {
    const filePath = getOrganizationExcelPath(organizationKey);

    if (!fs.existsSync(filePath)) {
        throw new Error(`Excel file not found: ${filePath}`);
    }

    // Read via fs first: XLSX.readFile can fail under Next.js bundling on Windows.
    const fileBuffer = fs.readFileSync(filePath);
    const workbook = XLSX.read(fileBuffer, { type: "buffer", cellDates: false });
    const requiredSheets = ["employee", "service", "visit", "visit-service", "visit-mkb"];

    for (const sheetName of requiredSheets) {
        if (!workbook.SheetNames.includes(sheetName)) {
            throw new Error(
                `Organization ${organizationKey}: missing sheet "${sheetName}" in ${filePath}`
            );
        }
    }

    return normalizeOrganizationSheetData(organizationKey, {
        employee: readSheetRows(workbook, "employee"),
        service: readSheetRows(workbook, "service"),
        visit: readSheetRows(workbook, "visit"),
        visitService: readSheetRows(workbook, "visit-service"),
        visitMkb: readSheetRows(workbook, "visit-mkb"),
    });
}

export function loadExcelDatasetFromDisk(
    organizationKeys: OrganizationKey[] = parseAllowedOrganizations()
): ExcelDataset {
    const startedAt = Date.now();
    const sourceOrganizations = organizationKeys.map((key) => loadOrganizationDataset(key));
    const readMs = Date.now() - startedAt;

    const indexStartedAt = Date.now();
    const filtered = sourceOrganizations.map((source) =>
        filterOrganizationDatasetForAnalytics(source)
    );
    const organizations = filtered.map((item) => item.dataset);
    const filterStats = filtered.map((item) => item.stats);

    const employeesById = new Map(
        organizations.flatMap((org) => Array.from(org.employeesById.entries()))
    );
    const visitsById = new Map(
        organizations.flatMap((org) => Array.from(org.visitsById.entries()))
    );
    const servicesById = new Map(
        organizations.flatMap((org) => Array.from(org.servicesById.entries()))
    );
    const visitServicesByVisitId = new Map(
        organizations.flatMap((org) => Array.from(org.visitServicesByVisitId.entries()))
    );
    const visitMkbByVisitId = new Map(
        organizations.flatMap((org) => Array.from(org.visitMkbByVisitId.entries()))
    );
    const indexMs = Date.now() - indexStartedAt;

    console.log("[excelDataset] timing", {
        readMs,
        indexMs,
        totalMs: Date.now() - startedAt,
        organizations: organizationKeys,
    });

    return {
        loadedAt: new Date().toISOString(),
        sourceOrganizations,
        organizations,
        filterStats,
        employeesById,
        visitsById,
        servicesById,
        visitServicesByVisitId,
        visitMkbByVisitId,
    };
}
