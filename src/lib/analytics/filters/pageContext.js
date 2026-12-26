/**
 * URL / drill-down helpers for AnalyticalPageContext.
 * Navigation context stays in the URL; TopFilters user state stays in FiltersContext.
 * Overlay is display + request alignment only — never a second filter store.
 */

const ORGANIZATION_BRANCH_BY_ID = {
    org1: "Филиал 1",
    org2: "Филиал 2",
    organization1: "Филиал 1",
    organization2: "Филиал 2",
};

const CONTEXT_FILTER_KEYS = new Set(["specialty", "doctor", "branch"]);

/**
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
function trimToNull(value) {
    if (value == null) return null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed : null;
}

/**
 * @param {URLSearchParams | { get?: (key: string) => string | null } | Record<string, string | null | undefined> | null | undefined} search
 * @param {string} key
 * @returns {string | null}
 */
function readSearchParam(search, key) {
    if (!search) return null;
    if (typeof search.get === "function") {
        return trimToNull(search.get(key));
    }
    return trimToNull(/** @type {Record<string, string | null | undefined>} */ (search)[key]);
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
export function asFilterList(value) {
    if (Array.isArray(value)) {
        return value.map((item) => String(item).trim()).filter((item) => item && item !== "all");
    }
    const single = trimToNull(value);
    if (!single || single === "all") return [];
    return [single];
}

/**
 * @param {string[]} left
 * @param {string[]} right
 * @returns {boolean}
 */
export function sameFilterList(left, right) {
    if (left.length !== right.length) return false;
    const rightSet = new Set(right);
    return left.every((item) => rightSet.has(item));
}

/**
 * Parse org-scoped doctor id (`org1:212`). Names / positions are not identifiers.
 *
 * @param {string | null | undefined} doctorId
 * @returns {string | null}
 */
export function organizationBranchFromDoctorId(doctorId) {
    const id = trimToNull(doctorId);
    if (!id) return null;
    const separator = id.indexOf(":");
    if (separator <= 0) return null;
    const organizationId = id.slice(0, separator).trim().toLowerCase();
    return ORGANIZATION_BRANCH_BY_ID[organizationId] ?? null;
}

/**
 * @param {string | null | undefined} pathname
 * @returns {boolean}
 */
export function isAnalyticalFilterSyncPath(pathname) {
    const path = pathname || "";
    if (path === "/statistics" || path.startsWith("/statistics/")) return false;
    return (
        path === "/" ||
        path === "/doctors" ||
        path === "/specialties" ||
        path === "/nosologies" ||
        path.startsWith("/nosologies/") ||
        path === "/appointments" ||
        path.startsWith("/appointments/")
    );
}

/**
 * Build AnalyticalPageContext from the current route.
 *
 * @param {string | null | undefined} pathname
 * @param {URLSearchParams | { get?: (key: string) => string | null } | Record<string, string | null | undefined> | null | undefined} search
 * @returns {import("./types.ts").AnalyticalPageContext}
 */
export function parseAnalyticalPageContext(pathname, search) {
    const path = pathname || "";
    /** @type {import("./types.ts").AnalyticalPageContext} */
    const context = {};

    if (!isAnalyticalFilterSyncPath(path) || path === "/statistics") {
        return context;
    }

    if (path.startsWith("/nosologies/") && path !== "/nosologies") {
        const rawId = path.slice("/nosologies/".length).split("/")[0];
        try {
            context.nosologyCode = trimToNull(decodeURIComponent(rawId));
        } catch {
            context.nosologyCode = trimToNull(rawId);
        }
        context.analysisLevel = "visit-mkb";
        return context;
    }

    if (path === "/appointments" || path.startsWith("/appointments/")) {
        const doctorId = readSearchParam(search, "id");
        const specialty = readSearchParam(search, "specialty");
        const nosologyCode = readSearchParam(search, "nosology");
        if (doctorId) context.doctorId = doctorId;
        if (specialty) context.specialty = specialty;
        if (nosologyCode) {
            context.nosologyCode = nosologyCode;
            context.analysisLevel = "visit-mkb";
        }
    }

    return context;
}

/**
 * @param {import("./types.ts").AnalyticalPageContext | null | undefined} context
 * @returns {boolean}
 */
export function hasDoctorPageContext(context) {
    return Boolean(trimToNull(context?.doctorId));
}

/**
 * @param {import("./types.ts").AnalyticalPageContext | null | undefined} context
 * @returns {boolean}
 */
export function hasSpecialtyPageContext(context) {
    return Boolean(trimToNull(context?.specialty));
}

/**
 * Overlay derived from navigation context + resolved doctor identity.
 *
 * @param {{
 *   pageContext?: import("./types.ts").AnalyticalPageContext | null,
 *   doctorMeta?: { id?: string | null, specialty?: string | null, branch?: string | null } | null,
 * }} input
 * @returns {{ doctorIds: string[], specialties: string[], branches: string[] }}
 */
export function buildNavigationFilterOverlay(input = {}) {
    const pageContext = input.pageContext ?? {};
    const doctorMeta = input.doctorMeta ?? null;
    const doctorId = trimToNull(pageContext.doctorId) ?? trimToNull(doctorMeta?.id);
    const urlSpecialty = trimToNull(pageContext.specialty);
    const doctorSpecialty = trimToNull(doctorMeta?.specialty);
    const doctorBranch =
        trimToNull(doctorMeta?.branch) ?? organizationBranchFromDoctorId(doctorId);

    return {
        doctorIds: doctorId ? [doctorId] : [],
        specialties: urlSpecialty ? [urlSpecialty] : doctorId && doctorSpecialty ? [doctorSpecialty] : [],
        branches: doctorId && doctorBranch ? [doctorBranch] : [],
    };
}

/**
 * Displayed TopFilters values: user filters with navigation overlay.
 * Does not mutate the input.
 *
 * @param {Record<string, string | string[] | undefined> | null | undefined} userFilters
 * @param {{ doctorIds?: string[], specialties?: string[], branches?: string[] } | null | undefined} overlay
 * @returns {Record<string, string | string[] | undefined>}
 */
export function applyNavigationOverlayToDisplayedFilters(userFilters, overlay) {
    const next = { ...(userFilters ?? {}) };
    if (!overlay) return next;

    if (overlay.specialties && overlay.specialties.length > 0) {
        next.specialty = [...overlay.specialties];
    }
    if (overlay.doctorIds && overlay.doctorIds.length > 0) {
        next.doctor = [...overlay.doctorIds];
    }
    if (overlay.branches && overlay.branches.length > 0) {
        next.branch = [...overlay.branches];
    }
    return next;
}

/**
 * Request filters for page data / catalogs.
 * Applies specialty and organization from context, but never pins the doctor
 * so the left-hand doctor list stays switchable.
 *
 * @param {Record<string, string | string[] | undefined> | null | undefined} userFilters
 * @param {{ doctorIds?: string[], specialties?: string[], branches?: string[] } | null | undefined} overlay
 * @param {{ overlaySpecialty?: boolean, overlayBranch?: boolean, omitDoctor?: boolean }} [options]
 * @returns {Record<string, string | string[] | undefined>}
 */
export function applyNavigationOverlayToRequestFilters(userFilters, overlay, options = {}) {
    const next = { ...(userFilters ?? {}) };
    const overlaySpecialty = options.overlaySpecialty !== false;
    const overlayBranch = options.overlayBranch !== false;

    if (overlaySpecialty && overlay?.specialties && overlay.specialties.length > 0) {
        next.specialty = [...overlay.specialties];
    }
    if (overlayBranch && overlay?.branches && overlay.branches.length > 0) {
        next.branch = [...overlay.branches];
    }
    if (options.omitDoctor) {
        next.doctor = [];
    }
    return next;
}

/**
 * Parent doctor list for the current drill-down.
 *
 * @param {import("./types.ts").AnalyticalPageContext | null | undefined} pageContext
 * @returns {string}
 */
export function buildDoctorListHref(pageContext) {
    const nosologyCode = trimToNull(pageContext?.nosologyCode);
    if (nosologyCode) {
        return `/nosologies/${encodeURIComponent(nosologyCode)}`;
    }

    const specialty = trimToNull(pageContext?.specialty);
    if (specialty) {
        return `/appointments?specialty=${encodeURIComponent(specialty)}`;
    }

    return "/doctors";
}

/**
 * @param {string} doctorId
 * @param {import("./types.ts").AnalyticalPageContext | null | undefined} pageContext
 * @returns {string}
 */
export function buildDoctorAppointmentsHref(doctorId, pageContext) {
    const params = new URLSearchParams();
    params.set("id", doctorId);
    const nosologyCode = trimToNull(pageContext?.nosologyCode);
    const specialty = trimToNull(pageContext?.specialty);
    if (nosologyCode) params.set("nosology", nosologyCode);
    if (specialty) params.set("specialty", specialty);
    return `/appointments?${params.toString()}`;
}

/**
 * Decide whether a TopFilters change must also update URL / page context.
 * Independent filters (dates, type, …) never navigate.
 *
 * @param {{
 *   pathname?: string | null,
 *   pageContext?: import("./types.ts").AnalyticalPageContext | null,
 *   overlay?: { doctorIds?: string[], specialties?: string[], branches?: string[] } | null,
 *   nextDisplayedFilters?: Record<string, string | string[] | undefined> | null,
 *   changedKey?: string | null,
 * }} input
 * @returns {string | null} href to navigate to, or null to stay
 */
export function resolveTopFilterNavigation(input = {}) {
    const pathname = input.pathname || "";
    const pageContext = input.pageContext ?? {};
    const overlay = input.overlay ?? { doctorIds: [], specialties: [], branches: [] };
    const nextDisplayed = input.nextDisplayedFilters ?? {};
    const changedKey = input.changedKey || "";

    if (!CONTEXT_FILTER_KEYS.has(changedKey)) {
        return null;
    }

    if (!isAnalyticalFilterSyncPath(pathname) || pathname === "/statistics") {
        return null;
    }

    const nextDoctors = asFilterList(nextDisplayed.doctor);
    const nextSpecialties = asFilterList(nextDisplayed.specialty);
    const nextBranches = asFilterList(nextDisplayed.branch);
    const currentDoctorId = trimToNull(pageContext.doctorId);
    const onDoctorPage =
        Boolean(currentDoctorId) &&
        (pathname === "/appointments" || pathname.startsWith("/appointments/"));
    const onSpecialtyPicker =
        pathname === "/appointments" &&
        !currentDoctorId &&
        Boolean(trimToNull(pageContext.specialty));

    if (onDoctorPage) {
        if (changedKey === "doctor") {
            if (nextDoctors.length === 1 && nextDoctors[0] === currentDoctorId) {
                return null;
            }
            if (nextDoctors.length === 1) {
                return buildDoctorAppointmentsHref(nextDoctors[0], pageContext);
            }
            return buildDoctorListHref(pageContext);
        }

        if (changedKey === "specialty") {
            const currentSpecialty =
                trimToNull(pageContext.specialty) ?? overlay.specialties?.[0] ?? null;
            if (nextSpecialties.length === 0) {
                if (trimToNull(pageContext.nosologyCode)) {
                    return buildDoctorListHref(pageContext);
                }
                return "/specialties";
            }
            if (
                currentSpecialty &&
                nextSpecialties.length === 1 &&
                nextSpecialties[0] === currentSpecialty
            ) {
                return null;
            }
            if (nextSpecialties.length === 1) {
                return `/appointments?specialty=${encodeURIComponent(nextSpecialties[0])}`;
            }
            return "/specialties";
        }

        if (changedKey === "branch") {
            const currentBranch = overlay.branches?.[0] ?? organizationBranchFromDoctorId(currentDoctorId);
            if (!currentBranch) return null;
            if (nextBranches.length === 0 || nextBranches.includes(currentBranch)) {
                return null;
            }
            return buildDoctorListHref(pageContext);
        }
    }

    if (onSpecialtyPicker) {
        const currentSpecialty = trimToNull(pageContext.specialty);

        if (changedKey === "specialty") {
            if (nextSpecialties.length === 1 && nextSpecialties[0] === currentSpecialty) {
                return null;
            }
            if (nextSpecialties.length === 1) {
                return `/appointments?specialty=${encodeURIComponent(nextSpecialties[0])}`;
            }
            return "/specialties";
        }

        if (changedKey === "doctor") {
            if (nextDoctors.length === 1) {
                return buildDoctorAppointmentsHref(nextDoctors[0], pageContext);
            }
            return null;
        }
    }

    return null;
}

/**
 * Href used by «Сбросить фильтры» when drill-down context is present.
 *
 * @param {string | null | undefined} pathname
 * @param {import("./types.ts").AnalyticalPageContext | null | undefined} pageContext
 * @returns {string | null}
 */
export function resolveClearFiltersHref(pathname, pageContext) {
    const path = pathname || "";
    const context = pageContext ?? {};

    if (path.startsWith("/appointments")) {
        if (trimToNull(context.nosologyCode)) {
            return `/nosologies/${encodeURIComponent(String(context.nosologyCode))}`;
        }
        return "/doctors";
    }

    if (path.startsWith("/nosologies/")) {
        return "/nosologies";
    }

    if (
        trimToNull(context.doctorId) ||
        trimToNull(context.specialty) ||
        trimToNull(context.nosologyCode)
    ) {
        return path;
    }

    return null;
}
