import assert from "node:assert/strict";
import test from "node:test";
import { combineAnalyticalFilter, normalizeAnalyticalFilter } from "./index.js";
import {
    applyNavigationOverlayToDisplayedFilters,
    applyNavigationOverlayToRequestFilters,
    buildDoctorAppointmentsHref,
    buildDoctorListHref,
    buildNavigationFilterOverlay,
    organizationBranchFromDoctorId,
    parseAnalyticalPageContext,
    resolveClearFiltersHref,
    resolveTopFilterNavigation,
} from "./pageContext.js";

test("parseAnalyticalPageContext reads doctor, specialty and nosology from URL", () => {
    const doctorPage = parseAnalyticalPageContext(
        "/appointments",
        new URLSearchParams("id=org1:212&specialty=Ортодонт&nosology=K07")
    );
    assert.equal(doctorPage.doctorId, "org1:212");
    assert.equal(doctorPage.specialty, "Ортодонт");
    assert.equal(doctorPage.nosologyCode, "K07");

    const detailsPage = parseAnalyticalPageContext(
        "/appointments/org1:100",
        new URLSearchParams("id=org2:18")
    );
    assert.equal(detailsPage.doctorId, "org2:18");

    const specialtyPage = parseAnalyticalPageContext(
        "/appointments",
        new URLSearchParams("specialty=Терапевт")
    );
    assert.equal(specialtyPage.specialty, "Терапевт");
    assert.equal(specialtyPage.doctorId, undefined);

    const nosologyPage = parseAnalyticalPageContext("/nosologies/K07.6", new URLSearchParams());
    assert.equal(nosologyPage.nosologyCode, "K07.6");

    const statistics = parseAnalyticalPageContext("/statistics", new URLSearchParams("id=org1:1"));
    assert.deepEqual(statistics, {});
});

test("organization and doctor identity stay org-scoped", () => {
    assert.equal(organizationBranchFromDoctorId("org1:212"), "Филиал 1");
    assert.equal(organizationBranchFromDoctorId("org2:18"), "Филиал 2");
    assert.equal(organizationBranchFromDoctorId("Ортодонт"), null);
});

test("overlay shows specialty, doctor and unique organization without mutating user filters", () => {
    const userFilters = {
        specialty: ["Хирург"],
        doctor: [],
        branch: [],
        type: "first",
    };

    const overlay = buildNavigationFilterOverlay({
        pageContext: { doctorId: "org1:212" },
        doctorMeta: { id: "org1:212", specialty: "Ортодонт", branch: "Филиал 1" },
    });

    const displayed = applyNavigationOverlayToDisplayedFilters(userFilters, overlay);
    assert.deepEqual(displayed.doctor, ["org1:212"]);
    assert.deepEqual(displayed.specialty, ["Ортодонт"]);
    assert.deepEqual(displayed.branch, ["Филиал 1"]);
    assert.equal(displayed.type, "first");

    assert.deepEqual(userFilters.specialty, ["Хирург"]);
    assert.deepEqual(userFilters.doctor, []);
    assert.deepEqual(userFilters.branch, []);
});

test("leaving nested context restores user filters because overlay is empty", () => {
    const userFilters = {
        specialty: ["Хирург"],
        doctor: ["org1:5"],
        type: "second",
    };
    const overlay = buildNavigationFilterOverlay({
        pageContext: {},
        doctorMeta: null,
    });
    const displayed = applyNavigationOverlayToDisplayedFilters(userFilters, overlay);
    assert.deepEqual(displayed.specialty, ["Хирург"]);
    assert.deepEqual(displayed.doctor, ["org1:5"]);
    assert.equal(displayed.type, "second");
});

test("request overlay aligns specialty and organization but does not pin doctor", () => {
    const overlay = buildNavigationFilterOverlay({
        pageContext: { doctorId: "org2:18", specialty: "Оториноларинголог" },
        doctorMeta: { id: "org2:18", specialty: "Оториноларинголог", branch: "Филиал 2" },
    });
    const request = applyNavigationOverlayToRequestFilters(
        { specialty: ["Хирург"], doctor: ["org1:1"], branch: ["Филиал 1"], type: "first" },
        overlay,
        { omitDoctor: true }
    );
    assert.deepEqual(request.specialty, ["Оториноларинголог"]);
    assert.deepEqual(request.branch, ["Филиал 2"]);
    assert.deepEqual(request.doctor, []);
    assert.equal(request.type, "first");
});

