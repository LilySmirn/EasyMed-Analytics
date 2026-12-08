/** @type {import('next').NextConfig} */
const excelDatasetFiles = [
    "./data/clinic-import/organization1.xlsx",
    "./data/clinic-import/organization2.xlsx",
];

/**
 * API routes that may call getExcelDataset() / load Excel from disk.
 * Keys must match App Router paths (e.g. /api/metrics), not filesystem paths.
 */
const excelTracingRoutes = [
    "/api/data-source",
    "/api/metrics",
    "/api/appointments",
    "/api/appointments/[id]",
    "/api/appointments/details",
    "/api/doctors",
    "/api/employees",
    "/api/employees/[id]",
    "/api/nosologies",
    "/api/nosologies/[id]/doctors",
    "/api/specialities",
];

const nextConfig = {
    // Allow `NEXT_DIST_DIR=.next-build-check next build` alongside a running `next dev`.
    distDir: process.env.NEXT_DIST_DIR || ".next",
    eslint: {
        ignoreDuringBuilds: true,
    },
    experimental: {
        serverComponentsExternalPackages: ["xlsx"],
        outputFileTracingIncludes: Object.fromEntries(
            excelTracingRoutes.map((route) => [route, excelDatasetFiles])
        ),
        // Keep local source dumps (patient identifiers) out of serverless traces.
        outputFileTracingExcludes: {
            "/*": ["./data/clinic-import-source/**/*"],
        },
    },
};

export default nextConfig;
