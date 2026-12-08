import type { FilterableVisit } from "@/lib/analytics/filters/types";
import type { ExcelDataset, ExcelVisit } from "@/lib/excelDataset/types";

/**
 * Map analytical Excel visits into the shared FilterableVisit shape.
 * Includes specialty and unique MKB codes without dropping extra diagnoses later.
 */
export function mapExcelVisitsToFilterable(
    dataset: ExcelDataset,
    visits: ExcelVisit[] = dataset.organizations.flatMap((org) => org.visits)
): Array<ExcelVisit & FilterableVisit & { mkbCodes: string[]; specialty: string | null }> {
    return visits.map((visit) => {
        const employee = dataset.employeesById.get(visit.employeeId);
        const mkbRows = dataset.visitMkbByVisitId.get(visit.id) ?? [];
        const mkbCodes = uniqueTrimmedCodes(mkbRows.map((row) => row.codeMkb));

        return {
            ...visit,
            visitType: visit.type,
            specialty: employee?.position ?? null,
            mkbCodes,
        };
    });
}

function uniqueTrimmedCodes(codes: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of codes) {
        const code = String(raw ?? "").trim();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        result.push(code);
    }
    return result;
}
