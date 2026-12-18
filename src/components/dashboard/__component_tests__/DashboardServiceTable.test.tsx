/**
 * The merged Dienst list on the personal dashboard.
 *
 * A Springerpool stint must always show its window (or an explicit "Zeit offen"),
 * because that row is the only place an employee sees that he was moved into a
 * pool cell — and when he has to be there.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { DashboardServiceTable } from '@/components/dashboard/DashboardServiceTable';
import type { MyRotationAssignment } from '@/types';
import type { DashboardServiceRow } from '@/utils/dashboardServiceRows';

const rotation = (overrides: Partial<MyRotationAssignment> = {}): MyRotationAssignment => ({
  id: 'r1',
  date: '2026-12-15',
  group_id: 3,
  group_name: 'Gynäkologie Springerpool',
  workplace_id: 'w1',
  workplace_name: 'Gyn 1',
  ward_tenant_name: 'Station Gyn 1',
  timeslot_label: 'Frühdienst',
  slot_start_time: '07:00:00',
  slot_end_time: '15:00:00',
  start_time: null,
  end_time: null,
  released: false,
  ...overrides,
});

const rotationRow = (overrides: Partial<MyRotationAssignment> = {}): DashboardServiceRow => ({
  kind: 'rotation',
  key: `rotation-${overrides.id ?? 'r1'}`,
  date: overrides.date ?? '2026-12-15',
  assignment: rotation(overrides),
});

describe('DashboardServiceTable', () => {
  it('shows workplace, unit and slot window for a pool stint', () => {
    render(<DashboardServiceTable rows={[rotationRow()]} />);

    expect(screen.getByText('Gyn 1')).toBeInTheDocument();
    expect(screen.getByText('7–15')).toBeInTheDocument();
    expect(screen.getByText('Springerpool · Station Gyn 1')).toBeInTheDocument();
  });

  it('shows the adjusted window and flags the deviation from the slot', () => {
    render(<DashboardServiceTable rows={[rotationRow({ start_time: '08:00:00', end_time: '16:30:00' })]} />);

    expect(screen.getByText('8–16:30')).toBeInTheDocument();
    expect(screen.getByText('Springerpool · Station Gyn 1 · Gewünschtes Zeitfenster: 8–16:30')).toBeInTheDocument();
  });

  it('says so when neither a slot nor an override carries a window', () => {
    render(<DashboardServiceTable rows={[rotationRow({
      slot_start_time: null,
      slot_end_time: null,
      timeslot_label: null,
    })]} />);

    expect(screen.getByText('Zeit offen')).toBeInTheDocument();
  });

  it('marks a stint a ward took over', () => {
    render(<DashboardServiceTable rows={[rotationRow({ released: true })]} />);

    expect(screen.getByText('Übernommen · Station Gyn 1')).toBeInTheDocument();
  });

  it('falls back to the group name when the unit is not resolvable', () => {
    render(<DashboardServiceTable rows={[rotationRow({ ward_tenant_name: null })]} />);

    expect(screen.getByText('Springerpool · Gynäkologie Springerpool')).toBeInTheDocument();
  });

  it('keeps plain Dienst rows unchanged', () => {
    render(
      <DashboardServiceTable
        rows={[{ kind: 'shift', key: 'shift-s1', date: '2026-12-14', shift: { id: 's1', date: '2026-12-14', position: 'Dienst Vordergrund' } }]}
      />,
    );

    expect(screen.getByText('Dienst Vordergrund')).toBeInTheDocument();
    expect(screen.queryByText(/Springerpool/)).not.toBeInTheDocument();
  });
});