test("URL specialty context is shown even before a doctor is opened", () => {
    const overlay = buildNavigationFilterOverlay({
        pageContext: { specialty: "Терапевт" },
        doctorMeta: null,
    });
    assert.deepEqual(overlay.specialties, ["Терапевт"]);
    assert.deepEqual(overlay.doctorIds, []);
});

test("all doctors on a doctor page returns to the matching doctor list", () => {
    assert.equal(
        resolveTopFilterNavigation({
            pathname: "/appointments",
            pageContext: { doctorId: "org1:212", specialty: "Ортодонт" },
            overlay: { doctorIds: ["org1:212"], specialties: ["Ортодонт"], branches: ["Филиал 1"] },
            nextDisplayedFilters: { doctor: [], specialty: ["Ортодонт"] },
            changedKey: "doctor",
        }),
        "/appointments?specialty=%D0%9E%D1%80%D1%82%D0%BE%D0%B4%D0%BE%D0%BD%D1%82"
    );

    assert.equal(
        resolveTopFilterNavigation({
            pathname: "/appointments",
            pageContext: { doctorId: "org1:212" },
            overlay: { doctorIds: ["org1:212"], specialties: ["Ортодонт"], branches: ["Филиал 1"] },
            nextDisplayedFilters: { doctor: [] },
            changedKey: "doctor",
        }),
        "/doctors"
    );

    assert.equal(
        buildDoctorListHref({ doctorId: "org1:9", nosologyCode: "K07" }),
        "/nosologies/K07"
    );
});

test("resetting specialty leaves specialty drill-down", () => {
    assert.equal(
        resolveTopFilterNavigation({
            pathname: "/appointments",
            pageContext: { specialty: "Терапевт" },
            overlay: { doctorIds: [], specialties: ["Терапевт"], branches: [] },
            nextDisplayedFilters: { specialty: [] },
            changedKey: "specialty",
        }),
        "/specialties"
    );
});

test("switching doctor keeps nosology and specialty query context", () => {
    assert.equal(
        buildDoctorAppointmentsHref("org1:301", {
            doctorId: "org1:212",
            specialty: "Ортодонт",
            nosologyCode: "K07",
        }),
        "/appointments?id=org1%3A301&nosology=K07&specialty=%D0%9E%D1%80%D1%82%D0%BE%D0%B4%D0%BE%D0%BD%D1%82"
    );
});

test("independent filters do not navigate", () => {
    assert.equal(
        resolveTopFilterNavigation({
            pathname: "/appointments",
            pageContext: { doctorId: "org1:212" },
            nextDisplayedFilters: { type: "first" },
            changedKey: "type",
        }),
        null
    );
});

test("clear filters drops appointment drill-down context", () => {
    assert.equal(
        resolveClearFiltersHref("/appointments", { doctorId: "org1:212", specialty: "Ортодонт" }),
        "/doctors"
    );
    assert.equal(
        resolveClearFiltersHref("/appointments", { doctorId: "org1:212", nosologyCode: "K07" }),
        "/nosologies/K07"
    );
    assert.equal(resolveClearFiltersHref("/nosologies/K07", { nosologyCode: "K07" }), "/nosologies");
});

test("combined analytical filter still intersects page doctor with user doctors", () => {
    const combined = combineAnalyticalFilter(
        normalizeAnalyticalFilter({ doctor: "org1:212,org1:301", specialty: "Хирург" }),
        { doctorId: "org1:212", specialty: "Ортодонт" }
    );
    assert.deepEqual(combined.doctorIds, ["org1:212"]);
    assert.deepEqual(combined.specialties, ["Ортодонт"]);
    assert.equal(combined.emptySelection, false);
});
