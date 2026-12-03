import {
    getExcelNosologyDiagnostics,
    queryExcelNosologies,
    queryExcelNosologyDoctors,
} from "../src/lib/excelDataset/nosologies.ts";
import { getExcelDataset } from "../src/lib/excelDataset/cache.ts";

async function main() {
    const dataset = await getExcelDataset();
    const diagnostics = await getExcelNosologyDiagnostics();
    const items = await queryExcelNosologies();
    const sumAppointments = items.reduce((sum, item) => sum + item.appointments, 0);

    const sampleCode = items[0]?.id;
    const sampleDoctors = sampleCode
        ? await queryExcelNosologyDoctors(sampleCode)
        : [];

    const org1Only = await getExcelNosologyDiagnostics("Филиал 1");
    const org2Only = await getExcelNosologyDiagnostics("Филиал 2");

    console.log(
        JSON.stringify(
            {
                filterStats: dataset.filterStats,
                uniqueVisitsTotal: diagnostics.uniqueVisitsTotal,
                uniqueCodesByOrganization: diagnostics.uniqueCodesByOrganization,
                uniqueCodesTotal: diagnostics.uniqueCodesTotal,
                uniqueCodesOrg1: org1Only.uniqueCodesTotal,
                uniqueCodesOrg2: org2Only.uniqueCodesTotal,
                visitsWithMultipleCodes: diagnostics.visitsWithMultipleCodes,
                duplicateVisitCodeLinks: diagnostics.duplicateVisitCodeLinks,
                nameDiscrepanciesCount: diagnostics.nameDiscrepancies.length,
                nameDiscrepancies: diagnostics.nameDiscrepancies.slice(0, 20),
                nosologyRows: items.length,
                sumRowAppointments: sumAppointments,
                topNosologies: items.slice(0, 8).map((item) => ({
                    id: item.id,
                    name: item.name,
                    appointments: item.appointments,
                    primary: item.primaryAppointments,
                    repeat: item.repeatAppointments,
                })),
                sampleDoctorsFor: sampleCode,
                sampleDoctorsCount: sampleDoctors.length,
                sampleDoctorsTop: sampleDoctors.slice(0, 5),
            },
            null,
            2
        )
    );
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
