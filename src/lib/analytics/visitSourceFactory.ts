import { createExcelAnalyticalVisitSource } from "@/lib/excelDataset/analyticalVisitSource";
import { isExcelDataSource } from "@/lib/dataSource";
import type { AnalyticalVisitSource } from "@/lib/analytics/types";

/**
 * Resolve the active analytical visit source for server-side analytics.
 * Today: Excel. Later: clinic API — swap here without touching process/metrics.
 */
export function getAnalyticalVisitSource(): AnalyticalVisitSource | null {
    if (isExcelDataSource()) {
        return createExcelAnalyticalVisitSource();
    }
    return null;
}
