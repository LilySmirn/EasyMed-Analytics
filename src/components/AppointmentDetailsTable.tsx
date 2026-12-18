"use client";

import React, { useState } from "react";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
    TableRoot,
    type TableColumnSize,
} from "@/components/Table";
import { MissingDataValue } from "@/components/MissingDataValue";
import { TableLoadingRow } from "@/components/TableLoadingState";
import { buildConditionView } from "@/lib/clinicalRecommendations/conditionBlocks.js";
import type {
    ClinicalTableSectionId,
    MeasureVariant,
} from "@/lib/clinicalRecommendations/types";

export interface AppointmentDetail {
    id: string;
    serviceId: string;
    code: string;
    name: string;
    assigned: boolean | null;
    reasonNotAssigned: string;
    price: string | null;
    completed: boolean | null;
    isClinicalRecommendation: boolean | null;
    isRequiredByClinicalRecommendation: boolean | null;
    missingMetricsHint?: string;
    section?: ClinicalTableSectionId;
    variants?: MeasureVariant[];
    priceAccountedInSection?: ClinicalTableSectionId | null;
}

interface Props {
    data: AppointmentDetail[];
    statusMessage?: string | null;
    loadingRecommendations?: boolean;
    loading?: boolean;
}

function YesNoOrMissing({ value }: { value: boolean | null }) {
    if (value == null) {
        return <MissingDataValue />;
    }

    return <>{value ? "Да" : "Нет"}</>;
}

const DETAIL_COLUMNS: TableColumnSize[] = [
    { minWidth: 340 },
    { width: 108, minWidth: 108 },
    { width: 240, minWidth: 240 },
    { width: 180, minWidth: 180 },
    { width: 132, minWidth: 132 },
];

const SECTION_ORDER: ClinicalTableSectionId[] = [
    "required-diagnostics",
    "indicated-diagnostics",
    "treatment",
    "medications",
    "vaccination",
    "other",
    "beyond-kr",
    "factual-unmatched",
];

const SECTION_TITLES: Record<ClinicalTableSectionId, string> = {
    "required-diagnostics": "Диагностика обязательная",
    "indicated-diagnostics": "Диагностика по показаниям",
    treatment: "Лечение",
    medications: "Медикаменты",
    vaccination: "Вакцинация",
    other: "Прочее",
    "beyond-kr": "Сверх КР",
    "factual-unmatched": "Услуги из выгрузки",
};

const PRICE_ACCOUNTED_HINT: Record<ClinicalTableSectionId, string> = {
    "required-diagnostics": "учтена в обязательной диагностике",
    "indicated-diagnostics": "учтена в диагностике по показаниям",
    treatment: "учтена в лечении",
    medications: "учтена в медикаментах",
    vaccination: "учтена в вакцинации",
    other: "учтена в «Прочее»",
    "beyond-kr": "учтена в «Сверх КР»",
    "factual-unmatched": "учтена в услугах из выгрузки",
};

/** Medications are a stub — never render the category header. */
const HIDDEN_SECTIONS = new Set<ClinicalTableSectionId>(["medications"]);

function resolveSection(item: AppointmentDetail): ClinicalTableSectionId | "legacy-unclassified" {
    if (item.section) return item.section;

    if (item.isClinicalRecommendation === true && item.isRequiredByClinicalRecommendation === true) {
        return "required-diagnostics";
    }
    if (item.isClinicalRecommendation === true) {
        return "indicated-diagnostics";
    }
    if (item.isClinicalRecommendation === false) {
        return "beyond-kr";
    }
    return "legacy-unclassified";
}

