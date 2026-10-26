/**
 * CuraFlow — Abbreviations for the Mitarbeiterplan matrix.
 *
 * The Mitarbeiterplan renders one column per day, so a cell is far too narrow
 * for full service names. Services are therefore shown as a short label:
 * either the `short_name` configured on the workplace (admin workplace dialog)
 * or a value derived from the service name.
 *
 * Absences are not services — they carry fixed codes (U, K, F, …) so they are
 * recognizable at a glance in every view.
 *
 * @module utils/shiftAbbreviation
 */

/** Minimal shape the lookup needs; `Workplace` satisfies it. */
export interface AbbreviationSource {
  name: string;
  short_name?: string | null;
}

/** Absence positions and the code shown in the matrix. */
export const ABSENCE_ABBREVIATIONS: Readonly<Record<string, string>> = {
  Urlaub: 'U',
  Schichturlaub: 'SU',
  Krank: 'K',
  Frei: 'F',
  Dienstreise: 'D',
  'Nicht verfügbar': 'NV',
};

/** Tailwind classes per absence code — used by the matrix chips. */
export const ABSENCE_STYLES: Readonly<Record<string, string>> = {
  Urlaub: 'bg-emerald-100 border-emerald-200 text-emerald-800',
  Schichturlaub: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  Krank: 'bg-rose-100 border-rose-200 text-rose-800',
  Frei: 'bg-slate-100 border-slate-200 text-slate-700',
  Dienstreise: 'bg-sky-100 border-sky-200 text-sky-800',
  'Nicht verfügbar': 'bg-amber-100 border-amber-200 text-amber-800',
};

/** Longest configured label we accept before falling back to derivation. */
const MAX_LABEL_LENGTH = 4;

/** Derived labels stay at two characters so month columns keep their width. */
const MAX_DERIVED_LENGTH = 2;

/** Words that carry no meaning for an abbreviation ("Dienst Röntgen" → "Röntgen"). */
const NOISE_PREFIX = /^(?:dienst|rotation|schicht)\s+/i;

const splitWords = (value: string): string[] =>
  value
    .split(/[\s\-_/.,()[\]]+/)
    .map((word) => word.trim())
    .filter(Boolean);

/**
 * Whether the position is an absence ("Urlaub", "Krank", …).
 *
 * Uses the code table as the single source of truth so a new absence type is
 * added in exactly one place.
 */
export function isAbsencePosition(position: string): boolean {
  return Object.prototype.hasOwnProperty.call(ABSENCE_ABBREVIATIONS, position);
}

/** The fixed code for an absence position, or `null` for services. */
export function absenceAbbreviation(position: string): string | null {
  return ABSENCE_ABBREVIATIONS[position] ?? null;
}

/**
 * Derives an abbreviation from a service name.
 *
 * - multi-word names use the word initials: `"Röntgen Früh"` → `RF`
 * - single-word names use their first two letters: `"Spätdienst"` → `SP`
 * - empty input yields `?` so a cell never renders as blank whitespace
 */
export function deriveShiftAbbreviation(name: string): string {
  const cleaned = String(name ?? '').replace(NOISE_PREFIX, '').trim();
  if (!cleaned) return '?';

  const words = splitWords(cleaned);
  const derived =
    words.length > 1
      ? words.map((word) => word[0] ?? '').join('')
      : cleaned.slice(0, MAX_DERIVED_LENGTH);

  return derived.slice(0, MAX_DERIVED_LENGTH).toUpperCase() || '?';
}

/**
 * The label for one service: the configured `short_name` wins, otherwise the
 * name is abbreviated. Absence positions always return their fixed code.
 */
export function resolveShiftAbbreviation(
  source: AbbreviationSource | null | undefined,
  fallbackName = '',
): string {
  const name = source?.name ?? fallbackName;
  const absence = absenceAbbreviation(name);
  if (absence) return absence;

  const configured = String(source?.short_name ?? '').trim();
  if (configured) return configured.slice(0, MAX_LABEL_LENGTH);

  return deriveShiftAbbreviation(name);
}

/**
 * Builds a `position → label` resolver for a workplace list.
 *
 * Positions that no longer exist as workplaces (deleted service, legacy data)
 * still render a derived label instead of an empty chip.
 */
export function createShiftAbbreviationLookup(
  workplaces: readonly AbbreviationSource[],
): (position: string) => string {
  const byName = new Map<string, AbbreviationSource>();
  for (const workplace of workplaces) {
    byName.set(workplace.name, workplace);
  }

  return (position: string): string =>
    resolveShiftAbbreviation(byName.get(position) ?? null, position);
}
