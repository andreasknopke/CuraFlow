/**
 * UI references inside guide steps (ADR-0006).
 *
 * A step used to describe a control in prose — "Klicke auf „Hinzufügen"" — and
 * the label was whichever one the author remembered. The real button says
 * "Teammitglied hinzufügen", so the instruction pointed at something that does
 * not exist on screen. Prose cannot be checked, so the mistake repeats.
 *
 * A marker is the same idea as the `ui` page anchor, one level finer:
 *
 *   {{button:Teammitglied hinzufügen}}   the labelled button the user must find
 *   {{tab:Mitarbeiterliste}}             a tab inside the page
 *   {{menu:Exportieren/Drucken}}         a menu trigger
 *   {{icon:Plus}}                        a button whose only label is a symbol
 *
 * The widget renders each as a chip, so the reader sees the shape of the thing
 * to click — which is the whole point for symbol-only buttons. `catalog:check`
 * verifies that the label occurs in the frontend source and that the icon name
 * exists, so a renamed button fails the build instead of shipping.
 *
 * `{{icon:Name}}` names a lucide-react export. Only symbols the app really uses
 * are allowed; see `ICON_MAP` in the widget.
 */

export type UiRefKind = 'button' | 'tab' | 'menu' | 'icon';

export interface UiRef {
    kind: UiRefKind;
    /** Button or tab label for button/tab/menu; the lucide export name for icon. */
    value: string;
}

const KINDS = ['button', 'tab', 'menu', 'icon'] as const;

/** The regex group is a string; narrow it to the union rather than casting. */
function toKind(raw: string): UiRefKind | null {
    const match = KINDS.find((kind) => kind === raw);
    return match ?? null;
}

const MARKER = /\{\{\s*(button|tab|menu|icon)\s*:\s*([^}]+?)\s*\}\}/g;

/** Every marker in a string, for the gate and for rendering. */
export function parseUiRefs(text: string): UiRef[] {
    const refs: UiRef[] = [];
    for (const match of text.matchAll(MARKER)) {
        const kind = toKind(match[1]);
        if (kind) refs.push({ kind, value: match[2].trim() });
    }
    return refs;
}

/** Splits a step into literal text and markers, for the renderer. */
export function splitStep(text: string): Array<{ text: string } | { uiRef: UiRef }> {
    const parts: Array<{ text: string } | { uiRef: UiRef }> = [];
    let last = 0;

    for (const match of text.matchAll(MARKER)) {
        const kind = toKind(match[1]);
        if (!kind) continue;

        const index = match.index ?? 0;
        if (index > last) parts.push({ text: text.slice(last, index) });
        parts.push({ uiRef: { kind, value: match[2].trim() } });
        last = index + match[0].length;
    }

    if (last < text.length) parts.push({ text: text.slice(last) });
    return parts;
}
