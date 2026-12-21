import { formatMoney } from "@/lib/excelDataset/format";
import type { AnalyticalService } from "@/lib/analytics/types";
import type {
    ExcelDataset,
    ExcelService,
    ExcelVisitService,
} from "@/lib/excelDataset/types";
import { resolveExcelServiceCode } from "@/lib/excelDataset/resolveExcelServiceCode.js";
import { isTechnicalAssignmentLine } from "@/lib/analytics/formulas/countRegisteredAssignments.js";

/**
 * In-memory analytical visits cache namespace.
 * Bump when the visit→AnalyticalService mapping semantics change.
 */
export const ANALYTICAL_VISITS_NAMESPACE = "analytical-visits:v3";
export const ANALYTICAL_VISITS_KEY = "all";

/**
 * Map one visit-service line to AnalyticalService / appointment detail fields.
 *
 * Internal serviceSourceId remains on `id` / `serviceId` for linkage.
 * It must NEVER be used as a medical service code when the catalog code is empty.
 */
export function mapExcelVisitServiceLine(
    visitId: string,
    item: ExcelVisitService,
    service: ExcelService | undefined,
    index: number
): AnalyticalService {
    const unitPrice = item.price ?? service?.price ?? null;
    const linePrice =
        item.totalPrice != null
            ? item.totalPrice
            : unitPrice != null && item.qty != null
              ? unitPrice * item.qty
              : unitPrice;

    const originalName = service?.name || "";
    const normalizedName = service?.normalizedName || "";
    const newName = service?.newName || "";
    const displayName =
        service?.displayName ||
        newName ||
        normalizedName ||
        originalName ||
        `Услуга ${item.serviceSourceId}`;

    return {
        id: `${visitId}-${item.serviceSourceId}-${index}`,
        serviceId: item.serviceId,
        // Absent catalog code stays absent — do not substitute serviceSourceId.
        code: resolveExcelServiceCode(service?.code),
        name: displayName,
        originalName,
        normalizedName,
        newName,
        price: formatMoney(linePrice),
        qty: item.qty ?? null,
        serviceSourceId: item.serviceSourceId,
    };
}

export function mapExcelVisitServices(
    visitId: string,
    dataset: Pick<ExcelDataset, "visitServicesByVisitId" | "servicesById">
): AnalyticalService[] {
    const visitServices = dataset.visitServicesByVisitId.get(visitId) ?? [];
    return visitServices.flatMap((item, index) => {
        if (isTechnicalAssignmentLine(item)) return [];
        const service = dataset.servicesById.get(item.serviceId);
        return [mapExcelVisitServiceLine(visitId, item, service, index)];
    });
}
