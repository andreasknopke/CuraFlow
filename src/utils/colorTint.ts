/**
 * CuraFlow — theming for colours configured under "Farben anpassen".
 *
 * Configured colours are stored as a pastel background plus dark text. That pair
 * is right for the light theme and the brightest element on a dark screen, so a
 * colour must never reach the DOM as a resolved `backgroundColor`: it is passed
 * as a CSS custom property and `.cf-tint` / `.cf-tint-wash` (src/index.css)
 * derive the theme-appropriate paint from it.
 *
 *   --cf-tint-bg        the configured background colour
 *   --cf-tint-text      the configured text colour (optional)
 *   --cf-tint-strength  wash only: light-mode alpha, e.g. 20%
 *
 * Light mode renders the configured pair unchanged; dark mode keeps the hue and
 * drops its luminance. No JS decision is involved, so the same rule covers the
 * Wochenplan, the Mitarbeiterplan and anything added later, and the PDF export
 * — which reads the raw hex — is unaffected.
 *
 * @module utils/colorTint
 */

import type { CSSProperties } from 'react';

export const TINT_CLASS = 'cf-tint';
export const TINT_WASH_CLASS = 'cf-tint-wash';

export const TINT_BG_VAR = '--cf-tint-bg';
export const TINT_TEXT_VAR = '--cf-tint-text';
export const TINT_STRENGTH_VAR = '--cf-tint-strength';

/** Props for an element tinted with a configured colour. */
export interface TintedProps {
    className: string;
    style: CSSProperties;
}

/**
 * A chip colour: the raw pair *and* the tint variables.
 *
 * Both live on the same object on purpose. The raw `backgroundColor`/`color`
 * stay available for consumers that need a real colour (gradients, the drag
 * clone, the PDF export), while `resolveChipPaint()` prefers the variables and
 * drops the raw background, so the CSS can theme it.
 */
export interface ChipColorStyle extends CSSProperties {
    backgroundColor: string;
    color: string;
    [TINT_BG_VAR]?: string;
    [TINT_TEXT_VAR]?: string;
}

const customProperties = (bg: string | null | undefined, text: string | null | undefined): CSSProperties => {
    const style: Record<string, string> = {};
    if (bg) style[TINT_BG_VAR] = bg;
    if (text) style[TINT_TEXT_VAR] = text;
    return style as CSSProperties;
};

/**
 * Tint props for a band or label painted with the configured colour at full
 * strength (section header, row label, chip).
 */
export function tintProps(
    bg: string | null | undefined,
    text: string | null | undefined,
    strength?: number,
): TintedProps {
    const style = customProperties(bg, text);
    if (strength !== undefined) {
        (style as Record<string, string>)[TINT_STRENGTH_VAR] = `${strength}%`;
    }
    return {
        className: strength === undefined ? TINT_CLASS : TINT_WASH_CLASS,
        style,
    };
}

/** Chip colour carrying the raw pair and the tint variables. */
export function chipColorStyle(bg: string, text: string): ChipColorStyle {
    return { backgroundColor: bg, color: text, ...customProperties(bg, text) } as ChipColorStyle;
}

/**
 * Split a chip colour into what should actually be painted.
 *
 * A tinted chip gets the variables plus `cf-tint` and **no** inline background —
 * an inline `backgroundColor` would beat the class and lock the chip to the
 * light theme. Anything without the variables keeps its literal colours, so
 * wish stripes and hard-coded chips are unaffected.
 */
export function resolveChipPaint(style: CSSProperties | undefined | null): TintedProps {
    const bg = style ? (style as ChipColorStyle)[TINT_BG_VAR] : undefined;
    if (!bg) return { className: '', style: {} };

    const text = (style as ChipColorStyle)[TINT_TEXT_VAR];
    return {
        className: TINT_CLASS,
        style: customProperties(bg, text),
    };
}

/** True when the style carries tint variables. */
export function isTintedStyle(style: CSSProperties | undefined | null): boolean {
    return Boolean(style && (style as ChipColorStyle)[TINT_BG_VAR]);
}
