import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A bounded scroll region for tables.
 *
 * Beyond owning the scrollport (so a pinned header and frozen columns work
 * inside it), it keeps the horizontal scrollbar *reachable*: a duplicate
 * scrollbar is pinned to the bottom of the visible area and kept in sync with
 * the region. Without this the native horizontal scrollbar sits at the end of
 * the content, forcing the user to scroll to the bottom of a tall table just to
 * scroll sideways.
 *
 * The proxy is only rendered when the content is actually wider than the
 * viewport, so narrow tables gain nothing.
 */
function TableScrollRegion({
  className,
  children,
  onScroll,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const scrollerRef = React.useRef<HTMLDivElement | null>(null);
  const proxyRef = React.useRef<HTMLDivElement | null>(null);
  const [contentWidth, setContentWidth] = React.useState(0);
  const [viewportWidth, setViewportWidth] = React.useState(0);

  React.useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const measure = () => {
      setContentWidth(scroller.scrollWidth);
      setViewportWidth(scroller.clientWidth);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    // The table can change width (columns, content) independently of the
    // region's own size, so observe it too.
    const table = scroller.querySelector("table");
    if (table) observer.observe(table);
    return () => { observer.disconnect(); };
  }, []);

  const showProxy = contentWidth > viewportWidth + 1;

  // Keep the proxy's scroll offset in step with the real region (both ways).
  React.useEffect(() => {
    const scroller = scrollerRef.current;
    const proxy = proxyRef.current;
    if (scroller && proxy) proxy.scrollLeft = scroller.scrollLeft;
  }, [contentWidth, viewportWidth, showProxy]);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    const proxy = proxyRef.current;
    if (scroller && proxy) {
      const source = event.currentTarget;
      const target = source === scroller ? proxy : scroller;
      if (target.scrollLeft !== source.scrollLeft) target.scrollLeft = source.scrollLeft;
    }
    onScroll?.(event);
  };

  return (
    <div
      ref={scrollerRef}
      className={cn("table-scroll-region", className)}
      onScroll={handleScroll}
      {...props}
    >
      {children}
      {showProxy && (
        <div
          ref={proxyRef}
          aria-hidden="true"
          onScroll={handleScroll}
          className="sticky bottom-0 left-0 z-40 h-3 w-full overflow-x-auto print:hidden"
        >
          <div style={{ width: contentWidth }} className="h-px" />
        </div>
      )}
    </div>
  );
}

export { TableScrollRegion };
