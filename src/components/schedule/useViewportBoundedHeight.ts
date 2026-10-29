/**
 * CuraFlow — Höhe bis zum unteren Fensterrand
 *
 * Der Plan begrenzt seinen scrollenden Bereich über `calc(100vh - 180px)`.
 * Das stimmt nur, solange Kopfzeile, Werkzeugleiste und Seitenrand zusammen
 * 180px hoch bleiben. Wächst die Leiste darüber (mehr Werkzeuge, umbrechende
 * Knöpfe), ragt der Bereich über den Fensterrand hinaus: Die Seite bekommt
 * eine zweite Scrollbar, und der unten haftende „Anwesenheiten"-Bereich parkt
 * unterhalb des sichtbaren Fensters.
 *
 * Der Hook misst stattdessen den Abstand zwischen dem oberen Rand des Elements
 * und dem unteren Fensterrand und zieht den unteren Seitenrand ab. Das Element
 * füllt damit genau den sichtbaren Bereich, es bleibt bei einer Scrollbar.
 *
 * @module schedule/useViewportBoundedHeight
 */

import * as React from 'react';

/** CSS-Variable, über die die gemessene Höhe an das Element weitergereicht wird. */
export const VIEWPORT_BOUNDED_HEIGHT_VAR = '--schedule-board-max-height';

/** Nie kleiner als das, sonst wäre der Plan bei kleinen Fenstern unbenutzbar. */
const MIN_HEIGHT_PX = 240;

/** Rundungsreserve, damit die Seite nicht durch Subpixel eine Scrollbar erhält. */
const SAFETY_GAP_PX = 1;

export interface ViewportBoundedHeight {
    /** Callback-Ref auf das zu begrenzende Element. */
    ref: (element: HTMLDivElement | null) => void;
    /** Inline-Style mit der gemessenen Höhe als CSS-Variable. */
    style: React.CSSProperties;
}

/** Unterer Seitenrand der Inhaltsfläche, damit die Seite selbst nicht scrollt. */
const readBottomGap = (element: HTMLElement): number => {
    const main = element.closest('main');
    if (!main) return 0;

    const paddingBottom = Number.parseFloat(window.getComputedStyle(main).paddingBottom);
    return Number.isFinite(paddingBottom) ? paddingBottom : 0;
};

export function useViewportBoundedHeight(): ViewportBoundedHeight {
    // State statt useRef, damit das Element nach einem späteren Einhängen
    // (z. B. Split-View) erneut gemessen wird.
    const [element, setElement] = React.useState<HTMLDivElement | null>(null);
    const [height, setHeight] = React.useState<number | null>(null);

    React.useLayoutEffect(() => {
        if (!element) return;

        const measure = (): void => {
            const top = element.getBoundingClientRect().top;
            const available = window.innerHeight - top - readBottomGap(element) - SAFETY_GAP_PX;
            setHeight(Math.max(MIN_HEIGHT_PX, Math.floor(available)));
        };

        measure();

        window.addEventListener('resize', measure);

        // Änderungen oberhalb (Werkzeugleiste, Hinweiszeilen) verschieben den
        // oberen Rand, ohne dass sich die Fenstergröße ändert.
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(document.documentElement);

        return () => {
            window.removeEventListener('resize', measure);
            observer?.disconnect();
        };
    }, [element]);

    const style = React.useMemo<React.CSSProperties>(
        () => (height === null ? {} : { [VIEWPORT_BOUNDED_HEIGHT_VAR]: `${height}px` }) as React.CSSProperties,
        [height],
    );

    return { ref: setElement, style };
}
