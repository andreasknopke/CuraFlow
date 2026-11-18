import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { useClampedMenuPosition } from '../useClampedMenuPosition';

/**
 * A context menu must never leave the viewport. Before this, the pointer
 * coordinates were applied verbatim, so a menu opened near the right or bottom
 * edge was cut off and part of it unreachable.
 */

/** jsdom performs no layout, so the inline box size is reported instead. */
function mockLayoutFromInlineStyle() {
    return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const element = this as HTMLElement;
        return {
            width: parseFloat(element.style.width) || 0,
            height: parseFloat(element.style.height) || 0,
            top: 0,
            left: 0,
            bottom: 0,
            right: 0,
            x: 0,
            y: 0,
            toJSON: () => ({}),
        } as DOMRect;
    });
}

let rectSpy: ReturnType<typeof mockLayoutFromInlineStyle>;

beforeEach(() => {
    rectSpy = mockLayoutFromInlineStyle();
});

afterEach(() => {
    rectSpy.mockRestore();
});

function Probe({ x, y, width, height, signature = '' }: { x: number; y: number; width: number; height: number; signature?: string }) {
    const { ref, position } = useClampedMenuPosition(x, y, signature);
    return (
        <div
            ref={ref}
            data-testid="menu"
            style={{ position: 'fixed', left: position.left, top: position.top, width, height }}
        />
    );
}

function menuPosition(): { left: number; top: number } {
    const menu = screen.getByTestId('menu');
    return { left: parseFloat(menu.style.left), top: parseFloat(menu.style.top) };
}

const MARGIN = 8;

describe('useClampedMenuPosition', () => {
    it('keeps the pointer position when there is room', async () => {
        render(<Probe x={100} y={120} width={200} height={150} />);

        await waitFor(() => {
            expect(menuPosition()).toEqual({ left: 100, top: 120 });
        });
    });

    it('shifts the menu left when it would overflow the right edge', async () => {
        const x = window.innerWidth - 20;
        render(<Probe x={x} y={100} width={260} height={150} />);

        await waitFor(() => {
            const { left } = menuPosition();
            expect(left).toBe(window.innerWidth - 260 - MARGIN);
            expect(left).toBeLessThan(x);
        });
    });

    it('shifts the menu up when it would overflow the bottom edge', async () => {
        const y = window.innerHeight - 20;
        render(<Probe x={100} y={y} width={260} height={200} />);

        await waitFor(() => {
            const { top } = menuPosition();
            expect(top).toBe(window.innerHeight - 200 - MARGIN);
            expect(top).toBeLessThan(y);
        });
    });

    it('clamps menu larger than the viewport to the margin', async () => {
        render(<Probe x={window.innerWidth - 10} y={window.innerHeight - 10} width={window.innerWidth + 400} height={window.innerHeight + 400} />);

        await waitFor(() => {
            expect(menuPosition()).toEqual({ left: MARGIN, top: MARGIN });
        });
    });

    it('never places the menu at negative coordinates', async () => {
        render(<Probe x={-50} y={-40} width={200} height={150} />);

        await waitFor(() => {
            expect(menuPosition()).toEqual({ left: MARGIN, top: MARGIN });
        });
    });

    it('re-measures when the menu content changes height', async () => {
        const { rerender } = render(<Probe x={100} y={window.innerHeight - 20} width={260} height={100} signature="block" />);
        await waitFor(() => {
            expect(menuPosition().top).toBe(window.innerHeight - 100 - MARGIN);
        });

        // Same pointer position, taller menu (a block row appears), so the
        // signature changes and the menu is clamped against its new size.
        rerender(<Probe x={100} y={window.innerHeight - 20} width={260} height={300} signature="block+info" />);

        await waitFor(() => {
            expect(menuPosition().top).toBe(window.innerHeight - 300 - MARGIN);
        });
    });

    it('does not throw when the popup is not rendered', () => {
        const onError = vi.fn();
        const Previous = window.onerror;
        window.onerror = onError;

        function Hidden() {
            useClampedMenuPosition(10, 10);
            return null;
        }
        render(<Hidden />);

        expect(onError).not.toHaveBeenCalled();
        window.onerror = Previous;
    });
});
