import { describe, it, expect } from 'vitest';
import { generateSuggestions } from '../autoFillEngine';
import type { Doctor, Workplace, WorkplaceTimeslot } from '@/types';

function doctor(id: string, name: string): Doctor {
  return {
    id, name, fte: 1.0, exclude_from_staffing_plan: false, order: 0, is_active: true,
    created_date: '2024-01-01T00:00:00', updated_date: '2024-01-01T00:00:00',
  } as Doctor;
}

function workplace(overrides: Partial<Workplace> = {}): Workplace {
  return {
    id: overrides.id ?? 'wp-1', name: overrides.name ?? 'CT',
    category: overrides.category ?? 'Dienste', color: null,
    active_days: overrides.active_days ?? [1, 2, 3, 4, 5], time: null,
    allows_multiple: true, timeslots_enabled: overrides.timeslots_enabled ?? false,
    default_overlap_tolerance_minutes: 0, work_time_percentage: 100,
    affects_availability: overrides.affects_availability ?? true,
    allows_rotation_concurrently: false,
    min_staff: overrides.min_staff ?? 1, optimal_staff: overrides.optimal_staff ?? 1,
    service_type: overrides.service_type ?? null, allows_absence_overlap: false,
    consecutive_days_mode: overrides.consecutive_days_mode ?? 'allowed',
    auto_off: false, order: overrides.order ?? 0, is_active: true,
    created_date: '2024-01-01T00:00:00', updated_date: '2024-01-01T00:00:00',
    ...overrides,
  } as Workplace;
}

const L3_QUAL = 'l3';

function qualFnsFor(l3Doctors: Set<string>) {
  return {
    isPublicHoliday: () => false,
    getDoctorQualIds: (id: string) => (l3Doctors.has(id) ? [L3_QUAL] : []),
    getWpRequiredQualIds: (wpId: string) => (wpId === 'wp-l3wt' || wpId === 'wp-l3we' ? [L3_QUAL] : []),
    getWpOptionalQualIds: () => [] as string[],
    getWpExcludedQualIds: () => [] as string[],
    getWpDiscouragedQualIds: () => [] as string[],
  };
}

function run(l3mode: 'forbidden' | 'allowed') {
  const docs = Array.from({ length: 10 }, (_, i) => doctor(`d${i}`, `Doc${i}`));
  // Only 4 of 10 doctors hold the L3 qualification (the scarce pool).
  const l3Doctors = new Set(['d0', 'd1', 'd2', 'd3']);
  const ts: WorkplaceTimeslot = { id: 'ts-r1', workplace_id: 'wp-r1', label: 'Tag', start_time: '08:00', end_time: '16:00', order: 0 } as WorkplaceTimeslot;
  const wps = [
    workplace({ id: 'wp-r1', name: 'R1', service_type: 1, min_staff: 4, optimal_staff: 6, timeslots_enabled: true }),
    workplace({ id: 'wp-ro', name: 'RO', service_type: 2, min_staff: 2, optimal_staff: 2 }),
    workplace({ id: 'wp-l3wt', name: 'L3-WT', service_type: 2, min_staff: 2, optimal_staff: 2, consecutive_days_mode: l3mode }),
    workplace({ id: 'wp-l3we', name: 'L3-WE', service_type: 2, min_staff: 2, optimal_staff: 2, active_days: [0, 6] }),
  ];
  const weekDays = [21, 22, 23].map((d) => new Date(2026, 8, d));
  const result = generateSuggestions({
    weekDays, doctors: docs, workplaces: wps, existingShifts: [], allShifts: [],
    trainingRotations: [], categoriesToFill: ['Dienste'], systemSettings: [],
    workplaceTimeslots: [ts], ...qualFnsFor(l3Doctors),
  });
  const out: Record<string, Record<string, number>> = {};
  for (const s of result) {
    out[s.date] ||= {};
    out[s.date][s.position] = (out[s.date][s.position] || 0) + 1;
  }
  return out;
}

describe('autoFill consecutive-forbidden services', () => {
  it('fills a consecutive-forbidden service to its minimum instead of over-filling another service', () => {
    const forbidden = run('forbidden');
    // Regression: R1 was topped up to its optimal (6), consuming the scarce
    // L3-qualified doctors and leaving L3-WT empty on the following day.
    // L3-WT must reach its min (2) on every weekday.
    for (const date of ['2026-09-21', '2026-09-22', '2026-09-23']) {
      expect(forbidden[date]?.['L3-WT']).toBe(2);
    }
  });
});
