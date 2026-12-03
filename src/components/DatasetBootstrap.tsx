"use client";

import { useEffect } from "react";
import { dataGateway } from "@/lib/dataGateway";

export function DatasetBootstrap() {
    useEffect(() => {
        async function bootstrap() {
            try {
                await dataGateway.syncIndexedDbDataset();
            } catch (error) {
                console.error("[DatasetBootstrap] sync failed:", error);
            }
        }

        void bootstrap();
    }, []);

    return null;
}
