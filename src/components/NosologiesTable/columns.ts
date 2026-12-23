import type { TableColumnSize } from "@/components/Table";
import { Nosology } from "./NosologiesTable";
import { VISITS_WITHOUT_ASSIGNMENTS_HINT } from "@/lib/analytics/formulas/countRegisteredAssignments.js";
import { ASSIGNED_BEYOND_KR_HINT } from "@/lib/analytics/formulas/countAssignedBeyondKr.js";

export interface ColumnConfig extends TableColumnSize {
    key: keyof Nosology;
    label: string;
    color?: "reverse" | boolean;
    link?: boolean;
    hidden?: boolean;
    align?: "left" | "center";
    title?: string;
}

export const qualityColumns: ColumnConfig[] = [
    { key: "name", label: "Нозология", link: true, minWidth: 300, align: "left" },
    { key: "appointments", label: "Приёмы", width: 88, minWidth: 88, align: "center" },
    { key: "primaryAppointments", label: "Первичные приёмы", width: 116, minWidth: 116, align: "center" },
    { key: "repeatAppointments", label: "Повторные приёмы", width: 116, minWidth: 116, align: "center" },
    { key: "oukr", label: "ОУКР", width: 84, minWidth: 84, align: "center", hidden: true },
    { key: "assignedOUKRAvg", label: "Средняя назначаемость ОУКР", width: 152, minWidth: 152, align: "center", color: true },
    { key: "servicesCompletedPercent", label: "Выполнено пациентами", width: 132, minWidth: 132, align: "center", color: true, hidden: true },
    { key: "overKR", label: "Назначено сверх КР", width: 132, minWidth: 132, align: "center", title: ASSIGNED_BEYOND_KR_HINT },
    { key: "totalServicesAssigned", label: "Назначено всего услуг", width: 132, minWidth: 132, align: "center" },
    { key: "avgServicesPerVisit", label: "Ср. назначаемость на прием", width: 150, minWidth: 150, align: "center" },
    { key: "appointmentsWithoutServices", label: "Приемов без назначений", width: 132, minWidth: 132, align: "center", title: VISITS_WITHOUT_ASSIGNMENTS_HINT },
];

export const financeColumns: ColumnConfig[] = [
    { key: "name", label: "Нозология", link: true, minWidth: 300, align: "left" },
    { key: "appointments", label: "Приёмы", width: 88, minWidth: 88, align: "center" },
    { key: "primaryAppointments", label: "Первичные приёмы", width: 116, minWidth: 116, align: "center" },
    { key: "repeatAppointments", label: "Повторные приёмы", width: 116, minWidth: 116, align: "center" },
    { key: "appointmentsWithoutServices", label: "Приемов без назначений", width: 132, minWidth: 132, align: "center", title: VISITS_WITHOUT_ASSIGNMENTS_HINT },
    { key: "oukr", label: "ОУКР", width: 84, minWidth: 84, align: "center", hidden: true },
    { key: "assignedOUKRAvg", label: "Средняя назначаемость ОУКР", width: 152, minWidth: 152, align: "center", color: true },
    { key: "lostOUKRPercent", label: "Доля недореализованных ОУКР", width: 160, minWidth: 160, align: "center", color: "reverse", hidden: true },
    { key: "totalServicesAssigned", label: "Назначено всего услуг", width: 132, minWidth: 132, align: "center" },
    { key: "servicesCompletedPercent", label: "Выполнено пациентами", width: 132, minWidth: 132, align: "center", color: true, hidden: true },
    { key: "avgServicesPerVisit", label: "Ср. назначаемость на прием", width: 150, minWidth: 150, align: "center" },
    { key: "revenue", label: "Выручка", width: 112, minWidth: 112, align: "center" },
    { key: "avgCheck", label: "Ср.чек", width: 96, minWidth: 96, align: "center" },
    { key: "potentialRevenue", label: "Потенциальная выручка", width: 148, minWidth: 148, align: "center" },
    { key: "lostOUKRRevenue", label: "Недореализованные ОУКР", width: 168, minWidth: 168, align: "center" },
    { key: "patientRevenueLoss", label: "Не выполнено пациентами", width: 148, minWidth: 148, align: "center", color: "reverse" },
];
