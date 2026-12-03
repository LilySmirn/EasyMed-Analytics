import { MISSING_DATA_LABEL } from "@/lib/excelDataset/types";

export function formatMoney(value: number | null | undefined): string | null {
    if (value == null || !Number.isFinite(value)) {
        return null;
    }

    const rounded = Math.round(value);
    const formatted = Math.abs(rounded)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, " ");

    return `${rounded < 0 ? "-" : ""}${formatted} ₽`;
}

export function formatMissingValue(value: string | number | null | undefined): string {
    if (value == null || value === "") {
        return MISSING_DATA_LABEL;
    }

    return String(value);
}

export function toLocalDayTime(value: string | null | undefined): number | undefined {
    if (!value) return undefined;

    const [year, month, day] = value.split("-").map((item) => Number(item));
    if (!year || !month || !day) return undefined;

    return new Date(year, month - 1, day).getTime();
}
