// Tremor Table [v1.0.0]

import React from "react"
import { cx } from "@/lib/utils"
import { ANALYTICS_PAGE_HEADER_HEIGHT_VAR } from "@/components/analyticsSticky"

const TABLE_FONT_REDUCTION_CLASS = "text-[80%]"
const NUMBER_SIZE_COMPENSATION_CLASS = "text-[110%]"
const STICKY_HEAD_CELL_CLASS = "sticky z-20 bg-gray-50 dark:bg-gray-950"

const AnalyticsStickyTableContext = React.createContext(false)
const StickyHeadCellContext = React.createContext(false)
const RelaxedCellPaddingContext = React.createContext(false)

/**
 * Column sizes for one analytical table.
 * `width` and/or `minWidth` set the column floor.
 * Extra table width is shared in proportion to those floors, so hidden
 * columns do not dump leftover space into the first text column.
 */
export type TableColumnSize = {
    width?: number
    minWidth?: number
}

export function tableColumnAlignClass(align?: "left" | "center") {
    return align === "center" ? "text-center" : "text-left"
}

function columnFloor(column: TableColumnSize): number | undefined {
    if (column.width == null) return column.minWidth
    if (column.minWidth == null) return column.width
    return Math.max(column.width, column.minWidth)
}

function sumTableColumnMinWidth(columns: TableColumnSize[]): number | undefined {
    let sum = 0

    for (const column of columns) {
        const floor = columnFloor(column)
        if (floor == null || floor <= 0) return undefined
        sum += floor
    }

    return sum
}

function tableColumnWidthStyle(
    columns: TableColumnSize[],
    column: TableColumnSize
): React.CSSProperties | undefined {
    const total = sumTableColumnMinWidth(columns)
    const floor = columnFloor(column)

    if (total == null || floor == null) {
        return column.width != null ? { width: column.width } : undefined
    }

    return { width: `${((floor / total) * 100).toFixed(4)}%` }
}

function stickyHeadCellStyle(
    enabled: boolean,
    style: React.CSSProperties | undefined
): React.CSSProperties | undefined {
    if (!enabled) return style

    return {
        ...style,
        top: `var(${ANALYTICS_PAGE_HEADER_HEIGHT_VAR}, 0px)`,
    }
}

function preserveNumberSize(node: React.ReactNode): React.ReactNode {
    if (typeof node === "number") {
        return <span className={NUMBER_SIZE_COMPENSATION_CLASS}>{node}</span>
    }

    if (typeof node === "string") {
        const parts = node.split(/(\d+[\d\s.,%]*)/g)

        if (parts.length <= 1) {
            return node
        }

        return parts.map((part, index) => {
            if (!part) return null

            const isNumericPart = /\d/.test(part)

            return isNumericPart ? (
                <span key={`num-${index}`} className={NUMBER_SIZE_COMPENSATION_CLASS}>
                    {part}
                </span>
            ) : (
                <React.Fragment key={`txt-${index}`}>{part}</React.Fragment>
            )
        })
    }

    if (Array.isArray(node)) {
        return node.map((child, index) => <React.Fragment key={index}>{preserveNumberSize(child)}</React.Fragment>)
    }

    if (React.isValidElement(node)) {
        const children = (node.props as { children?: React.ReactNode }).children

        if (children === undefined) {
            return node
        }

        return React.cloneElement(node, {
            ...(node.props as object),
            children: preserveNumberSize(children),
        })
    }

    return node
}

type TableRootProps = React.HTMLAttributes<HTMLDivElement> & {
    /**
     * Pin this table's header cells under the sticky page title.
     * Opt-in so pages outside the analytical tables keep the previous shell.
     */
    stickyHeader?: boolean
}

export const TableRoot = React.forwardRef<HTMLDivElement, TableRootProps>(
    ({ className, children, stickyHeader = false, style, ...props }, forwardedRef) => (
        <AnalyticsStickyTableContext.Provider value={stickyHeader}>
            <div ref={forwardedRef}>
                <div
                    className={cx(
                        "w-full",
                        // Horizontal scroll belongs to <main>, which is already the
                        // vertical sticky scrollport. Clipping or scrolling here would
                        // either cut columns off or let pinned headers scroll away.
                        stickyHeader ? "overflow-visible" : "overflow-x-hidden",
                        className
                    )}
                    style={style}
                    data-analytics-sticky-table={stickyHeader ? "" : undefined}
                    {...props}
                >
                    {children}
                </div>
            </div>
        </AnalyticsStickyTableContext.Provider>
    )
)

TableRoot.displayName = "TableRoot"

type TableProps = React.TableHTMLAttributes<HTMLTableElement> & {
    columns?: TableColumnSize[]
}

