import type { TableColumnSize } from "@/components/Table";
import { Specialty } from "./SpecialtiesTable";
import { VISITS_WITHOUT_ASSIGNMENTS_HINT } from "@/lib/analytics/formulas/countRegisteredAssignments.js";
import { ASSIGNED_BEYOND_KR_HINT } from "@/lib/analytics/formulas/countAssignedBeyondKr.js";
import { OUKR_DEVIATION_HINT } from "@/lib/analytics/formulas/oukrDeviation.js";

export interface ColumnConfig extends TableColumnSize {
    key: keyof Specialty;
    label: string;
    link?: boolean;
    color?: "reverse" | boolean;
    hidden?: boolean;
    align?: "left" | "center";
    title?: string;
}

export const qualityColumns: ColumnConfig[] = [
    { key: "name", label: "Название специальности", link: true, minWidth: 300, align: "left" },
    { key: "appointments", label: "Количество приёмов", width: 128, minWidth: 128, align: "center" },
    { key: "noServices", label: "Приемов без назначений", width: 132, minWidth: 132, align: "center", title: VISITS_WITHOUT_ASSIGNMENTS_HINT },
    { key: "requiredKR", label: "ОУКР", width: 84, minWidth: 84, align: "center" },
    { key: "assignedOUKRAvg", label: "Средняя назначаемость ОУКР", width: 152, minWidth: 152, align: "center" },
    { key: "servicesCompletedPercent", label: "Выполнено пациентами", width: 132, minWidth: 132, align: "center", color: true },
    { key: "deviationOUKRPercent", label: "Отклонение ОУКР", width: 136, minWidth: 136, align: "center", title: OUKR_DEVIATION_HINT },
    { key: "avgOUKRAssign", label: "Ср. назначаемость по ОУКР", width: 156, minWidth: 156, align: "center" },
    { key: "avgServicesPerVisit", label: "Ср. назначаемость по нозологии", width: 160, minWidth: 160, align: "center" },
    { key: "totalServices", label: "Назначено всего услуг", width: 132, minWidth: 132, align: "center" },
    { key: "overKR", label: "Назначено сверх КР", width: 132, minWidth: 132, align: "center", title: ASSIGNED_BEYOND_KR_HINT },
];

export const financeColumns: ColumnConfig[] = [
    { key: "name", label: "Название специальности", link: true, minWidth: 300, align: "left" },
    { key: "appointments", label: "Приёмы", width: 88, minWidth: 88, align: "center" },
    { key: "noServices", label: "Приемов без назначений", width: 132, minWidth: 132, align: "center", title: VISITS_WITHOUT_ASSIGNMENTS_HINT },
    { key: "requiredKR", label: "ОУКР", width: 84, minWidth: 84, align: "center" },
    { key: "totalServices", label: "Назначено всего услуг", width: 132, minWidth: 132, align: "center" },
    { key: "servicesCompletedPercent", label: "Выполнено пациентами", width: 132, minWidth: 132, align: "center", color: true },
    { key: "assignedOUKRAvg", label: "Средняя назначаемость ОУКР", width: 152, minWidth: 152, align: "center" },
    { key: "lostOUKRRevenue", label: "Недореализованные ОУКР", width: 168, minWidth: 168, align: "center" },
    { key: "avgOUKRAssign", label: "Ср. назначаемость по ОУКР", width: 156, minWidth: 156, align: "center" },
    {
        key: "lostOUKRPercent",
        label: "Доля недореализованных ОУКР",
        width: 160,
        minWidth: 160,
        align: "center",
        color: "reverse",
        hidden: true,
    },
    { key: "avgServicesPerVisit", label: "Ср. назначаемость по нозологии", width: 160, minWidth: 160, align: "center" },
    { key: "revenue", label: "Выручка", width: 112, minWidth: 112, align: "center" },
    { key: "avgBill", label: "Ср.чек", width: 96, minWidth: 96, align: "center" },
    { key: "potentialRevenue", label: "Потенциальная выручка", width: 148, minWidth: 148, align: "center" },
];
