/**
 * CuraFlow — Mitarbeiterplan picker ordering.
 *
 * The plan lists every service for every employee, but a service the employee
 * may not perform must not sit at the top of the list where the planner picks
 * first. This module splits the services into the ones the employee is
 * qualified for and the ones that would hit a qualification blocker, so the
 * caller can render the latter further down and tinted.
 *
 * The qualification verdict itself is not re-implemented here: the buckets and
 * the two blocker predicates come from `placementPrimitives`, which is the one
 * definition shared with `QualificationRule`, auto-fill and the cost function.
 * This is a *hint* for ordering, not a gate — the write still runs through the
 * full validation pipeline.
 *
 * @module components/schedule/staffPlanServiceOptions
 */

import type { Workplace, WorkplaceQualification } from '@/types';
import {
  classifyWorkplaceQuals,
  hasExcludedQual,
  missingMandatoryQuals,
} from '@/components/validation/placement/placementPrimitives';
import type { ShiftPickerGroup, ShiftPickerNotice, ShiftPickerOption } from './ShiftPicker';

/** The slice of a workplace the option list needs. */
type ServiceWorkplace = Pick<Workplace, 'id' | 'name' | 'short_name'>;

export interface StaffPlanServiceOptionSources {
  /** Services shown in the plan, in display order. */
  workplaces: ServiceWorkplace[];
  /** Qualification ids the employee holds. */
  doctorQualIds: string[];
  /** Qualification rows of one workplace. */
  qualsForWorkplace: (workplaceId: string) => WorkplaceQualification[];
  /** Qualification id → display name. */
  qualificationName: (qualificationId: string) => string;
  /** Position name → abbreviation used as the option label. */
  labelFor: (position: string) => string;
  /**
   * False while the qualification data is still loading. Without it every
   * service would look unqualified, so everything stays in `allowed`.
   */
  qualificationsReady: boolean;
}

export interface StaffPlanServiceOptions {
  /** Services the employee may perform — listed first. */
  allowed: ShiftPickerOption[];
  /** Services that would hit a qualification blocker — listed last, tinted. */
  conflicted: ShiftPickerOption[];
}

/** Red tint shared by conflicted options. */
const CONFLICT_ITEM_CLASS =
  'bg-red-50/70 text-red-700 data-[selected=true]:bg-red-100 data-[selected=true]:text-red-800';

/** Names the qualification blocker, or null when the employee may serve here. */
function conflictNote(
  doctorQualIds: string[],
  buckets: ReturnType<typeof classifyWorkplaceQuals>,
  qualificationName: (id: string) => string,
): string | null {
  const names = (ids: string[]): string => ids.map(qualificationName).join(', ');

  // Same order as QualificationRule: a hard exclusion wins over a missing
  // mandatory qualification.
  if (hasExcludedQual(doctorQualIds, buckets.excluded)) {
    const hit = buckets.excluded.filter((id) => doctorQualIds.includes(id));
    return `Ausgeschlossen: ${names(hit)}`;
  }

  const missing = missingMandatoryQuals(doctorQualIds, buckets.mandatory);
  if (missing.length > 0) {
    return `Fehlende Pflicht-Qualifikation: ${names(missing)}`;
  }

  return null;
}

/** Splits the services of one employee into "allowed" and "conflict". */
export function splitServiceOptionsForEmployee({
  workplaces,
  doctorQualIds,
  qualsForWorkplace,
  qualificationName,
  labelFor,
  qualificationsReady,
}: StaffPlanServiceOptionSources): StaffPlanServiceOptions {
  const allowed: ShiftPickerOption[] = [];
  const conflicted: ShiftPickerOption[] = [];

  for (const workplace of workplaces) {
    const option: ShiftPickerOption = {
      value: workplace.name,
      label: labelFor(workplace.name),
      description: workplace.name,
      keywords: workplace.short_name ?? undefined,
    };

    const note = qualificationsReady
      ? conflictNote(
        doctorQualIds,
        classifyWorkplaceQuals(qualsForWorkplace(workplace.id)),
        qualificationName,
      )
      : null;

    if (note) {
      conflicted.push({ ...option, note, itemClassName: CONFLICT_ITEM_CLASS });
    } else {
      allowed.push(option);
    }
  }

  return { allowed, conflicted };
}

// ─── Wünsche in der Auswahl ───────────────────────────────────────────────────

/** The wish fields the picker needs. Accepts a full `WishRequest`. */
export interface StaffPlanWishLike {
  /** Present on a full `WishRequest`; used to key suggestion chips. */
  id?: string | null;
  doctor_id?: string | null;
  date?: string | null;
  range_start?: string | null;
  range_end?: string | null;
  type?: string | null;
  position?: string | null;
  status?: string | null;
  priority?: string | null;
  reason?: string | null;
  requested_time_window_start?: string | null;
  requested_time_window_end?: string | null;
}

/** Grün für den gewünschten Dienst, Rot für den zu vermeidenden. */
const WISH_ITEM_CLASS =
  'bg-emerald-50 text-emerald-900 data-[selected=true]:bg-emerald-100 data-[selected=true]:text-emerald-950';
const AVOID_ITEM_CLASS =
  'bg-rose-50 text-rose-900 data-[selected=true]:bg-rose-100 data-[selected=true]:text-rose-950';