export function AppointmentDetailsTable({
    data,
    statusMessage,
    loadingRecommendations = false,
    loading = false,
}: Props) {
    const [openConditionIds, setOpenConditionIds] = useState<Set<string>>(() => new Set());

    const toggleConditions = (rowId: string) => {
        setOpenConditionIds((current) => {
            const next = new Set(current);
            if (next.has(rowId)) next.delete(rowId);
            else next.add(rowId);
            return next;
        });
    };

    const hasClinicalFlags = data.some(
        (item) =>
            item.section != null ||
            item.isClinicalRecommendation != null ||
            item.isRequiredByClinicalRecommendation != null
    );

    const groups = new Map<ClinicalTableSectionId | "legacy-unclassified", AppointmentDetail[]>();
    for (const item of data) {
        const section = resolveSection(item);
        const bucket = groups.get(section);
        if (bucket) bucket.push(item);
        else groups.set(section, [item]);
    }

    const renderGroup = (title: string, groupData: AppointmentDetail[]) => {
        // Hide empty categories entirely (including required diagnostics with zero measures).
        if (groupData.length === 0) return null;

        return (
            <>
                <TableRow className="bg-blue-100 [&>td]:bg-blue-100">
                    <TableCell colSpan={5} className="text-black py-1.5">
                        {title}
                    </TableCell>
                </TableRow>

                {groupData.map((d) => {
                    const conditions = buildConditionView(d.variants);
                    const conditionsOpen = openConditionIds.has(d.id);
                    const priceHint = d.priceAccountedInSection
                        ? PRICE_ACCOUNTED_HINT[d.priceAccountedInSection]
                        : null;

                    return (
                        <React.Fragment key={d.id}>
                            <TableRow>
                                <TableCell>
                                    <div className="min-w-0 break-words">{d.name}</div>
                                    {conditions.label ? (
                                        <button
                                            type="button"
                                            className="mt-1 inline-flex max-w-full text-left text-[0.92em] font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                                            aria-expanded={conditionsOpen}
                                            aria-controls={`${d.id}-conditions`}
                                            onClick={() => toggleConditions(d.id)}
                                        >
                                            {conditionsOpen ? "▾" : "▸"} {conditions.label}
                                        </button>
                                    ) : null}
                                </TableCell>
                                <TableCell className="text-center">
                                    <YesNoOrMissing value={d.assigned} />
                                </TableCell>
                                <TableCell className="text-left">
                                    {d.assigned === true ? (
                                        "-"
                                    ) : (
                                        <MissingDataValue
                                            value={
                                                d.assigned == null ? null : d.reasonNotAssigned
                                            }
                                        />
                                    )}
                                </TableCell>
                                <TableCell className="text-center">
                                    {priceHint ? (
                                        <span
                                            className="break-words text-gray-500 dark:text-gray-400"
                                            title={`Стоимость ${priceHint}`}
                                        >
                                            {priceHint}
                                        </span>
                                    ) : (
                                        <MissingDataValue value={d.price} />
                                    )}
                                </TableCell>
                                <TableCell className="text-center">
                                    {d.assigned === false ? (
                                        "-"
                                    ) : (
                                        <YesNoOrMissing value={d.completed} />
                                    )}
                                </TableCell>
                            </TableRow>
                            {conditions.label && conditionsOpen ? (
                                <TableRow>
                                    <TableCell
                                        id={`${d.id}-conditions`}
                                        colSpan={5}
                                        className="bg-gray-50 py-2 dark:bg-gray-900"
                                    >
                                        <div className="min-w-0 space-y-3 break-words">
                                            {conditions.blocks.map((block, index) => (
                                                <div
                                                    key={`${d.id}-condition-${index}`}
                                                    className="min-w-0 space-y-1"
                                                >
                                                    {conditions.blocks.length > 1 ? (
                                                        <div className="font-medium text-gray-600 dark:text-gray-300">
                                                            Вариант {index + 1}
                                                        </div>
                                                    ) : null}
                                                    {block.lines.map((line) => (
                                                        <p
                                                            key={line.label}
                                                            className="min-w-0 break-words"
                                                        >
                                                            <span className="text-gray-500 dark:text-gray-400">
                                                                {line.label}:{" "}
                                                            </span>
                                                            {line.text}
                                                        </p>
                                                    ))}
                                                </div>
                                            ))}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : null}
                        </React.Fragment>
                    );
                })}
            </>
        );
    };

    const unclassifiedData = groups.get("legacy-unclassified") ?? [];

    return (
        <div className="space-y-3">
            {!loading && (loadingRecommendations || statusMessage) && (
                <div className="text-sm text-gray-600" role="status" aria-live="polite">
                    {loadingRecommendations ? "Загрузка клинических рекомендаций…" : null}
                    {!loadingRecommendations && statusMessage ? statusMessage : null}
                </div>
            )}

            <TableRoot stickyHeader>
                <Table columns={DETAIL_COLUMNS}>
                    <TableHead>
                        <TableRow>
                            <TableHeaderCell>Название назначения/услуги</TableHeaderCell>
                            <TableHeaderCell className="text-center">Назначено</TableHeaderCell>
                            <TableHeaderCell className="text-left">
                                Причина неназначения
                            </TableHeaderCell>
                            <TableHeaderCell className="text-center">Стоимость услуги</TableHeaderCell>
                            <TableHeaderCell className="text-center">
                                Выполнено пациентами
                            </TableHeaderCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {loading ? (
                            <TableLoadingRow colSpan={5} />
                        ) : data.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={5} className="text-center text-gray-500">
                                    <MissingDataValue value={null} />
                                    <span className="ml-2 text-sm">
                                        Нет связанных услуг в текущей выгрузке
                                    </span>
                                </TableCell>
                            </TableRow>
                        ) : hasClinicalFlags ? (
                            <>
                                {SECTION_ORDER.map((sectionId) => {
                                    if (HIDDEN_SECTIONS.has(sectionId)) return null;
                                    if (sectionId === "factual-unmatched") return null;

                                    return (
                                        <React.Fragment key={sectionId}>
                                            {renderGroup(
                                                SECTION_TITLES[sectionId],
                                                groups.get(sectionId) ?? []
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                                {renderGroup(
                                    SECTION_TITLES["factual-unmatched"],
                                    groups.get("factual-unmatched") ?? []
                                )}
                                {renderGroup(
                                    "Услуги из выгрузки (без статуса КР)",
                                    unclassifiedData
                                )}
                            </>
                        ) : (
                            renderGroup("Услуги из выгрузки", unclassifiedData)
                        )}
                    </TableBody>
                </Table>
            </TableRoot>
        </div>
    );
}
