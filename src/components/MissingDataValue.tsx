"use client";

import { MISSING_DATA_HINT, MISSING_DATA_LABEL } from "@/lib/excelDataset/types";

type MissingDataValueProps = {
    value?: string | number | null;
    suffix?: string;
    hint?: string;
    className?: string;
};

export function MissingDataValue({
    value,
    suffix = "",
    hint = MISSING_DATA_HINT,
    className,
}: MissingDataValueProps) {
    if (value == null || value === "") {
        return (
            <span className={className} title={hint}>
                {MISSING_DATA_LABEL}
            </span>
        );
    }

    return (
        <span className={className}>
            {value}
            {suffix}
        </span>
    );
}
