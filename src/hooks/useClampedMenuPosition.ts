import { useLayoutEffect, useRef, useState } from 'react';

export interface ClampedPosition {
    left: number;
    top: number;
}

/**
 * Position a fixed-position popup at the pointer (`x`/`y`) but keep it inside
 * the viewport.
 *
 * A context menu opened near the right or bottom edge used to be cut off — the
 * pointer coordinates were applied verbatim, so the lower half or the right
 * edge of the menu was unreachable. The menu is measured after layout (before
 * the first paint, so no visible jump) and shifted back inside the viewport.
 *
 * @param x         Pointer x, in viewport coordinates.
 * @param y         Pointer y, in viewport coordinates.
 * @param signature Extra identity for the popup's content. Re-measuring is
 *                  keyed on it so a menu that changes height (e.g. a block is
 *                  present, adding a row) is clamped against its new size.
 * @param margin    Minimum distance to the viewport edges, in pixels.
 */
export function useClampedMenuPosition(x: number, y: number, signature = '', margin = 8) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [position, setPosition] = useState<ClampedPosition>({ left: x, top: y });

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;

        const { width, height } = element.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        // Prefer the pointer position, but never let the popup leave the
        // viewport — `max(margin, …)` also covers a menu larger than the
        // viewport itself, which then sits at the top/left edge.
        const maxLeft = Math.max(margin, viewportWidth - width - margin);
        const maxTop = Math.max(margin, viewportHeight - height - margin);

        setPosition({
            left: Math.min(Math.max(margin, x), maxLeft),
            top: Math.min(Math.max(margin, y), maxTop),
        });
    }, [x, y, signature, margin]);

    return { ref, position };
}
