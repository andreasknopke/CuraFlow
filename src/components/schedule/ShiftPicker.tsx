import { useState } from 'react';
import { Plus } from 'lucide-react';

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
}

export interface ShiftPickerGroup {
  label: string;
  options: ShiftPickerOption[];
}

interface ShiftPickerProps {
  groups: ShiftPickerGroup[];
  onSelect: (position: string) => void;
  disabled?: boolean;
  title?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  triggerClassName?: string;
  testId?: string;
}

/**
 * Compact "+" trigger that opens a searchable list of positions for one cell.
 *
 * The Mitarbeiterplan packs one column per day, so a full-width select would
 * not fit. The picker only *adds* — removing happens on the chip itself, which
 * keeps the cell at one row height.
 */
export default function ShiftPicker({
  groups,
  onSelect,
  disabled = false,
  title = 'Dienst eintragen',
  searchPlaceholder = 'Dienst oder Abwesenheit suchen...',
  emptyText = 'Kein Eintrag gefunden.',
  triggerClassName,
  testId,
}: ShiftPickerProps) {
  const [open, setOpen] = useState(false);

  const handleSelect = (value: string) => {
    setOpen(false);
    onSelect(value);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          title={title}
          aria-label={title}
          data-testid={testId}
          className={cn(
            'h-6 w-6 shrink-0 rounded border border-dashed border-slate-300 text-slate-400',
            'hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-40',
            triggerClassName,
          )}
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-0">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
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
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
