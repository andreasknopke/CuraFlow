/**
 * CuraFlow — Auto-Frei replacement prompt, shared by every plan view
 *
 * The Wochenplan, the Dienstbesetzung and the Mitarbeiterplan write the same
 * `ShiftEntry` rows, so the "darf der belegte Folgetag ersetzt werden?" question
 * must be asked identically everywhere. This hook owns the whole asking side:
 * the tenant switch, the session opt-in, the pending prompt and its dialog props.
 *
 * A view wires three things:
 *  1. `decide(conflict)` before the write,
 *  2. `<AutoFreiReplaceDialog {...dialogProps} />`,
 *  3. nothing else — the answers never differ per view.
 *
 * @module schedule/useAutoFreiReplace
 */

import { useCallback, useRef, useState } from 'react';
import { format } from 'date-fns';

import type { SystemSetting } from '@/types';
import type { AutoFreiReplaceDialogProps } from './AutoFreiReplaceDialog';
import {
  AUTO_FREI_AUTO_REPLACE_SETTING_KEY,
  decideAutoFreiReplace,
  isAutoFreiAutoReplaceEnabled,
  readSessionAutoReplace,
  writeSessionAutoReplace,
  type AutoFreiReplaceAnswer,
  type AutoFreiReplaceDecision,
  type AutoFreiReplaceRequest,
} from './autoFreiReplace';

export interface UseAutoFreiReplaceOptions {
  /** Tenant settings; only `auto_frei_auto_replace` is read. */
  settings?: readonly SystemSetting[];
}

export interface UseAutoFreiReplaceResult {
  /** True when the next day may be replaced without asking. */
  autoReplace: boolean;
  /** Answers the question for one placement, asking if necessary. */
  decide: (conflict: AutoFreiReplaceRequest | null) => Promise<AutoFreiReplaceDecision>;
  /** Spread into `<AutoFreiReplaceDialog>`. */
  dialogProps: AutoFreiReplaceDialogProps;
}

export function useAutoFreiReplace({
  settings = [],
}: UseAutoFreiReplaceOptions = {}): UseAutoFreiReplaceResult {
  const [sessionAutoReplace, setSessionAutoReplace] = useState(readSessionAutoReplace);
  const [request, setRequest] = useState<AutoFreiReplaceRequest | null>(null);
  const pendingRef = useRef<((answer: AutoFreiReplaceAnswer) => void) | null>(null);

  const autoReplace = isAutoFreiAutoReplaceEnabled({
    settingValue: settings.find((setting) => setting.key === AUTO_FREI_AUTO_REPLACE_SETTING_KEY)?.value,
    sessionAutoReplace,
  });

  const ask = useCallback(
    (next: AutoFreiReplaceRequest) => new Promise<AutoFreiReplaceAnswer>((resolve) => {
      pendingRef.current = resolve;
      setRequest(next);
    }),
    [],
  );

  const decide = useCallback(
    (conflict: AutoFreiReplaceRequest | null) => decideAutoFreiReplace({ conflict, autoReplace, ask }),
    [ask, autoReplace],
  );

  const onAnswer = useCallback((answer: AutoFreiReplaceAnswer, rememberForSession: boolean) => {
    if (rememberForSession && answer === 'yes') {
      writeSessionAutoReplace(true);
      setSessionAutoReplace(true);
    }
    const resolve = pendingRef.current;
    pendingRef.current = null;
    setRequest(null);
    resolve?.(answer);
  }, []);

  return {
    autoReplace,
    decide,
    dialogProps: {
      open: request !== null,
      dateLabel: request ? format(new Date(`${request.date}T00:00:00`), 'dd.MM.') : '',
      existingPosition: request?.position ?? '',
      onAnswer,
    },
  };
}
