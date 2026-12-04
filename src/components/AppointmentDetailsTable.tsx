"use client";

import React from "react";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
    TableRoot,
} from "@/components/Table";
import { MissingDataValue } from "@/components/MissingDataValue";
import type { ClinicalTableSectionId } from "@/lib/clinicalRecommendations/types";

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
}

interface Props {
    data: AppointmentDetail[];
    statusMessage?: string | null;
    loadingRecommendations?: boolean;
}

function YesNoOrMissing({ value }: { value: boolean | null }) {
    if (value == null) {
        return <MissingDataValue />;
    }

    return <>{value ? "Да" : "Нет"}</>;
}

function resolveSection(item: AppointmentDetail): ClinicalTableSectionId | "legacy-unclassified" {
    if (item.section) return item.section;

    if (item.isClinicalRecommendation === true && item.isRequiredByClinicalRecommendation === true) {
        return "required-diagnostics";
    }
    if (item.isClinicalRecommendation === true) {
        return "indicated-diagnostics";
    }
    if (item.isClinicalRecommendation === false) {
        return "other";
    }
    return "legacy-unclassified";
}

export function AppointmentDetailsTable({
    data,
    statusMessage,
    loadingRecommendations = false,
}: Props) {
    const hasClinicalFlags = data.some(
        (item) =>
            item.section != null ||
            item.isClinicalRecommendation != null ||
            item.isRequiredByClinicalRecommendation != null
    );

    const mandatoryServicesData = data.filter(
        (item) => resolveSection(item) === "required-diagnostics"
    );
    const indicationServicesData = data.filter(
        (item) => resolveSection(item) === "indicated-diagnostics"
    );
    const otherData = data.filter((item) => resolveSection(item) === "other");
    const unclassifiedData = data.filter(
        (item) => resolveSection(item) === "legacy-unclassified"
    );

    const renderGroup = (title: string, groupData: AppointmentDetail[]) => {
        if (groupData.length === 0) return null;

        return (
            <>
                <TableRow className="bg-blue-100 [&>td]:bg-blue-100">
                    <TableCell colSpan={5} className="text-black py-1.5">
                        {title}
                    </TableCell>
                </TableRow>

                {groupData.map((d) => (
                    <TableRow key={d.id}>
                        <TableCell>{d.name}</TableCell>
                        <TableCell className="text-center">
                            <YesNoOrMissing value={d.assigned} />
                        </TableCell>
                        <TableCell className="text-center">
                            {d.assigned === true ? (
                                "-"
                            ) : (
                                <MissingDataValue
                                    value={d.assigned == null ? null : d.reasonNotAssigned}
                                />
                            )}
                        </TableCell>
                        <TableCell className="text-center">
                            <MissingDataValue value={d.price} />
                        </TableCell>
                        <TableCell className="text-center">
                            {d.assigned === false ? (
                                "-"
                            ) : (
                                <YesNoOrMissing value={d.completed} />
                            )}
                        </TableCell>
                    </TableRow>
                ))}
            </>
        );
    };

    return (
        <div className="space-y-3">
            {(loadingRecommendations || statusMessage) && (
                <div className="text-sm text-gray-600" role="status" aria-live="polite">
                    {loadingRecommendations ? "Загрузка клинических рекомендаций…" : null}
                    {!loadingRecommendations && statusMessage ? statusMessage : null}
                </div>
            )}

            <TableRoot>
                <Table>
                    <TableHead>
                        <TableRow>
                            <TableHeaderCell>Название назначения/услуги</TableHeaderCell>
                            <TableHeaderCell className="text-center">Назначено</TableHeaderCell>
                            <TableHeaderCell className="text-center">
                                Причина неназначения
                            </TableHeaderCell>
                            <TableHeaderCell className="text-center">Стоимость услуги</TableHeaderCell>
                            <TableHeaderCell className="text-center">
                                Выполнено пациентами
                            </TableHeaderCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {data.length === 0 ? (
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
                                {renderGroup("Диагностика обязательная", mandatoryServicesData)}
                                {renderGroup("Диагностика по показаниям", indicationServicesData)}
                                {renderGroup("Прочее", otherData)}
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
