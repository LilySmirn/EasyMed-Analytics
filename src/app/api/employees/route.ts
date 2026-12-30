import { NextResponse } from "next/server";
import { isExcelDataSource } from "@/lib/dataSource";
import {
    getExcelOrganizationOptions,
    getExcelSpecialtyOptions,
    queryExcelEmployees,
} from "@/lib/excelDataset/employees";
import { parseAllowedOrganizations } from "@/lib/excelDataset/paths";

export async function GET(request: Request) {
    if (!isExcelDataSource()) {
        return NextResponse.json(
            { error: "Employee list from Excel is available only when DATA_SOURCE=excel" },
            { status: 404 }
        );
    }

    const { searchParams } = new URL(request.url);
    const includeMeta = searchParams.get("includeMeta") === "1";

    const employees = await queryExcelEmployees({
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

    if (!includeMeta) {
        return NextResponse.json(employees, {
            headers: {
                "X-Data-Source": "excel",
                "X-Total-Count": String(employees.length),
            },
        });
    }

    const [specialties, organizations] = await Promise.all([
        getExcelSpecialtyOptions(searchParams.get("branch")),
        Promise.resolve(getExcelOrganizationOptions(parseAllowedOrganizations())),
    ]);

    return NextResponse.json(
        {
            employees,
            specialties,
            organizations,
        },
        {
            headers: {
                "X-Data-Source": "excel",
                "X-Total-Count": String(employees.length),
            },
        }
    );
}
