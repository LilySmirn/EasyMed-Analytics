/**
 * Copy server or mock table rows into the appointment-details view model.
 * Keeps clinical variants for the conditions block. Rows without variants stay valid.
 *
 * @param {Array<Record<string, any>> | null | undefined} rows
 */
export function mapAppointmentDetailRows(rows) {
    return (rows ?? []).map((row) => ({
        id: row.id,
        serviceId: row.serviceId,
        code: row.code ?? "",
        name: row.name ?? "",
        assigned: row.assigned ?? null,
        reasonNotAssigned: row.reasonNotAssigned ?? "",
        price: row.price ?? null,
        completed: row.completed ?? null,
        isClinicalRecommendation: row.isClinicalRecommendation ?? null,
        isRequiredByClinicalRecommendation: row.isRequiredByClinicalRecommendation ?? null,
        missingMetricsHint: row.missingMetricsHint,
        section: row.section,
        variants: Array.isArray(row.variants) ? row.variants : [],
        priceAccountedInSection: row.priceAccountedInSection ?? null,
    }));
}
