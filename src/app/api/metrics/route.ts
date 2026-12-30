import { NextResponse } from "next/server";
import { isExcelDataSource } from "@/lib/dataSource";
import { queryExcelHomeMetrics } from "@/lib/excelDataset/homeMetrics";
import { mockRawCardsData, mockLFL } from "@/app/data/mockMetrics";

export async function GET(request: Request) {
    if (isExcelDataSource()) {
        const { searchParams } = new URL(request.url);
        const metrics = await queryExcelHomeMetrics({
            branch: searchParams.get("branch"),
            specialty: searchParams.get("specialty"),
            type: searchParams.get("type"),
            doctor: searchParams.get("doctor"),
            dateFrom: searchParams.get("dateFrom") ?? searchParams.get("from"),
            dateTo: searchParams.get("dateTo") ?? searchParams.get("to"),
            nosology: searchParams.get("nosology"),
            mkb: searchParams.get("mkb"),
            mkbCode: searchParams.get("mkbCode"),
        });

        return NextResponse.json(
            {
                source: "excel" as const,
                ...metrics,
            },
            {
                headers: {
                    "X-Data-Source": "excel",
                },
            }
        );
    }

    return NextResponse.json(
        {
            source: "mock" as const,
            rawCards: mockRawCardsData,
            lfl: mockLFL,
        },
        {
            headers: {
                "X-Data-Source": "mock",
            },
        }
    );
}
