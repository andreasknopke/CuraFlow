// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { format } from 'date-fns';
import TransferToSchedulerDialog from '../TransferToSchedulerDialog';
import type { Doctor, TrainingRotation, Workplace } from '@/types';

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

/**
 * Bug: transferring rotations to the scheduler produced double entries — the
 * same doctor booked twice for the same workplace on the same day. Overlapping
 * TrainingRotation rows (same doctor, same modality, overlapping dates) each
 * emitted an entry for the same (date, doctor, position) tuple. The preview
 * must collapse them into a single entry.
 */
describe('TransferToSchedulerDialog — no double-booking', () => {
  const today = format(new Date(), 'yyyy-MM-dd');

  const audit = { created_date: today, updated_date: today };

  const doctor: Doctor = {
    id: 'doc-1',
    name: 'Dr. Anna Adler',
    fte: 1.0,
    exclude_from_staffing_plan: false,
    order: 1,
    is_active: true,
    ...audit,
  };

  const rotationWorkplace: Workplace = {
    id: 'wp-rot',
    name: 'CT',
    category: 'Rotationen',
    active_days: [0, 1, 2, 3, 4, 5, 6],
    allows_multiple: true,
    timeslots_enabled: false,
    default_overlap_tolerance_minutes: 0,
    work_time_percentage: 100,
    affects_availability: false,
    min_staff: 0,
    optimal_staff: 0,
    consecutive_days_mode: 'allowed',
    order: 1,
    is_active: true,
    auto_off: false,
    ...audit,
  };

  const rotation = (id: string, start: string, end: string): TrainingRotation => ({
    id,
    doctor_id: 'doc-1',
    modality: 'CT',
    start_date: start,
    end_date: end,
    status: 'active',
    ...audit,
  });

  it('collapses two overlapping rotations of the same doctor into one entry', async () => {
    const user = (await import('@testing-library/user-event')).default;

    // Two rotations for the same doctor + modality both covering today.
    const rotations = [
      rotation('rot-1', today, today),
      rotation('rot-2', today, today),
    ];

    render(
      <TransferToSchedulerDialog
        open
        onOpenChange={() => {}}
        onTransfer={() => {}}
        rotations={rotations}
        doctors={[doctor]}
        workplaces={[rotationWorkplace]}
      />
    );

    await user.click(screen.getByTestId('training-transfer-preview'));

    // The preview must offer exactly one entry, not two.
    expect(await screen.findByTestId('training-transfer-confirm')).toHaveTextContent('1 Einträge übertragen');
  });
});
