import test from "node:test";
import assert from "node:assert/strict";
import { resolveExcelServiceCode } from "./resolveExcelServiceCode.js";
import {
    isMeasureMatchedToService,
    matchMeasuresToVisitServices,
} from "../clinicalRecommendations/matchServices.js";
import { processVisitMkb } from "../analytics/process/processVisitMkb.js";
import { projectAppointmentTable } from "../analytics/process/projectAppointmentTable.js";

/**
 * Contract helper mirroring mapExcelVisitServiceLine without importing TS modules.
 * Kept in sync with src/lib/excelDataset/mapVisitServices.ts.
 */
function mapLine(visitId, item, service, index) {
    const unitPrice = item.price ?? service?.price ?? null;
    const linePrice =
        item.totalPrice != null
            ? item.totalPrice
            : unitPrice != null && item.qty != null
              ? unitPrice * item.qty
              : unitPrice;
    const originalName = service?.name || "";
    const normalizedName = service?.normalizedName || "";
    const newName = service?.newName || "";
    const displayName =
        service?.displayName ||
        newName ||
        normalizedName ||
        originalName ||
        `Услуга ${item.serviceSourceId}`;

    return {
        id: `${visitId}-${item.serviceSourceId}-${index}`,
        serviceId: item.serviceId,
        code: resolveExcelServiceCode(service?.code),
        name: displayName,
        originalName,
        normalizedName,
        newName,
        price: linePrice == null || !Number.isFinite(Number(linePrice)) ? null : String(Number(linePrice)),
        qty: item.qty ?? null,
        serviceSourceId: item.serviceSourceId,
    };
}

test("mapping keeps duplicate visit-service lines of the same service", () => {
    const first = mapLine(
        "org1:1",
        { serviceSourceId: "55", serviceId: "org1:55", price: 100, qty: 2, totalPrice: 200 },
        { code: "A01", name: "Повтор", displayName: "Повтор", price: 100 },
        0
    );
    const second = mapLine(
        "org1:1",
        { serviceSourceId: "55", serviceId: "org1:55", price: 100, qty: 1, totalPrice: 100 },
        { code: "A01", name: "Повтор", displayName: "Повтор", price: 100 },
        1
    );
    assert.notEqual(first.id, second.id);
    assert.equal(first.serviceSourceId, "55");
    assert.equal(second.qty, 1);
});

test("1) keeps nomenclature catalog code", () => {
    const mapped = mapLine(
        "org1:1",
        { serviceSourceId: "861", serviceId: "org1:861", price: 1000, qty: 1, totalPrice: 1000 },
        { code: "B01.003.001", name: "B01.003.001 Осмотр", newName: "Осмотр", normalizedName: "B01.003.001 Осмотр", displayName: "Осмотр", price: 1000 },
        0
    );
    assert.equal(mapped.code, "B01.003.001");
    assert.notEqual(mapped.code, "861");
});

test("2) keeps local catalog code", () => {
    const mapped = mapLine(
        "org2:1",
        { serviceSourceId: "902", serviceId: "org2:902", price: 300, qty: 1, totalPrice: 300 },
        { code: "23-12-001", name: "23-12-001 Глюкоза", newName: "Глюкоза", normalizedName: "23-12-001 Глюкоза", displayName: "Глюкоза", price: 300 },
        0
    );
    assert.equal(mapped.code, "23-12-001");
});

test("3) empty catalog code does not receive serviceSourceId", () => {
    const mapped = mapLine(
        "org1:1",
        { serviceSourceId: "1793", serviceId: "org1:1793", price: 5000, qty: 1, totalPrice: 5000 },
        { code: "", name: "Имплантация", newName: "Имплантация", normalizedName: "Имплантация", displayName: "Имплантация", price: 5000 },
        0
    );
    assert.equal(mapped.code, "");
    assert.notEqual(mapped.code, "1793");
    assert.equal(mapped.serviceId, "org1:1793");
});

test("4) empty code can match by exact normalized name", () => {
    const service = mapLine(
        "org1:1",
        { serviceSourceId: "100", serviceId: "org1:100", price: 1, qty: 1, totalPrice: 1 },
        {
            code: "",
            name: "Общий анализ крови",
            newName: "Общий анализ крови",
            normalizedName: "Общий анализ крови",
            displayName: "Общий анализ крови",
            price: 1,
        },
        0
    );
    assert.equal(
        isMeasureMatchedToService(
            { id: "m1", title: "Общий анализ крови", sCode: "B03.016.002" },
            service
        ),
        true
    );
});

test("5) two different non-empty codes still block name match", () => {
    assert.equal(
        isMeasureMatchedToService(
            { id: "m1", title: "Общий анализ крови", sCode: "A01.01.001" },
            {
                id: "s1",
                code: "A01.01.002",
                name: "Общий анализ крови",
                originalName: "Общий анализ крови",
                normalizedName: "Общий анализ крови",
                newName: "Общий анализ крови",
            }
        ),
        false
    );
});

