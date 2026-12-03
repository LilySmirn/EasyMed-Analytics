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
}

interface Props {
    data: AppointmentDetail[];
}

function YesNoOrMissing({ value }: { value: boolean | null }) {
    if (value == null) {
        return <MissingDataValue />;
    }

    return <>{value ? "Да" : "Нет"}</>;
}

export function AppointmentDetailsTable({ data }: Props) {
    const hasClinicalFlags = data.some(
        (item) =>
            item.isClinicalRecommendation != null ||
            item.isRequiredByClinicalRecommendation != null
    );

    const mandatoryServicesData = data.filter(
        (d) => d.isClinicalRecommendation === true && d.isRequiredByClinicalRecommendation === true
    );
    const indicationServicesData = data.filter(
        (d) => d.isClinicalRecommendation === true && d.isRequiredByClinicalRecommendation !== true
    );
    const nonClinicalData = data.filter((d) => d.isClinicalRecommendation === false);
    const unclassifiedData = data.filter(
        (d) => d.isClinicalRecommendation == null && d.isRequiredByClinicalRecommendation == null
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
        <TableRoot>
            <Table>
                <TableHead>
                    <TableRow>
                        <TableHeaderCell>Название назначения/услуги</TableHeaderCell>
                        <TableHeaderCell className="text-center">Назначено</TableHeaderCell>
                        <TableHeaderCell className="text-center">Причина неназначения</TableHeaderCell>
                        <TableHeaderCell className="text-center">Стоимость услуги</TableHeaderCell>
                        <TableHeaderCell className="text-center">Выполнено пациентами</TableHeaderCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {data.length === 0 ? (
                        <TableRow>
                            <TableCell colSpan={5} className="text-center text-gray-500">
                                <MissingDataValue value={null} />
                                <span className="ml-2 text-sm">Нет связанных услуг в текущей выгрузке</span>
                            </TableCell>
                        </TableRow>
                    ) : hasClinicalFlags ? (
                        <>
                            {renderGroup("Обязательные услуги", mandatoryServicesData)}
                            {renderGroup("Услуги по показаниям", indicationServicesData)}
                            {renderGroup("Не по клиническим рекомендациям", nonClinicalData)}
                            {renderGroup("Услуги из выгрузки (без статуса КР)", unclassifiedData)}
                        </>
                    ) : (
                        renderGroup("Услуги из выгрузки", unclassifiedData)
                    )}
                </TableBody>
            </Table>
        </TableRoot>
    );
}
