import { useState, type ReactNode } from 'react';
import { Plus, StickyNote } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface ShiftPickerOption {
  value: string;
  label: string;
  /** Secondary line under the label (e.g. the full service name). */
  description?: string;
  /** Extra text used for search only. */
  keywords?: string;
  /** Extra classes for the item row, e.g. the absence colour. */
  itemClassName?: string;
  /** Warning line under the label, e.g. the missing qualification. */
  note?: string;
  /** Farbe der Hinweiszeile; ohne Angabe rot (Warnung). */
  itemNoteClassName?: string;
}

export interface ShiftPickerGroup {
  label: string;
  options: ShiftPickerOption[];
}

/**
 * Kurzhinweis über der Liste, z. B. der Wunsch des Tages. Die Liste selbst
 * bleibt unverändert durchsuchbar; der Hinweis erklärt nur, warum Einträge
 * farbig sind.
 */
export interface ShiftPickerNotice {
  text: string;
  /** `wish` = gewünscht (grün), `avoid` = zu vermeiden (rot), `neutral` = Info. */
  tone: 'wish' | 'avoid' | 'neutral';
}

/** Actions offered when the trigger is an existing entry instead of a `+`. */
export interface ShiftPickerEntryActions {
  /** Chosen position replaces this entry. */
  onReplace: (position: string) => void;
  /** Chosen position is added next to this entry. */
  onAdd: (position: string) => void;
  /** Removes this entry. */
  onRemove: () => void;
}

interface ShiftPickerProps {
  groups: ShiftPickerGroup[];
  /** Picks a position for an empty cell. Ignored when `entry` is set. */
  onSelect?: (position: string) => void;
  /** Turns the popover into change/add/remove for one existing entry. */
  entry?: ShiftPickerEntryActions;
  /** Element that opens the popover — defaults to the compact `+` button. */
  trigger?: ReactNode;
  disabled?: boolean;
  title?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  triggerClassName?: string;
  testId?: string;
  /** Hinweise über der Liste (Wünsche des Tages). */
  notice?: ShiftPickerNotice[];
  /**
   * Tönung des "+"-Knopfes, wenn für diesen Tag ein Wunsch vorliegt: grün für
   * einen Dienstwunsch, rot für Vermeidung/"kein Dienst".
   */
  triggerTone?: 'wish' | 'avoid' | null;
  /**
   * Adds a „Vermerk“ action below the list. Used by the Mitarbeiterplan for an
   * empty cell: the typed text is planner information, not a Dienst.
   */
  onEditNote?: () => void;
  /** Label of the note action; defaults to „Vermerk hinzufügen…“. */
  noteActionLabel?: string;
}

/** Tönung des "+"-Knopfes; die späteren Klassen überschreiben via twMerge. */
const TRIGGER_TONE_CLASSES: Record<'wish' | 'avoid', string> = {
  wish: 'border-emerald-400 bg-emerald-50 text-emerald-600 hover:border-emerald-500 hover:text-emerald-700',
  avoid: 'border-rose-400 bg-rose-50 text-rose-600 hover:border-rose-500 hover:text-rose-700',
};

const TRIGGER_TONE_TITLE: Record<'wish' | 'avoid', string> = {
  wish: 'Dienstwunsch vorhanden',
  avoid: 'Vermeidungswunsch bzw. kein Dienst gewünscht',
};

/**
 * Searchable list of positions for one Mitarbeiterplan cell.
 *
 * The Mitarbeiterplan packs one column per day, so a full-width select would
 * not fit. An empty cell gets the compact `+` trigger; a cell that already
 * holds entries has no room for it, so the chip itself opens the popover and
 * offers "Ändern" (replace) or "Ergänzen" (add a second position), plus
 * "Entfernen".
 */
export default function ShiftPicker({
  groups,
  onSelect,
  entry,
  trigger,
  disabled = false,
  title = 'Dienst eintragen',
  searchPlaceholder = 'Dienst oder Abwesenheit suchen...',
  emptyText = 'Kein Eintrag gefunden.',
  triggerClassName,
  testId,
  notice = [],
  triggerTone = null,
  onEditNote,
  noteActionLabel = 'Vermerk hinzufügen…',
}: ShiftPickerProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'change' | 'add'>('change');

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    // Editing starts on "ändern" — that is the common case.
    if (next) setMode('change');
  };

  const handleSelect = (value: string) => {
    setOpen(false);
    if (!entry) {
      onSelect?.(value);
      return;
    }
    if (mode === 'add') entry.onAdd(value);
    else entry.onReplace(value);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            title={triggerTone ? `${title} — ${TRIGGER_TONE_TITLE[triggerTone]}` : title}
            aria-label={triggerTone ? `${title} — ${TRIGGER_TONE_TITLE[triggerTone]}` : title}
            data-testid={testId}
            className={cn(
              'h-6 w-6 shrink-0 rounded border border-dashed border-slate-300 text-slate-400',
              'hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-40',
              triggerClassName,
              triggerTone ? TRIGGER_TONE_CLASSES[triggerTone] : null,
            )}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-0" data-testid={testId ? `${testId}-popover` : undefined}>
        {entry && (
          <div className="flex items-center gap-1 border-b border-slate-200 p-1">
            <div className="flex items-center gap-0.5" role="group" aria-label="Eintrag bearbeiten">
              <Button
                type="button"
                size="sm"
                variant={mode === 'change' ? 'secondary' : 'ghost'}
                aria-pressed={mode === 'change'}
                onClick={() => { setMode('change'); }}
                className="h-6 px-1.5 text-[11px]"
              >
                Ändern
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'add' ? 'secondary' : 'ghost'}
                aria-pressed={mode === 'add'}
                onClick={() => { setMode('add'); }}
                className="h-6 px-1.5 text-[11px]"
              >
                Ergänzen
              </Button>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => { setOpen(false); entry.onRemove(); }}
              className="ml-auto h-6 px-1.5 text-[11px] text-red-600 hover:text-red-700"
            >
              Entfernen
            </Button>
          </div>
        )}
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          {notice.length > 0 && (
            <div
              className="space-y-0.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5"
              data-testid={testId ? `${testId}-notice` : undefined}
            >
              {notice.map((entry) => (
                <div
                  key={`${entry.tone}:${entry.text}`}
                  className={`truncate text-[11px] font-medium ${
                    entry.tone === 'wish'
                      ? 'text-emerald-700'
                      : entry.tone === 'avoid'
                        ? 'text-rose-700'
                        : 'text-slate-600'
                  }`}
                >
                  {entry.text}
                </div>
              ))}
            </div>
          )}
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.label} heading={group.label}>
                {group.options.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.description ?? ''} ${option.keywords ?? ''}`}
                    onSelect={() => { handleSelect(option.value); }}
                    className={option.itemClassName}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{option.label}</span>
                      {option.description && (
                        <span className="truncate text-xs text-slate-500">{option.description}</span>
                      )}
                      {option.note && (
                        <span className={`truncate text-xs ${option.itemNoteClassName ?? 'text-red-600'}`}>
                          {option.note}
                        </span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
        {onEditNote && !entry && (
          <div className="border-t border-slate-200 p-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 w-full justify-start gap-2 px-2 text-xs text-slate-600"
              onClick={() => { setOpen(false); onEditNote(); }}
              data-testid={testId ? `${testId}-note` : undefined}
            >
              <StickyNote className="h-3.5 w-3.5" />
              {noteActionLabel}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
