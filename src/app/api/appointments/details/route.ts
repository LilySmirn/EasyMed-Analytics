import { NextResponse } from "next/server";
import { appointmentsDetails } from "@/app/data/mockAppointmentDetails";
import { isExcelDataSource } from "@/lib/dataSource";
import { getExcelAppointmentDetailsMap } from "@/lib/excelDataset/appointments";

export async function GET(request: Request) {
    if (isExcelDataSource()) {
        const { searchParams } = new URL(request.url);
        const idsParam = searchParams.get("ids");
        const visitIds = idsParam
            ? idsParam
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean)
            : undefined;

        // Without explicit ids avoid dumping the full visit-service map to the client.
        const detailsMap = visitIds ? await getExcelAppointmentDetailsMap(visitIds) : {};

        return NextResponse.json(detailsMap, {
            headers: {
                "X-Data-Source": "excel",
            },
        });
    }

    const normalizedDetails = Object.fromEntries(
        Object.entries(appointmentsDetails).map(([appointmentId, details]) => [
            appointmentId,
            details.map((detail, index) => ({
                id: `${appointmentId}-${detail.id}-${index}`,
                serviceId: detail.id,
                code: detail.id,
                name: detail.name,
                assigned: detail.assigned,
                completed: detail.done,
                reasonNotAssigned: detail.reason,
                price: detail.cost,
                isClinicalRecommendation: detail.clinical,
                isRequiredByClinicalRecommendation: Boolean(detail.mandatoryOukr),
            })),
        ])
    );

    return NextResponse.json(normalizedDetails, {
        headers: {
            "X-Data-Source": "mock",
        },
    });
}
