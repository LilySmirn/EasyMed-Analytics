import React from "react";
import { ChevronUp, ChevronDown } from "lucide-react";

interface SortableHeaderProps {
    label: string;
    columnKey: string;
    sortConfig: { key: string; direction: "asc" | "desc" } | null;
    onSort: (key: string) => void;
    title?: string;
}

export const SortableHeader: React.FC<SortableHeaderProps> = ({
    label,
    columnKey,
    sortConfig,
    onSort,
    title,
}) => {
    const isActive = sortConfig?.key === columnKey;

    return (
        <div
            className="inline-flex max-w-full min-w-0 cursor-pointer select-none items-start gap-1"
            title={title}
            onClick={() => onSort(columnKey)}
        >
            <span className="min-w-0 break-words">{label}</span>
            <span className="inline-flex shrink-0 flex-col items-center gap-0.5">
                <ChevronUp
                    size={14}
                    className={isActive && sortConfig?.direction === "asc" ? "text-black" : "text-gray-300"}
                />
                <ChevronDown
                    size={14}
                    className={isActive && sortConfig?.direction === "desc" ? "text-black" : "text-gray-300"}
                />
            </span>
        </div>
    );
};
