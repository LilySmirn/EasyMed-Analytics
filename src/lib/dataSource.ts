export type DataSourceMode = "mock" | "excel";

const VALID_SOURCES = new Set<DataSourceMode>(["mock", "excel"]);

export function getDataSource(): DataSourceMode {
    const raw =
        process.env.DATA_SOURCE?.trim().toLowerCase() ||
        process.env.NEXT_PUBLIC_DATA_SOURCE?.trim().toLowerCase() ||
        "mock";

    if (VALID_SOURCES.has(raw as DataSourceMode)) {
        return raw as DataSourceMode;
    }

    return "mock";
}

export function isExcelDataSource(): boolean {
    return getDataSource() === "excel";
}

export function getExcelDatasetKey(): string {
    return "excel-dataset";
}

export function getMockDatasetKey(): string {
    return "mock-dataset";
}

export function getActiveDatasetKey(): string {
    return isExcelDataSource() ? getExcelDatasetKey() : getMockDatasetKey();
}
