/**
 * CuraFlow — shared colour resolution for the three plan views.
 *
 * Wochenplan, Dienstbesetzung and Mitarbeiterplan are three readings of the
 * same roster, so a colour configured in "Farben anpassen" must mean the same
 * thing in all of them. The rows live in one table (`ColorSetting`, categories
 * `section` / `position` / `rotation` / `absence` / `role`), which is why this
 * module resolves them once instead of each view picking its own subset.
 *
 * Two different things are coloured, matching what a chip *is*:
 *
 * - a chip that stands for a person (Wochenplan, Dienstbesetzung) takes the
 *   role colour — the same person keeps the same colour everywhere;
 * - a chip that stands for a workplace (Mitarbeiterplan cells, row headers)
 *   takes the workplace colour, falling back to its category.
 *
 * Returning `null` rather than a default is deliberate: the views keep their
 * own (Tailwind) look until a planner actually configured a colour, so this
 * module adds customisation without restyling every cell.
 *
 * @module utils/scheduleColors
 */

import type { ColorSetting, Workplace } from '@/types';
import { DEFAULT_COLORS, getDefaultRotationColor, getDefaultServiceColor } from '@/utils/colorDefaults';

/** A resolved background/text pair, ready for an inline style. */
export interface ResolvedColor {
  bg: string;
  text: string;
}

/** The colour rows, as returned by `db.ColorSetting.list()`. */
export type ColorRows = ReadonlyArray<Pick<ColorSetting, 'name' | 'category' | 'bg_color' | 'text_color'>>;

/** The workplace fields the resolver needs. */
export type ColorWorkplace = Pick<Workplace, 'name' | 'category'>;

const findRow = (rows: ColorRows, name: string, category: string): ResolvedColor | null => {
  const row = rows.find((entry) => entry.name === name && entry.category === category);
  if (!row) return null;
  const bg = row.bg_color;
  const text = row.text_color;
  // A half-filled row (only one channel set) is not a usable colour pair.
  if (!bg || !text) return null;
  return { bg, text };
};

/**
 * Role colour for a person chip.
 *
 * Falls back to `DEFAULT_COLORS.roles`, then to the neutral grey the
 * Wochenplan has always used, because a person chip without any colour would
 * be unreadable next to the styled ones.
 */
export function resolveRoleColor(role: string | null | undefined, rows: ColorRows): ResolvedColor {
  const name = String(role ?? '').trim();
  const custom = name ? findRow(rows, name, 'role') : null;
  if (custom) return custom;

  const fallback = name ? DEFAULT_COLORS.roles[name] : undefined;
  if (fallback) return { bg: fallback.bg, text: fallback.text };

  return { bg: '#f3f4f6', text: '#1f2937' };
}

/**
 * Workplace colour for a cell or row header.
 *
 * Precedence mirrors the Wochenplan: an explicit workplace colour wins, then a
 * configured rotation colour, then the colour of its category. Returns `null`
 * when nothing was configured, so callers keep their own styling.
 *
 * `rotationIndex` feeds the rotation palette default, matching the
 * "Rotationen" tab in the colour dialog.
 */
export function resolveWorkplaceColor(
  position: string,
  workplace: ColorWorkplace | null | undefined,
  rows: ColorRows,
  rotationIndex = 0,
): ResolvedColor | null {
  const custom = findRow(rows, position, 'position');
  if (custom) return custom;

  const category = workplace?.category ?? '';

  if (category === 'Rotationen') {
    const rotation = findRow(rows, position, 'rotation');
    if (rotation) return rotation;
    if (rows.some((entry) => entry.category === 'rotation' && entry.name === position)) {
      // Configured row without usable colours — keep the palette default.
      const palette = getDefaultRotationColor(rotationIndex);
      return { bg: palette.bg, text: palette.text };
    }
  }

  if (category) {
    const section = findRow(rows, category, 'section');
    if (section) return section;
  }

  return null;
}

/**
 * Farbe eines Dienstes in der Wunschkiste.
 *
 * Anders als {@link resolveWorkplaceColor} liefert sie immer eine Farbe: in der
 * Wunschkiste trägt die Farbe die Information, *welcher* Dienst gewünscht ist —
 * ein Wunsch ohne Farbe wäre nicht lesbar. Vorrang hat die vom Administrator
 * unter „Farben anpassen" gesetzte Arbeitsplatzfarbe; ohne Eintrag kommt die
 * Palette nach Position des Dienstes in der Liste.
 *
 * Rot bleibt dem „Kein Dienst"-Wunsch vorbehalten und kommt hier nicht vor.
 */
export function resolveWishServiceColor(
  position: string,
  rows: ColorRows,
  serviceIndex = 0,
): ResolvedColor {
  const name = String(position ?? '').trim();
  if (name) {
    const custom = findRow(rows, name, 'position');
    if (custom) return custom;
  }
  return getDefaultServiceColor(serviceIndex);
}

/**
 * Colour for an absence entry ("Urlaub", "Krank", …).
 *
 * Only the `absence` category counts here; absence colours are deliberately
 * independent of the workplace that happens to share the name.
 */
export function resolveAbsenceColor(position: string, rows: ColorRows): ResolvedColor | null {
  return findRow(rows, position, 'absence');
}
