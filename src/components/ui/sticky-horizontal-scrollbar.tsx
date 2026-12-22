import * as React from "react";
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area";
import { ScrollBar } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

/**
 * A container that provides an always-visible horizontal scrollbar
 * at the bottom, reusing the existing Radix ScrollBar component.
 *
 * The native horizontal scrollbar is hidden via CSS internally.
 * The container fills its parent (`max-h-full`) so that the
 * horizontal scrollbar sticks to the visible bottom edge.
 * Overflow content scrolls vertically within the container.
 *
 * Props:
 *   className  — additional classes for the Root container
 *   children   — scrollable content
 */
const StickyHorizontalScrollbar = React.forwardRef<
  React.ComponentRef<typeof ScrollAreaPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root>
>(
  ({ className, children, ...props }, ref) => {
    return (
      <ScrollAreaPrimitive.Root
        ref={ref}
        type="always"
        className={cn("relative overflow-hidden max-h-full print:overflow-visible print:max-h-none", className)}
        {...props}
      >
        {/* Viewport — handles both horizontal and vertical scrolling. The
            `[&>div]:!block` override replaces Radix's `display: table` content
            wrapper, which would otherwise grow to the max-content width of
            nowrap/truncated text and push the whole area wider than its box. */}
        <ScrollAreaPrimitive.Viewport className="h-full w-full rounded-[inherit] [&>div]:!block">
          {children}
        </ScrollAreaPrimitive.Viewport>

        {/* Vertical scrollbar */}
        <ScrollBar orientation="vertical" />

        {/* Horizontal scrollbar — always visible via type="always" */}
        <ScrollBar
          orientation="horizontal"
          className="sticky bottom-0 z-10"
        />

        <ScrollAreaPrimitive.Corner />
      </ScrollAreaPrimitive.Root>
    );
  }
);

export { StickyHorizontalScrollbar };
