import * as React from "react"

import { cn } from "@/lib/utils"
import { TableScrollRegion } from "@/components/ui/table-scroll-region"

type TableScroll = "auto" | "page" | "region"

const TableScrollContext = React.createContext<TableScroll>("auto")

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & { wrapperClassName?: string; scroll?: TableScroll }
>(({ className, wrapperClassName, scroll = "auto", ...props }, ref) => {
  const table = (
    <table
      ref={ref}
      className={cn("w-full caption-bottom text-sm", className)}
      {...props} />
  )

  if (scroll === "region") {
    // The region owns a bounded scrollport: pinned header + frozen columns +
    // an always-reachable horizontal scrollbar.
    return (
      <TableScrollContext.Provider value={scroll}>
        <TableScrollRegion className={wrapperClassName}>{table}</TableScrollRegion>
      </TableScrollContext.Provider>
    )
  }

  return (
    <TableScrollContext.Provider value={scroll}>
      <div
        className={cn(
          "relative w-full",
          // "auto" keeps the historic behaviour (unbounded overflow wrapper).
          scroll === "auto" && "overflow-auto",
          // "page" removes the wrapper's overflow so the window is the scrollport
          // and the header can pin against the page. Contain the internal z-ladder.
          scroll === "page" && "isolate",
          wrapperClassName
        )}
      >
        {table}
      </div>
    </TableScrollContext.Provider>
  )
})

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement> & { sticky?: boolean }
>(({ className, sticky, ...props }, ref) => {
  const scroll = React.useContext(TableScrollContext)
  // A header inside a bounded/page scroll region pins automatically.
  const isSticky = sticky ?? (scroll === "page" || scroll === "region")
  return (
    <thead
      ref={ref}
      className={cn("[&_tr]:border-b", isSticky && "table-sticky-head", className)}
      {...props} />
  )
})

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props} />
))

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
    {...props} />
))

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted",
      className
    )}
    {...props} />
))

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement> & { pin?: "left" }
>(({ className, pin, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-10 px-2 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      pin === "left" && "table-pin-left",
      className
    )}
    {...props} />
))

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement> & { pin?: "left" }
>(({ className, pin, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "p-2 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      pin === "left" && "table-pin-left",
      className
    )}
    {...props} />
))

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-sm text-muted-foreground", className)}
    {...props} />
))

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
