import { NextResponse } from "next/server";
import { getActiveDatasetKey, getDataSource } from "@/lib/dataSource";
import { getExcelDataset, getExcelDatasetCacheInfo } from "@/lib/excelDataset/cache";
import { parseAllowedOrganizations } from "@/lib/excelDataset/paths";
import { ORGANIZATION_META } from "@/lib/excelDataset/types";

/**
 * Lightweight source metadata. Does not load Excel by default — mode/org list
 * come from env. dataPeriod is filled from the in-memory cache when warm, or
 * when ?ensureLoaded=1 is requested (e.g. empty-state copy that needs the period).
 */
export async function GET(request: Request) {
    const source = getDataSource();
    const { searchParams } = new URL(request.url);
    const ensureLoaded = searchParams.get("ensureLoaded") === "1";

    let dataPeriod: { from: string | null; to: string | null } | null = null;
    let excelCache = source === "excel" ? getExcelDatasetCacheInfo() : null;

    if (source === "excel") {
        if (excelCache?.loaded && excelCache.dataPeriod) {
            dataPeriod = excelCache.dataPeriod;
        } else if (ensureLoaded) {
            await getExcelDataset();
            excelCache = getExcelDatasetCacheInfo();
            dataPeriod = excelCache.dataPeriod;
        }
    }

    return NextResponse.json({
        source,
        datasetKey: getActiveDatasetKey(),
        dataPeriod,
        allowedOrganizations:
            source === "excel"
                ? parseAllowedOrganizations().map((key) => ({
                      key,
                      id: ORGANIZATION_META[key].organizationId,
                      branch: ORGANIZATION_META[key].branchValue,
                      label: ORGANIZATION_META[key].organizationLabel,
                  }))
                : [],
        excelCache,
    });
}