export const Table = React.forwardRef<HTMLTableElement, TableProps>(
    ({ className, columns, style, children, ...props }, forwardedRef) => {
        const columnSizes = columns ?? []
        const sized = columnSizes.length > 0
        const minWidth = sized ? sumTableColumnMinWidth(columnSizes) : undefined

        return (
            <RelaxedCellPaddingContext.Provider value={sized}>
                <table
                    ref={forwardedRef}
                    tremor-id="tremor-raw"
                    className={cx(
                        "w-full table-fixed caption-bottom border-b border-gray-200 dark:border-gray-800",
                        className,
                    )}
                    style={minWidth != null ? { minWidth, ...style } : style}
                    {...props}
                >
                    {sized ? (
                        <colgroup>
                            {columnSizes.map((column, index) => (
                                <col
                                    key={index}
                                    style={tableColumnWidthStyle(columnSizes, column)}
                                />
                            ))}
                        </colgroup>
                    ) : null}
                    {children}
                </table>
            </RelaxedCellPaddingContext.Provider>
        )
    }
)

Table.displayName = "Table"

export const TableHead = React.forwardRef<
    HTMLTableSectionElement,
    React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, children, ...props }, forwardedRef) => {
    const stickyTable = React.useContext(AnalyticsStickyTableContext)

    return (
        <thead ref={forwardedRef} className={cx(className)} {...props}>
            <StickyHeadCellContext.Provider value={stickyTable}>
                {children}
            </StickyHeadCellContext.Provider>
        </thead>
    )
})

TableHead.displayName = "TableHead"

 export const TableHeaderCell = React.forwardRef<
    HTMLTableCellElement,
    React.ThHTMLAttributes<HTMLTableCellElement>
 >(({ className, children, style, ...props }, forwardedRef) => {
     const stickyHeadCell = React.useContext(StickyHeadCellContext)
     const relaxedPadding = React.useContext(RelaxedCellPaddingContext)

     return (
     <th
         ref={forwardedRef}
         className={cx(
             "border-b py-2 text-left text-[clamp(0.67rem,0.58rem+0.25vw,0.875rem)] font-semibold leading-tight", // сохраняем верх/низ, уменьшаем слева/справа
             relaxedPadding ? "px-2.5" : "px-1",
             "text-gray-900 dark:text-gray-50",
             "border-gray-200 dark:border-gray-800",
             TABLE_FONT_REDUCTION_CLASS,

            // responsive behavior
            "whitespace-normal break-words align-top min-w-0",

             stickyHeadCell && STICKY_HEAD_CELL_CLASS,
             className,
         )}
         style={stickyHeadCellStyle(stickyHeadCell, style)}
         {...props}
     >
         {preserveNumberSize(children)}
     </th>
     )
 })

TableHeaderCell.displayName = "TableHeaderCell"

export const TableBody = React.forwardRef<
    HTMLTableSectionElement,
    React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, forwardedRef) => (
    <tbody
        ref={forwardedRef}
        className={cx(
            "divide-y divide-gray-200 dark:divide-gray-800",
            className,
        )}
        {...props}
    />
))

TableBody.displayName = "TableBody"

export const TableRow = React.forwardRef<
    HTMLTableRowElement,
    React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, forwardedRef) => (
    <tr
        ref={forwardedRef}
        className={cx(
            "[&_td:last-child]:pr-2 [&_th:last-child]:pr-2",
            "[&_td:first-child]:pl-2 [&_th:first-child]:pl-2",
            "[&_th]:align-top [&_th]:min-w-0 [&_td]:min-w-0",

            // // 👇 вот это добавляем
            // "[&_td:first-child]:whitespace-nowrap [&_th:first-child]:whitespace-nowrap",
            // "[&_td:first-child]:break-normal [&_th:first-child]:break-normal",

            className,
        )}
        {...props}
    />
))

TableRow.displayName = "TableRow"

export const TableCell = React.forwardRef<
    HTMLTableCellElement,
    React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, children, style, ...props }, forwardedRef) => {
    const stickyHeadCell = React.useContext(StickyHeadCellContext)
    const relaxedPadding = React.useContext(RelaxedCellPaddingContext)

    return (
    <td
        ref={forwardedRef}
        className={cx(
            "py-3.5 text-[clamp(0.67rem,0.58rem+0.2vw,0.875rem)] leading-tight", // сохраняем верх/низ (py-4), уменьшаем слева/справа
            relaxedPadding ? "px-2.5" : "px-1",
            "text-black dark:text-gray-400",
            TABLE_FONT_REDUCTION_CLASS,

            // перенос слов
            "whitespace-normal break-words align-top min-w-0",

            stickyHeadCell && STICKY_HEAD_CELL_CLASS,
            className,
        )}
        style={stickyHeadCellStyle(stickyHeadCell, style)}
        {...props}
    >
        {preserveNumberSize(children)}
    </td>
    )
})

TableCell.displayName = "TableCell"

const TableFoot = React.forwardRef<
    HTMLTableSectionElement,
    React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, forwardedRef) => (
    <tfoot
        ref={forwardedRef}
        className={cx(
            "border-t border-gray-200 dark:border-gray-800 text-left font-medium",
            "text-gray-900 dark:text-gray-50",
            className,
        )}
        {...props}
    />
))

TableFoot.displayName = "TableFoot"
