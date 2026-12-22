/**
 * CuraFlow — Wünsche in der Besetzungsauswahl
 *
 * Die Dienstbesetzung zeigt pro Dienst und Tag eine Liste möglicher Personen.
 * Wünsche sind dort das stärkste Signal: wer sich genau diesen Dienst wünscht,
 * gehört nach oben; wer ihn ausdrücklich vermeiden will, nach unten. Wünsche zu
 * *anderen* Diensten bleiben relevant — sie sagen, dass die Person an dem Tag
 * verfügbar ist — dürfen aber nicht mit einem Treffer verwechselt werden und
 * werden deshalb anders eingefärbt.
 *
 * Die Entscheidung ist bewusst eine reine Funktion: keine Sortierung nach
 * Namen, keine Qualifikationslogik. Die Ansicht behält ihre bestehende
 * Reihenfolge und sortiert nur stabil nach dieser Rangstufe.
 *
 * @module components/schedule/staffingWishRanking
 */

/** Die Wunschfelder, die für die Einordnung nötig sind. */
export interface StaffingWishLike {
  type?: string | null;
  position?: string | null;
  status?: string | null;
}

export type StaffingWishTone =
  /** Wunsch für genau diesen Dienst. */
  | 'matches'
  /** Vermeidungswunsch für einen anderen Dienst — für diesen frei. */
  | 'available'
  /** Wunsch für einen anderen Dienst. */
  | 'elsewhere'
  /** Vermeidungswunsch für diesen Dienst oder "kein Dienst". */
  | 'contradicts'
  /** Kein Wunsch an diesem Tag. */
  | 'none';

export interface StaffingWishRanking {
  /** 0 = beste Passung … 4 = gegen den Wunsch. Aufsteigend sortieren. */
  rank: number;
  tone: StaffingWishTone;
  /** Der Wunsch, der die Einordnung bestimmt, sonst null. */
  wish: StaffingWishLike | null;
  /** Kurztext für die Zeile („Dienstwunsch: Frühschicht"). */
  label: string | null;
  /** Tailwind-Klassen für das Listen-Element. */
  itemClassName: string;
}

const RANK_BY_TONE: Record<StaffingWishTone, number> = {
  matches: 0,
  available: 1,
  elsewhere: 2,
  none: 3,
  contradicts: 4,
};

/**
 * Sattes Grün für den Treffer, Blau für „vermeidet etwas anderes" (die Person
 * kommt für diesen Dienst in Frage), Amber für einen Wunsch zu einem anderen
 * Dienst und Rot für den Widerspruch.
 */
const CLASS_BY_TONE: Record<StaffingWishTone, string> = {
  matches: 'bg-emerald-100 text-emerald-900 font-semibold border-l-4 border-emerald-600',
  available: 'bg-sky-50 text-sky-900 border-l-4 border-sky-400',
  elsewhere: 'bg-amber-50 text-amber-900 border-l-4 border-amber-400',
  none: '',
  contradicts: 'bg-rose-100 text-rose-900 font-medium border-l-4 border-rose-600',
};

const labelFor = (wish: StaffingWishLike): string => {
  if (wish.type === 'avoid_service') return `Vermeidet: ${wish.position ?? 'Dienst'}`;
  if (wish.type === 'no_service') return 'Kein Dienst';
  return `Dienstwunsch: ${wish.position ?? 'Beliebiger Dienst'}`;
};

const toneFor = (wish: StaffingWishLike, servicePosition: string): StaffingWishTone => {
  const wished = wish.position == null ? '' : String(wish.position);

  if (wish.type === 'no_service') return 'contradicts';
  if (wish.type === 'avoid_service') {
    return wished === servicePosition ? 'contradicts' : 'available';
  }
  // Ein Wunsch ohne Dienstangabe passt zu jedem Dienst des Tages.
  if (!wished || wished === servicePosition) return 'matches';
  return 'elsewhere';
};

const EMPTY: StaffingWishRanking = {
  rank: RANK_BY_TONE.none,
  tone: 'none',
  wish: null,
  label: null,
  itemClassName: '',
};

/**
 * Einordnung einer Person für einen bestimmten Dienst.
 *
 * Abgelehnte Wünsche zählen nicht: sie sind keine Absicht mehr. Bei mehreren
 * Wünschen gewinnt der aussagekräftigste (niedrigste Rang).
 */
export const resolveStaffingWishRanking = (
  wishes: ReadonlyArray<StaffingWishLike> | null | undefined,
  servicePosition: string,
): StaffingWishRanking => {
  if (!servicePosition || !wishes || wishes.length === 0) return EMPTY;

  // Start without a winner: `contradicts` ranks below `none`, so seeding with
  // EMPTY would hide every contradiction.
  let best: StaffingWishRanking | null = null;
  for (const wish of wishes) {
    if (wish.status === 'rejected') continue;
    const tone = toneFor(wish, servicePosition);
    const candidate: StaffingWishRanking = {
      rank: RANK_BY_TONE[tone],
      tone,
      wish,
      label: labelFor(wish),
      itemClassName: CLASS_BY_TONE[tone],
    };
    if (best === null || candidate.rank < best.rank) best = candidate;
  }

  return best ?? EMPTY;
};

/** Stabile Sortierung: nur die Rangstufe, die bestehende Reihenfolge bleibt. */
export const sortByStaffingWishRank = <T>(
  entries: ReadonlyArray<T>,
  rankingFor: (entry: T) => StaffingWishRanking,
): T[] => entries
  .map((entry, index) => ({ entry, index, rank: rankingFor(entry).rank }))
  .sort((left, right) => left.rank - right.rank || left.index - right.index)
  .map((item) => item.entry);
