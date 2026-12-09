/**
 * CuraFlow — Ctrl+Z for the plan views
 *
 * One shortcut implementation for Wochenplan, Dienstbesetzung and
 * Mitarbeiterplan: they all undo the last shift write, so they all bind the same
 * keys. Typing into a field must never be intercepted.
 *
 * @module schedule/useUndoShortcut
 */

import { useEffect } from 'react';

export function useUndoShortcut(undo: () => void): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return;
      }
      event.preventDefault();
      undo();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => { window.removeEventListener('keydown', handleKeyDown); };
  }, [undo]);
}
