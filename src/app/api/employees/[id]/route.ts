import { NextResponse } from "next/server";
import { isExcelDataSource } from "@/lib/dataSource";
import { findExcelEmployee } from "@/lib/excelDataset/appointments";

export async function GET(
    _request: Request,
    { params }: { params: { id: string } }
) {
    if (!isExcelDataSource()) {
        return NextResponse.json(
            { error: "Employee lookup from Excel is available only when DATA_SOURCE=excel" },
            { status: 404 }
        );
    }

    const employee = await findExcelEmployee(params.id);

    if (!employee) {
        return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    }

    return NextResponse.json({
        id: employee.id,
        sourceId: employee.sourceId,
        position: employee.position,
        organizationId: employee.organizationId,
        organizationKey: employee.organizationKey,
    });
}
