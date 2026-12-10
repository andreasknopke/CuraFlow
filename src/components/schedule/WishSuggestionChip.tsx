/**
 * CuraFlow — Vorschlags-Chip für offene Dienstwünsche
 *
 * Erscheint in Wochenplan, Dienstbesetzung und Mitarbeiterplan an der Stelle,
 * an der der Wunsch landen würde. Bewusst gestrichelt und ohne Dienstfarbe:
 * der Chip ist keine Zuweisung, sondern ein Vorschlag. Ein Klick läuft durch
 * dieselbe Zuordnungs-Pipeline wie jede andere Zuweisung (Validierung, Override-
 * Dialog, Zeitfenster, Auto-Frei) — deshalb gibt es hier keine eigene Rückfrage.
 *
 * @module components/schedule/WishSuggestionChip
 */

import type { MouseEvent } from 'react';
import { Sparkles } from 'lucide-react';

export interface WishSuggestionChipProps {
  /** Person (Wochenplan/Dienstbesetzung) oder Dienst (Mitarbeiterplan). */
  label: string;
  /** Hover-Text mit Status, Zeitfenster und Begründung. */
  title: string;
  /** Ohne Handler bleibt der Chip ein reiner Hinweis (Lesemodus). */
  onClick?: () => void;
  testId?: string;
  /** Schmale Zellen (Monatsansicht). */
  compact?: boolean;
}

const BASE_CLASS = 'inline-flex max-w-full items-center gap-1 rounded border border-dashed '
  + 'border-indigo-400 bg-indigo-50/70 text-indigo-900 '
  + 'dark:border-indigo-400/40 dark:bg-indigo-400/10 dark:text-indigo-100';

export default function WishSuggestionChip({
  label,
  title,
  onClick,
  testId,
  compact = false,
}: WishSuggestionChipProps) {
  const className = `${BASE_CLASS} ${compact ? 'px-1 py-0 text-[10px]' : 'px-1.5 py-0.5 text-xs'}`;
  const content = (
    <>
      <Sparkles className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
      <span className="truncate">{label}</span>
    </>
  );

  if (!onClick) {
    return (
      <span className={`${className} opacity-80`} title={title} data-testid={testId}>
        {content}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        // Ein Vorschlag sitzt in derselben Zelle wie der Picker: der Klick darf
        // die Zelle nicht zusätzlich öffnen oder einen Drag starten.
        event.stopPropagation();
        onClick();
      }}
      title={title}
      data-testid={testId}
      className={`${className} hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
    >
      {content}
    </button>
  );
}
