/**
 * Resolve the medical/local service code for analytical matching and display.
 *
 * Catalog code is preserved as-is when present (including local clinic codes).
 * When the catalog code is absent, returns empty string.
 * Never substitutes an internal serviceSourceId / serviceID.
 *
 * @param {string | null | undefined} catalogCode
 * @returns {string}
 */
export function resolveExcelServiceCode(catalogCode) {
    if (catalogCode == null) return "";
    return String(catalogCode);
}
