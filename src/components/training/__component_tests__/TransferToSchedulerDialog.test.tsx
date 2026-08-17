// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import TransferToSchedulerDialog from '../TransferToSchedulerDialog';

/**
 * Ticket ce697176 — "Scrollen im Popup nicht möglich".
 *
 * The dialog body must live in a scrollable flex container (flex-1 + min-h-0 +
 * overflow-y-auto) so the form stays reachable on small viewports, while the
 * header/footer remain fixed. This dialog sets overflow-hidden on DialogContent
 * itself (it manages its own scroll structure), so it cannot rely on the base
 * DialogContent defaults.
 */
describe('TransferToSchedulerDialog — scrollable content (ce697176)', () => {
  it('keeps the constrained flex layout on DialogContent', () => {
    render(
      <TransferToSchedulerDialog open onOpenChange={() => {}} onTransfer={() => {}} />
    );

    const dialog = screen.getByTestId('training-transfer-dialog');
    expect(dialog.className).toContain('max-h-[90vh]');
    expect(dialog.className).toContain('overflow-hidden');
    expect(dialog.className).toContain('flex');
  });

  it('renders the form body in a scrollable flex-1 container', () => {
    render(
      <TransferToSchedulerDialog open onOpenChange={() => {}} onTransfer={() => {}} />
    );

    const dialog = screen.getByTestId('training-transfer-dialog');
    const scrollBody = Array.from(dialog.querySelectorAll('div')).find(
      (el) =>
        typeof el.className === 'string' &&
        el.className.includes('flex-1') &&
        el.className.includes('min-h-0') &&
        el.className.includes('overflow-y-auto')
    );
    expect(scrollBody).toBeDefined();
  });

  it('renders the preview body in a scrollable flex-1 container', async () => {
    const user = (await import('@testing-library/user-event')).default;
    render(
      <TransferToSchedulerDialog open onOpenChange={() => {}} onTransfer={() => {}} />
    );

    // Switch to the preview step; with empty rotations the preview is empty,
    // but the body container must still be scrollable.
    await user.click(screen.getByTestId('training-transfer-preview'));

    const dialog = screen.getByTestId('training-transfer-dialog');
    const scrollBodies = Array.from(dialog.querySelectorAll('div')).filter(
      (el) =>
        typeof el.className === 'string' &&
        el.className.includes('flex-1') &&
        el.className.includes('min-h-0') &&
        el.className.includes('overflow-y-auto')
    );
    expect(scrollBodies.length).toBeGreaterThan(0);
  });
});
