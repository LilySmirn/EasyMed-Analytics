import { NextResponse } from "next/server";
import type { Specialty } from "@/components/SpecialtiesTable/SpecialtiesTable";
import { isExcelDataSource } from "@/lib/dataSource";
import {
    queryExcelSpecialties,
    type ExcelSpecialtyListItem,
} from "@/lib/excelDataset/employees";
import {
    assignmentFilterFromSearchParams,
    computeAssignmentMetricGroups,
    indexAssignmentGroups,
    readAssignmentFields,
} from "@/lib/analytics/service/assignmentEnrichment";

function mapExcelSpecialty(item: ExcelSpecialtyListItem): Specialty {
    return {
        id: item.id,
        name: item.name,
        appointments: item.appointments,
        noServices: null,
        requiredKR: null,
        oukrStatus: "pending",
        oukrCoverage: null,
        assignedOUKRAvg: null,
        servicesCompletedPercent: null,
        deviationOUKRPercent: null,
        avgOUKRAssign: null,
        avgNosologyAssign: null,
        avgServicesPerVisit: null,
        totalServices: null,
        overKR: null,
        revenue: null,
        revenueStatus: "pending",
        revenueCoverage: null,
        avgBill: null,
        potentialRevenue: null,
        potentialRevenueStatus: "pending",
        potentialRevenueCoverage: null,
        lostOUKRRevenue: null,
        lostOUKRPercent: null,
    };
}

const specialties: Specialty[] = [
    {
        id: "1",
        name: "Терапевт",
        appointments: 336,
        noServices: 22,
        requiredKR: 89,
        assignedOUKRAvg: 93,
        servicesCompletedPercent: 80,
        deviationOUKRPercent: 6,
        avgOUKRAssign: 3,
        avgNosologyAssign: 3.2,
        avgServicesPerVisit: 3.2,
        totalServices: 1036,
        overKR: 4,
        revenue: "939 500 ₽",
        avgBill: "2 800 ₽",
        potentialRevenue: "989 000 ₽",
        lostOUKRRevenue: "49 500 ₽",
        lostOUKRPercent: 5,
    },
    {
        id: "2",
        name: "Кардиолог",
        appointments: 384,
        noServices: 22,
        requiredKR: 114,
        assignedOUKRAvg: 95,
        servicesCompletedPercent: 82,
        deviationOUKRPercent: 5,
        avgOUKRAssign: 3.2,
        avgNosologyAssign: 3.4,
        avgServicesPerVisit: 3.4,
        totalServices: 1248,
        overKR: 5,
        revenue: "1 226 200 ₽",
        avgBill: "3 190 ₽",
        potentialRevenue: "1 283 000 ₽",
        lostOUKRRevenue: "56 800 ₽",
        lostOUKRPercent: 5,
    },
    {
        id: "3",
        name: "Эндокринолог",
        appointments: 284,
        noServices: 22,
        requiredKR: 83,
        assignedOUKRAvg: 92,
        servicesCompletedPercent: 78,
        deviationOUKRPercent: 8,
        avgOUKRAssign: 3.1,
        avgNosologyAssign: 3.2,
        avgServicesPerVisit: 3.2,
        totalServices: 881,
        overKR: 3,
        revenue: "855 000 ₽",
        avgBill: "3 010 ₽",
        potentialRevenue: "905 000 ₽",
        lostOUKRRevenue: "50 000 ₽",
        lostOUKRPercent: 6,
    },
    {
        id: "4",
        name: "Пульмонолог",
        appointments: 284,
        noServices: 22,
        requiredKR: 83,
        assignedOUKRAvg: 92,
        servicesCompletedPercent: 78,
        deviationOUKRPercent: 8,
        avgOUKRAssign: 3.1,
        avgNosologyAssign: 3.2,
        avgServicesPerVisit: 3.2,
        totalServices: 881,
        overKR: 3,
        revenue: "855 000 ₽",
        avgBill: "3 010 ₽",
        potentialRevenue: "905 000 ₽",
        lostOUKRRevenue: "50 000 ₽",
        lostOUKRPercent: 6,
    },
];

export async function GET(request: Request) {
    if (isExcelDataSource()) {
        const { searchParams } = new URL(request.url);
        const items = await queryExcelSpecialties({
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

        const groups = await computeAssignmentMetricGroups({
            filter: assignmentFilterFromSearchParams(searchParams),
            groupBy: "specialty",
            grain: "visit",
        });
        const bySpecialty = indexAssignmentGroups(groups, (group) => [
            group.key,
            group.labels.specialty ?? "",
        ]);

        return NextResponse.json(
            items.map((item) => {
                const fields = readAssignmentFields(
                    bySpecialty.get(item.id) ??
                        bySpecialty.get(item.id.toLowerCase()) ??
                        bySpecialty.get(item.name) ??
                        bySpecialty.get(item.name.toLowerCase())
                );
                return {
                    ...mapExcelSpecialty(item),
                    noServices: fields.visitsWithoutAssignments,
                    avgServicesPerVisit: fields.avgAssignmentsPerVisit,
                    totalServices: fields.assignedTotal,
                };
            }),
            {
                headers: {
                    "X-Data-Source": "excel",
                    "X-Total-Count": String(items.length),
                },
            }
        );
    }

    return NextResponse.json(specialties);
}
