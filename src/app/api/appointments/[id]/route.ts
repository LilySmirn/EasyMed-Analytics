import { NextResponse } from "next/server";
import { appointmentsDetails } from "@/app/data/mockAppointmentDetails";
import { isExcelDataSource } from "@/lib/dataSource";
import {
    getExcelAppointmentById,
    getExcelVisitSummary,
} from "@/lib/excelDataset/appointments";

export async function GET(req: Request, { params }: { params: { id: string } }) {
    const { id } = params;

    if (isExcelDataSource()) {
        const summary = await getExcelVisitSummary(id);

        // Analytical dataset only: visits without ICD are absent from the index.
        if (!summary) {
            return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
        }

        const details = await getExcelAppointmentById(id);

        return NextResponse.json(details, {
            headers: {
                "X-Data-Source": "excel",
                ...(summary.doctorId ? { "X-Doctor-Id": summary.doctorId } : {}),
                ...(summary.date ? { "X-Visit-Date": summary.date } : {}),
                ...(summary.number ? { "X-Visit-Number": encodeURIComponent(summary.number) } : {}),
                ...(summary.diagnosisType?.[0]?.mkbCode
                    ? { "X-Mkb-Code": summary.diagnosisType[0].mkbCode }
                    : {}),
            },
        });
    }

    const details = appointmentsDetails[id] || [];
    const normalizedDetails = details.map((detail, index) => ({
        id: `${id}-${detail.id}-${index}`,
        serviceId: detail.id,
        code: detail.id,
        name: detail.name,
        assigned: detail.assigned,
        completed: detail.done,
        reasonNotAssigned: detail.reason,
        price: detail.cost,
        isClinicalRecommendation: detail.clinical,
        isRequiredByClinicalRecommendation: Boolean(detail.mandatoryOukr),
    }));

    return NextResponse.json(normalizedDetails, {
        headers: {
            "X-Data-Source": "mock",
        },
    });
}