const WISH_NOTE_CLASS = 'text-emerald-700';
const AVOID_NOTE_CLASS = 'text-rose-700';

/** 'HH:MM:SS' → 'HH:MM', sonst null. */
const clock = (value?: string | null): string | null => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : null;
};

interface PositionDecoration {
  tone: 'wish' | 'avoid';
  note: string;
  /** 0 = nach oben, 2 = nach unten, 1 = unverändert. */
  rank: number;
}

/**
 * Was der Wunsch über einen Dienst sagt. Ein Wunsch für genau diesen Dienst
 * gewinnt gegen eine Vermeidung desselben Dienstes (widersprüchliche Eingabe,
 * der positive Wunsch ist die Planungsabsicht).
 */
function decorationFor(wish: StaffPlanWishLike): PositionDecoration | null {
  if (wish.type !== 'service' && wish.type !== 'avoid_service') return null;
  if (!wish.position) return null;

  if (wish.type === 'avoid_service') {
    return { tone: 'avoid', note: 'Dienst vermeiden', rank: 2 };
  }

  const window = clock(wish.requested_time_window_start) && clock(wish.requested_time_window_end)
    ? ` · ${clock(wish.requested_time_window_start)}–${clock(wish.requested_time_window_end)}`
    : '';
  const priority = wish.priority === 'high' ? ' · hohe Priorität' : '';
  return { tone: 'wish', note: `Dienstwunsch${priority}${window}`, rank: 0 };
}

/** Ordering within a group: wished services first, avoided ones last. */
const rankOf = (option: ShiftPickerOption, decorations: Map<string, PositionDecoration>): number =>
  decorations.get(option.value)?.rank ?? 1;

export interface StaffPlanWishPicker {
  groups: ShiftPickerGroup[];
  notice: ShiftPickerNotice[];
  /**
   * Farbe für die leere Zelle ("+"-Knopf): grün bei einem Dienstwunsch, rot
   * bei Vermeidung/"kein Dienst", sonst null. Der Planer sieht so schon vor
   * dem Öffnen, dass an dem Tag ein Wunsch vorliegt.
   */
  cellTone: 'wish' | 'avoid' | null;
}

/**
 * Tints the wished/avoided service and lifts it to the top (or drops it to the
 * bottom) of its group. The wishes of the day are also summarised as notice
 * lines, because a `no_service` wish has no service option to tint.
 *
 * A qualification conflict keeps its red tint: that warning is the reason the
 * service must not be picked, so it outranks the wish colour — the note still
 * names the wish.
 */
export function applyWishesToPickerGroups(
  groups: ShiftPickerGroup[],
  wishes: ReadonlyArray<StaffPlanWishLike> | null | undefined,
): StaffPlanWishPicker {
  const active = (wishes ?? []).filter((wish) => wish.status !== 'rejected');
  const decorations = new Map<string, PositionDecoration>();
  const notice: ShiftPickerNotice[] = [];

  for (const wish of active) {
    const position = wish.position ?? '';
    const decoration = decorationFor(wish);

    if (decoration && position) {
      const existing = decorations.get(position);
      // Der positive Wunsch gewinnt gegen eine Vermeidung.
      if (!existing || (existing.tone === 'avoid' && decoration.tone === 'wish')) {
        decorations.set(position, decoration);
      }
      notice.push({
        text: `${decoration.tone === 'wish' ? 'Wunsch' : 'Vermeidet'}: ${position}`,
        tone: decoration.tone,
      });
      continue;
    }

    if (wish.type === 'no_service') {
      notice.push({ text: 'Kein Dienst gewünscht', tone: 'avoid' });
    }
  }

  if (decorations.size === 0) {
    return { groups, notice, cellTone: cellToneOf(active) };
  }

  const decoratedGroups = groups.map((group) => {
    const options = group.options.map((option) => {
      const decoration = decorations.get(option.value);
      if (!decoration) return option;

      const toneClass = decoration.tone === 'wish' ? WISH_ITEM_CLASS : AVOID_ITEM_CLASS;
      return {
        ...option,
        // Konfliktfarbe bleibt erhalten (siehe Funktionskommentar).
        itemClassName: option.itemClassName ?? toneClass,
        itemNoteClassName: decoration.tone === 'wish' ? WISH_NOTE_CLASS : AVOID_NOTE_CLASS,
        note: option.note ? `${decoration.note} · ${option.note}` : decoration.note,
      };
    });

    // Stabile Sortierung: nur die Wunschstufe zählt.
    const sorted = options
      .map((option, index) => ({ option, index, rank: rankOf(option, decorations) }))
      .sort((left, right) => left.rank - right.rank || left.index - right.index)
      .map((item) => item.option);

    return { ...group, options: sorted };
  });

  return { groups: decoratedGroups, notice, cellTone: cellToneOf(active) };
}

/**
 * Ein Dienstwunsch ist für den Planer die handlungsleitende Information — er
 * gewinnt gegen eine gleichzeitige Vermeidung. Ohne Dienstwunsch färbt eine
 * Vermeidung oder "kein Dienst" die Zelle rot.
 */
function cellToneOf(wishes: ReadonlyArray<StaffPlanWishLike>): 'wish' | 'avoid' | null {
  if (wishes.some((wish) => wish.type === 'service')) return 'wish';
  if (wishes.some((wish) => wish.type === 'avoid_service' || wish.type === 'no_service')) return 'avoid';
  return null;
}
