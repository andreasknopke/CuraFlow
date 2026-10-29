// @vitest-environment happy-dom
import type { CSSProperties } from 'react';
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { useViewportBoundedHeight, VIEWPORT_BOUNDED_HEIGHT_VAR } from '../useViewportBoundedHeight';

const attachElement = (
    ref: (element: HTMLDivElement | null) => void,
    top: number,
): HTMLDivElement => {
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ top } as DOMRect);
    (document.querySelector('main') ?? document.body).appendChild(element);
    act(() => { ref(element); });
    return element;
};

const readHeight = (style: CSSProperties): string | undefined =>
    (style as Record<string, string | undefined>)[VIEWPORT_BOUNDED_HEIGHT_VAR];

describe('useViewportBoundedHeight', () => {
    beforeEach(() => {
        document.body.innerHTML = '<main style="padding-bottom: 32px"></main>';
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(900);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        document.body.innerHTML = '';
    });

    it('exposes no height before an element is attached', () => {
        const { result } = renderHook(() => useViewportBoundedHeight());

        expect(readHeight(result.current.style)).toBeUndefined();
    });

    it('fills the space between the element top and the viewport bottom', () => {
        const { result } = renderHook(() => useViewportBoundedHeight());

        attachElement(result.current.ref, 200);

        // 900 - 200 (top) - 32 (main padding) - 1 (rounding reserve)
        expect(readHeight(result.current.style)).toBe('667px');
    });

    it('re-measures when the window is resized', () => {
        const { result } = renderHook(() => useViewportBoundedHeight());
        attachElement(result.current.ref, 200);

        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1000);
        act(() => { window.dispatchEvent(new Event('resize')); });

        expect(readHeight(result.current.style)).toBe('767px');
    });

    it('keeps a usable minimum height in very short windows', () => {
        const { result } = renderHook(() => useViewportBoundedHeight());

        attachElement(result.current.ref, 880);

        expect(readHeight(result.current.style)).toBe('240px');
    });

    it('measures again when a new element is attached', () => {
        const { result } = renderHook(() => useViewportBoundedHeight());
        const first = attachElement(result.current.ref, 200);

        first.remove();
        attachElement(result.current.ref, 400);

        expect(readHeight(result.current.style)).toBe('467px');
    });

    it('ignores the page padding outside of the app shell', () => {
        document.body.innerHTML = '';
        const { result } = renderHook(() => useViewportBoundedHeight());

        attachElement(result.current.ref, 100);

        expect(readHeight(result.current.style)).toBe('799px');
    });
});
