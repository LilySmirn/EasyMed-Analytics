export { getDataSource, isExcelDataSource, getActiveDatasetKey } from "@/lib/dataSource";
export {
    getExcelDataset,
    clearExcelDatasetCache,
    getExcelDatasetCacheInfo,
    getDataPeriodFromDataset,
} from "@/lib/excelDataset/cache";
export {
    queryExcelAppointments,
    getExcelAppointmentById,
    getExcelAppointmentDetailsPayload,
    getExcelAppointmentDetailsMap,
    getExcelVisitSummary,
    findExcelEmployee,
    type AppointmentsQuery,
    type AppointmentsQueryResult,
    type ExcelAppointmentListItem,
    type ExcelAppointmentDetailItem,
    type ExcelAppointmentDetailsPayload,
} from "@/lib/excelDataset/appointments";
export {
    queryExcelEmployees,
    queryExcelSpecialties,
    getExcelSpecialtyOptions,
    getExcelOrganizationOptions,
    type ExcelEmployeeListItem,
    type ExcelSpecialtyListItem,
    type EmployeesQuery,
} from "@/lib/excelDataset/employees";
export {
    queryExcelNosologies,
    queryExcelNosologyDoctors,
    getExcelNosologyDiagnostics,
    formatNosologyDisplayName,
    type ExcelNosologyListItem,
    type ExcelNosologyDoctorListItem,
    type NosologiesQuery,
    type NosologyDiagnostics,
    type NosologyNameDiscrepancy,
} from "@/lib/excelDataset/nosologies";
export {
    filterOrganizationDatasetForAnalytics,
    isNonEmptyMkbCode,
} from "@/lib/excelDataset/filterAnalytical";
export { formatEmployeeLabel } from "@/lib/excelDataset/filterUtils";
export {
    queryExcelHomeMetrics,
    filterVisitsForHomeMetrics,
    getPreviousComparablePeriod,
    isFullCalendarMonth,
    HOME_AVAILABLE_CARD_TITLES,
    HOME_UNAVAILABLE_CARD_TITLES,
    type HomeMetricsQuery,
    type HomeMetricTotals,
    type HomeLflMetric,
    type HomeLflByCard,
    type ExcelHomeMetricsResult,
} from "@/lib/excelDataset/homeMetrics";
export {
    MISSING_DATA_HINT,
    MISSING_DATA_LABEL,
    ORGANIZATION_META,
    type OrganizationKey,
    type ExcelOrganizationFilterStats,
} from "@/lib/excelDataset/types";
