import { NextResponse } from "next/server";
import { appointmentsDetails } from "@/app/data/mockAppointmentDetails";
import type { AppointmentDetailsPayload } from "@/lib/clinicalRecommendations/types";
import { isExcelDataSource } from "@/lib/dataSource";
import { getExcelAppointmentDetailsPayload } from "@/lib/excelDataset/appointments";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
    const { id } = params;

    if (isExcelDataSource()) {
        const payload = await getExcelAppointmentDetailsPayload(id);

        // Analytical dataset only: visits without ICD are absent from the index.
        if (!payload) {
            return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
        }

        return NextResponse.json(payload, {
            headers: {
                "X-Data-Source": "excel",
                ...(payload.doctorId ? { "X-Doctor-Id": payload.doctorId } : {}),
                ...(payload.visitDate ? { "X-Visit-Date": payload.visitDate } : {}),
                ...(payload.visitNumber
                    ? { "X-Visit-Number": encodeURIComponent(payload.visitNumber) }
                    : {}),
                ...(payload.mkbCodes[0] ? { "X-Mkb-Code": payload.mkbCodes[0] } : {}),
                ...(payload.mkbCodes.length
                    ? { "X-Mkb-Codes": encodeURIComponent(payload.mkbCodes.join(",")) }
                    : {}),
                ...(payload.visitType ? { "X-Visit-Type": payload.visitType } : {}),
            },
        });
    }

    const details = appointmentsDetails[id] || [];
    const services = details.map((detail, index) => ({
        id: `${id}-${detail.id}-${index}`,
        serviceId: detail.id,
        code: detail.id,
        name: detail.name,
        originalName: detail.name,
        normalizedName: detail.name,
        newName: detail.name,
        assigned: detail.assigned,
        completed: detail.done,
        reasonNotAssigned: detail.reason,
        price: detail.cost,
        isClinicalRecommendation: detail.clinical,
        isRequiredByClinicalRecommendation: Boolean(detail.mandatoryOukr),
    }));

    const payload: AppointmentDetailsPayload = {
        services,
        mkbCodes: [],
        visitType: null,
        doctorId: null,
        visitDate: null,
        visitNumber: null,
        clinicalRecommendationIds: null,
        source: "mock",
    };

    return NextResponse.json(payload, {
        headers: {
            "X-Data-Source": "mock",
        },
    });
}
