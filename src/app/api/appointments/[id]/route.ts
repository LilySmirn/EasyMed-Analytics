import { NextResponse } from "next/server";
import { appointmentsDetails } from "@/app/data/mockAppointmentDetails";
import type { AppointmentDetailsPayload } from "@/lib/clinicalRecommendations/types";
import { isExcelDataSource } from "@/lib/dataSource";
import { getExcelAppointmentDetailsPayload } from "@/lib/excelDataset/appointments";
import { createAnalyticsService } from "@/lib/analytics/service/analyticsService";
import { getAnalyticalVisitSource } from "@/lib/analytics/visitSourceFactory";
import type { AnalyticalVisit } from "@/lib/analytics/types";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
    const { id } = params;

    if (isExcelDataSource()) {
        const payload = await getExcelAppointmentDetailsPayload(id);

        // Analytical dataset only: visits without ICD are absent from the index.
        if (!payload) {
            return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
        }

        const enriched = await enrichExcelAppointmentDetails(id, payload);

        return NextResponse.json(enriched, {
            headers: {
                "X-Data-Source": "excel",
                ...(enriched.doctorId ? { "X-Doctor-Id": enriched.doctorId } : {}),
                ...(enriched.visitDate ? { "X-Visit-Date": enriched.visitDate } : {}),
                ...(enriched.visitNumber
                    ? { "X-Visit-Number": encodeURIComponent(enriched.visitNumber) }
                    : {}),
                ...(enriched.mkbCodes[0] ? { "X-Mkb-Code": enriched.mkbCodes[0] } : {}),
                ...(enriched.mkbCodes.length
                    ? { "X-Mkb-Codes": encodeURIComponent(enriched.mkbCodes.join(",")) }
                    : {}),
                ...(enriched.visitType ? { "X-Visit-Type": enriched.visitType } : {}),
                ...(enriched.serverEnriched ? { "X-Server-Enriched": "1" } : {}),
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

    const mockPayload: AppointmentDetailsPayload = {
        services,
        mkbCodes: [],
        visitType: null,
        doctorId: null,
        visitDate: null,
        visitNumber: null,
        clinicalRecommendationIds: null,
        source: "mock",
    };

    return NextResponse.json(mockPayload, {
        headers: {
            "X-Data-Source": "mock",
        },
    });
}

async function enrichExcelAppointmentDetails(
    appointmentId: string,
    payload: AppointmentDetailsPayload
): Promise<AppointmentDetailsPayload> {
    const source = getAnalyticalVisitSource();
    if (!source || payload.mkbCodes.length === 0) {
        return payload;
    }

    try {
        const visits = await source.getVisits({});
        const visit = visits.find((item) => item.id === appointmentId) ?? null;
        if (!visit) {
            return payload;
        }

        const service = createAnalyticsService({ source });
        const { processed, table } = await service.getAppointmentDetails(visit as AnalyticalVisit, {
            fetchKr: true,
        });

        const selectedRecommendations = (processed.diagnoses ?? [])
            .filter((diagnosis) => diagnosis.recommendationId)
            .map((diagnosis) => ({
                mkbCode: diagnosis.mkbCode,
                recommendationId: diagnosis.recommendationId as string,
                title: diagnosis.recommendationTitle ?? "",
                ageCategory: "",
                matchCount: 0,
                matchRatio: 0,
                selectedViaFallback: Boolean(diagnosis.selectedViaFallback),
                fallbackReason: diagnosis.fallbackReason ?? null,
            }));

        const unresolvedMkb = (processed.diagnoses ?? [])
            .filter(
                (diagnosis) =>
                    diagnosis.status === "missing-kr" ||
                    diagnosis.status === "error" ||
                    !diagnosis.recommendationId
            )
            .map((diagnosis) => ({
                mkbCode: diagnosis.mkbCode,
                reason:
                    diagnosis.status === "missing-kr"
                        ? "no-candidates"
                        : diagnosis.status === "error"
                          ? "error"
                          : "no-matches",
                candidates: [],
            }));

        const failedMkb = (processed.diagnoses ?? [])
            .filter((diagnosis) => diagnosis.status === "error")
            .map((diagnosis) => diagnosis.mkbCode);

        return {
            ...payload,
            serverEnriched: true,
            rows: table.rows,
            enrichment: {
                unresolvedMkb,
                failedMkb,
                selectedRecommendations,
                status: processed.status,
                oukr: processed.oukr,
                matchedRequired: processed.matchedRequired,
                appointmentOukrPercent: processed.appointmentOukrPercent,
            },
        };
    } catch (error) {
        console.error("[api/appointments/:id] server enrich failed", error);
        return payload;
    }
}
