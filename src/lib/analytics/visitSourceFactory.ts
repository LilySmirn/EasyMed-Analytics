import { createExcelAnalyticalVisitSource } from "@/lib/excelDataset/analyticalVisitSource";
import { isExcelDataSource } from "@/lib/dataSource";
import type { AnalyticalVisitSource } from "@/lib/analytics/types";

/**
 * Resolve the active analytical visit source for server-side analytics.
 * Today: Excel. Later: clinic API — swap here without touching OUKR formulas.
 */
export function getAnalyticalVisitSource(): AnalyticalVisitSource | null {
    if (isExcelDataSource()) {
        return createExcelAnalyticalVisitSource();
    }
    return null;
}
