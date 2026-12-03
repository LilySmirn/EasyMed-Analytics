/** Format LFL percent for UI: up to 2 decimals, no trailing zeros, Russian comma. */
export function formatLflPercentLabel(percent: number): string {
    const rounded = Math.round(percent * 100) / 100;
    if (rounded === 0) {
        return "0%";
    }

    const absolute = Math.abs(rounded)
        .toFixed(2)
        .replace(/\.?0+$/, "")
        .replace(".", ",");

    if (rounded > 0) {
        return `+${absolute}%`;
    }

    return `−${absolute}%`;
}

export function roundLflPercent(percent: number): number {
    return Math.round(percent * 100) / 100;
}
