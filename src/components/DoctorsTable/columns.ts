import type { TableColumnSize } from "@/components/Table";
import { Doctor } from "./DoctorsTable";
import { VISITS_WITHOUT_ASSIGNMENTS_HINT } from "@/lib/analytics/formulas/countRegisteredAssignments.js";
import { ASSIGNED_BEYOND_KR_HINT } from "@/lib/analytics/formulas/countAssignedBeyondKr.js";

export type ColumnConfig = TableColumnSize & {
    label: string;
    key: keyof Doctor;
    sortable?: boolean;
    color?: "reverse" | boolean;
    link?: boolean;
    hidden?: boolean;
    align?: "left" | "center";
    title?: string;
};

export const qualityColumns: ColumnConfig[] = [
    { label: "ФИО", key: "fullName", sortable: true, link: true, minWidth: 280, align: "left" },
    { label: "Приёмы", key: "appointments", sortable: true, width: 88, minWidth: 88, align: "center" },
    { label: "Первичные приёмы", key: "primary", sortable: true, width: 116, minWidth: 116, align: "center" },
    { label: "Повторные приёмы", key: "repeatAppointments", sortable: true, width: 116, minWidth: 116, align: "center" },
    { label: "ОУКР", key: "requiredKR", sortable: true, width: 84, minWidth: 84, align: "center", hidden: true },
    { label: "Средняя назначаемость ОУКР", key: "assignedOUKRAvg", sortable: true, color: true, width: 152, minWidth: 152, align: "center" },
    { label: "Выполнено пациентами", key: "servicesCompletedPercent", sortable: true, color: true, width: 132, minWidth: 132, align: "center", hidden: true },
    { label: "Назначено сверх КР", key: "overKR", sortable: true, width: 132, minWidth: 132, align: "center", title: ASSIGNED_BEYOND_KR_HINT },
    { label: "Назначено всего услуг", key: "totalServices", sortable: true, width: 132, minWidth: 132, align: "center" },
    { label: "Ср. назначаемость на прием", key: "avgServicesPerVisit", sortable: true, width: 150, minWidth: 150, align: "center" },
    { label: "Приемов без назначений", key: "noServices", sortable: true, width: 132, minWidth: 132, align: "center", title: VISITS_WITHOUT_ASSIGNMENTS_HINT },
];

export const financeColumns: ColumnConfig[] = [
    { label: "ФИО", key: "fullName", sortable: true, link: true, minWidth: 280, align: "left" },
    { label: "Приёмы", key: "appointments", sortable: true, width: 88, minWidth: 88, align: "center" },
    { label: "Первичные приёмы", key: "primary", sortable: true, width: 116, minWidth: 116, align: "center" },
    { label: "Повторные приёмы", key: "repeatAppointments", sortable: true, width: 116, minWidth: 116, align: "center" },
    { label: "Приемов без назначений", key: "noServices", sortable: true, width: 132, minWidth: 132, align: "center", title: VISITS_WITHOUT_ASSIGNMENTS_HINT },
    { label: "ОУКР", key: "requiredKR", sortable: true, width: 84, minWidth: 84, align: "center", hidden: true },
    { label: "Средняя назначаемость ОУКР", key: "assignedOUKRAvg", sortable: true, color: true, width: 152, minWidth: 152, align: "center" },
    { label: "Доля недореализованных ОУКР", key: "lostOUKRPercent", sortable: true, color: "reverse", hidden: true, width: 160, minWidth: 160, align: "center" },
    { label: "Назначено всего услуг", key: "totalServices", sortable: true, width: 132, minWidth: 132, align: "center" },
    { label: "Выполнено пациентами", key: "servicesCompletedPercent", sortable: true, color: true, width: 132, minWidth: 132, align: "center", hidden: true },
    { label: "Ср. назначаемость на прием", key: "avgServicesPerVisit", sortable: true, width: 150, minWidth: 150, align: "center" },
    { label: "Выручка", key: "revenue", sortable: true, width: 112, minWidth: 112, align: "center" },
    { label: "Ср.чек", key: "avgBill", sortable: true, width: 96, minWidth: 96, align: "center" },
    { label: "Потенциальная выручка", key: "potentialRevenue", sortable: true, width: 148, minWidth: 148, align: "center" },
    { label: "Недореализованные ОУКР", key: "lostOUKRRevenue", sortable: true, width: 168, minWidth: 168, align: "center" },
];
