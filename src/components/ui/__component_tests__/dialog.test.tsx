// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/**
 * Ticket ce697176 — "Scrollen im Popup nicht möglich".
 *
 * The base DialogContent must stay scrollable when the dialog is taller than
 * the viewport: it needs a viewport-relative max-height and vertical overflow.
 * Per-dialog classNames must still override the defaults via tailwind-merge.
 */
describe('DialogContent — scrollable on small viewports', () => {
  it('applies max-height and vertical overflow so content stays reachable', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Test</DialogTitle>
          <DialogDescription>Description</DialogDescription>
        </DialogContent>
      </Dialog>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-h-[85dvh]');
    expect(dialog.className).toContain('overflow-y-auto');
  });

  it('lets a per-dialog className override the default max-height via tailwind-merge', () => {
    render(
      <Dialog open>
        <DialogContent className="max-h-[50vh]">
          <DialogTitle>Test</DialogTitle>
          <DialogDescription>Description</DialogDescription>
        </DialogContent>
      </Dialog>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-h-[50vh]');
    expect(dialog.className).not.toContain('max-h-[85dvh]');
  });

  it('keeps width/position classes intact', () => {
    render(
      <Dialog open>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>Test</DialogTitle>
        </DialogContent>
      </Dialog>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('translate-x-[-50%]');
    expect(dialog.className).toContain('translate-y-[-50%]');
    expect(dialog.className).toContain('sm:max-w-md');
  });
});
