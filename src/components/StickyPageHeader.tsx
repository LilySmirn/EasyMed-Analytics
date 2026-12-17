"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ANALYTICS_PAGE_HEADER_HEIGHT_VAR } from "@/components/analyticsSticky";

/**
 * Keeps the current page title and its back button visible while the main
 * column scrolls. The measured height is published on the page container so
 * table headers can stick directly underneath this block.
 */
export function StickyPageHeader({ children }: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const el = ref.current;
        const scope = el?.parentElement;
        if (!el || !scope) return;

        const scrollport = el.closest("main");

        const publish = () => {
            // main has padding inside the scrollport. top: 0 sticks below that
            // padding, and row content shows through the strip. Pull the title
            // background over the strip without moving the title or the table.
            const pad = scrollport
                ? Number.parseFloat(getComputedStyle(scrollport).paddingTop) || 0
                : 0;
            const padPx = pad > 0 ? `${pad}px` : "";
            el.style.marginTop = padPx ? `-${padPx}` : "";
            el.style.paddingTop = padPx;
            el.style.top = padPx ? `-${padPx}` : "";

            const height = el.getBoundingClientRect().height;
            scope.style.setProperty(
                ANALYTICS_PAGE_HEADER_HEIGHT_VAR,
                `${Math.max(0, height - pad)}px`
            );
        };

        publish();
        const observer = new ResizeObserver(publish);
        observer.observe(el);

        return () => {
            observer.disconnect();
            scope.style.removeProperty(ANALYTICS_PAGE_HEADER_HEIGHT_VAR);
        };
    }, []);

    return (
        <div
            ref={ref}
            data-sticky-page-header=""
            className="sticky top-0 z-30 bg-gray-50 pb-6 dark:bg-gray-950"
        >
            {children}
        </div>
    );
}
