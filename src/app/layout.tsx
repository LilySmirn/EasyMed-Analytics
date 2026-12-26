import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { GeistSans } from "geist/font/sans";
import { Sidebar } from "@/components/Sidebar";
import { FiltersProvider } from "@/context/FiltersContext";
import { AnalyticalPageSyncProvider } from "@/context/AnalyticalPageSyncContext";
import { ModeProvider } from "@/context/ModeContext";
import { TopFilters } from "@/components/TopFilters";
import { ConditionalDrawer } from "@/components/ConditionalDrawer";
import { InlineDrawerProvider } from "@/context/InlineDrawerContext";
import { TopFiltersDebugPanel } from "@/components/TopFiltersDebugPanel";
import { DatasetBootstrap } from "@/components/DatasetBootstrap";

export const metadata: Metadata = {
    title: "EasyMed Analytics",
    description: "Аналитика клиники EasyMed",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="ru" className={`${GeistSans.className} antialiased dark:bg-gray-950`}>
        <body className="h-screen flex overflow-hidden bg-gray-50 dark:bg-gray-950">
        <DatasetBootstrap />

        <Sidebar />

        <FiltersProvider>
            <Suspense fallback={null}>
                <AnalyticalPageSyncProvider>
                    <ModeProvider>
                        <InlineDrawerProvider>
                            <ConditionalDrawer />

                            <div className="flex-1 flex flex-col min-w-0">
                                <TopFilters />
                                <TopFiltersDebugPanel />
                                <main className="flex-1 overflow-y-auto overflow-x-auto p-1 min-w-0">
                                    {children}
                                </main>
                            </div>
                        </InlineDrawerProvider>
                    </ModeProvider>
                </AnalyticalPageSyncProvider>
            </Suspense>
        </FiltersProvider>
        </body>
        </html>
    );
}