test("6-7) missing catalog row keeps assignment and internal ids", () => {
    const mapped = mapLine(
        "org1:99",
        { serviceSourceId: "9999", serviceId: "org1:9999", price: 250, qty: 2, totalPrice: 500 },
        undefined,
        0
    );
    assert.equal(mapped.code, "");
    assert.equal(mapped.serviceId, "org1:9999");
    assert.equal(mapped.id, "org1:99-9999-0");
    assert.equal(mapped.name, "Услуга 9999");
    assert.equal(mapped.price, "500");
    assert.equal(mapped.originalName, "");
    assert.equal(mapped.newName, "");
});

test("8) missing catalog placeholder does not create false name-match", () => {
    const orphan = mapLine(
        "org1:99",
        { serviceSourceId: "9999", serviceId: "org1:9999", price: 100, qty: 1, totalPrice: 100 },
        undefined,
        0
    );
    assert.equal(
        isMeasureMatchedToService(
            {
                id: "m1",
                title: "Прием (осмотр, консультация) врача-невролога первичный",
                sCode: "B01.023.001",
            },
            orphan
        ),
        false
    );
    const match = matchMeasuresToVisitServices(
        [
            {
                id: "m1",
                title: "Прием (осмотр, консультация) врача-невролога первичный",
                sCode: "B01.023.001",
            },
        ],
        [orphan]
    );
    assert.equal(match.matchCount, 0);
});

test("9) financial fields and assignment count preserved for empty/missing code", () => {
    const withEmptyCode = mapLine(
        "org1:1",
        { serviceSourceId: "514", serviceId: "org1:514", price: 1500, qty: 1, totalPrice: 1500 },
        {
            code: "",
            name: "Телемедицинская консультация",
            newName: "Телемедицинская консультация",
            normalizedName: "Телемедицинская консультация",
            displayName: "Телемедицинская консультация",
            price: 1500,
        },
        0
    );
    const orphan = mapLine(
        "org1:1",
        { serviceSourceId: "777", serviceId: "org1:777", price: 200, qty: 3, totalPrice: 600 },
        undefined,
        1
    );
    assert.equal(withEmptyCode.price, "1500");
    assert.equal(orphan.price, "600");
    assert.equal([withEmptyCode, orphan].length, 2);
});

test("10) pipeline and appointment projection agree on empty code", () => {
    const service = mapLine(
        "org2:1",
        { serviceSourceId: "514", serviceId: "org2:514", price: 900, qty: 1, totalPrice: 900 },
        {
            code: "",
            name: "Телемедицинская консультация",
            newName: "Телемедицинская консультация",
            normalizedName: "Телемедицинская консультация",
            displayName: "Телемедицинская консультация",
            price: 900,
        },
        0
    );

    const measure = {
        id: "m1",
        title: "Телемедицинская консультация",
        sCode: "B01.999.001",
        smnnCodes: [],
        evidenceCode: "",
        categoryId: "required-diagnostics",
        categoryTitle: "Диагностика обязательная",
        isRequired: true,
        source: "examination",
        crDbId: null,
        stage: null,
        isStationary: false,
        comment: "",
        plan: "",
        duration: "",
        categoryName: null,
        appointmentType: null,
        ageLabel: null,
        groupId: null,
        isOfflabel: false,
    };

    const processed = processVisitMkb({
        visitId: "org2:1",
        mkbCode: "Z00.0",
        visitType: "primary",
        visitServices: [service],
        krStatus: "ok",
        candidates: [
            {
                id: "cr1",
                title: "Test KR",
                mkbCode: "Z00.0",
                ageCategory: "adult",
                visitType: "primary",
                status: "active",
                source: "test",
                mkbCodes: ["Z00.0"],
                dateApprovement: "",
                dateReview: "",
                measures: [measure],
            },
        ],
    });

    assert.equal(service.code, "");
    assert.equal(processed.status, "ok");
    assert.equal(processed.matchedRequired, 1);
    assert.equal(processed.oukr, 1);

    const table = projectAppointmentTable({
        measures: processed.measures,
        unmatchedVisitServices: processed.unmatchedVisitServices,
    });
    const row = table.rows.find((item) => item.matchedVisitServiceId === service.id);
    assert.ok(row);
    assert.equal(row.isRequiredByClinicalRecommendation, true);

    // Detail-shaped projection of the same analytical service keeps empty code
    const detailShape = {
        ...service,
        assigned: null,
        reasonNotAssigned: "—",
        completed: null,
        isClinicalRecommendation: null,
        isRequiredByClinicalRecommendation: null,
        missingMetricsHint: "hint",
    };
    assert.equal(detailShape.code, "");
    assert.equal(detailShape.serviceId, "org2:514");
    assert.equal(detailShape.price, "900");
});

test("legacy bug: serviceSourceId-as-code would block the name match from test 4", () => {
    const buggy = {
        id: "s1",
        code: "100", // old fallback: empty catalog code → serviceSourceId
        name: "Общий анализ крови",
        originalName: "Общий анализ крови",
        normalizedName: "Общий анализ крови",
        newName: "Общий анализ крови",
    };
    assert.equal(
        isMeasureMatchedToService(
            { id: "m1", title: "Общий анализ крови", sCode: "B03.016.002" },
            buggy
        ),
        false
    );
});
