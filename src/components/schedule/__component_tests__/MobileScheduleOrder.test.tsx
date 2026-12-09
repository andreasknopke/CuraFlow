/**
 * Mobile Tagesansicht → Reihenfolge der Blöcke.
 *
 * Die Panel-Konfiguration (`section_config` SystemSetting, gepflegt auf dem
 * Desktop unter Einstellungen → Abschnitte) muss auch auf dem Telefon die
 * Reihenfolge bestimmen; sonst wichen Handy und Desktop voneinander ab.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { Doctor, ShiftEntry, Workplace } from '@/types';

const sectionConfigMock = vi.hoisted(() => ({ order: [] as string[] }));

vi.mock('@/components/settings/SectionConfigDialog', () => ({
  useSectionConfig: () => ({
    config: null,
    getSectionName: (name: string) => name,
    getSectionOrder: () => sectionConfigMock.order,
  }),
}));

vi.mock('@/hooks/useScheduleColors', () => ({
  useScheduleColors: () => ({
    roleColor: () => null,
    workplaceColor: () => null,
    absenceColor: () => null,
    isLoading: false,
  }),
}));

vi.mock('@/hooks/useViewState', () => ({
  useViewStateBridge: () => undefined,
}));

import MobileScheduleView from '@/components/schedule/MobileScheduleView';

const DAY = '2026-07-06';

const makeDoctor = (overrides: Partial<Doctor> = {}): Doctor => ({
  id: 'doc-1',
  name: 'Dr. Anna Adler',
  initials: 'AA',
  role: 'Facharzt',
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 1,
  is_active: true,
  created_date: DAY,
  updated_date: DAY,
  ...overrides,
});

const makeWorkplace = (overrides: Partial<Workplace> = {}): Workplace => ({
  id: 'wp-na',
  name: 'Notaufnahme',
  category: 'Dienste',
  allows_multiple: false,
  timeslots_enabled: false,
  default_overlap_tolerance_minutes: 0,
  work_time_percentage: 100,
  affects_availability: true,
  min_staff: 1,
  optimal_staff: 1,
  consecutive_days_mode: 'allowed',
  order: 1,
  is_active: true,
  auto_off: false,
  created_date: DAY,
  updated_date: DAY,
  ...overrides,
});

const makeShift = (overrides: Partial<ShiftEntry> = {}): ShiftEntry => ({
  id: 'shift-1',
  doctor_id: 'doc-1',
  date: DAY,
  position: 'Notaufnahme',
  is_free_text: false,
  order: 0,
  created_date: DAY,
  updated_date: DAY,
  ...overrides,
});

const DOCTORS: Doctor[] = [makeDoctor()];

const WORKPLACES: Workplace[] = [makeWorkplace()];

const SHIFTS: ShiftEntry[] = [
  makeShift({ id: 'shift-dienst', position: 'Notaufnahme' }),
  makeShift({ id: 'shift-frei', position: 'Frei' }),
  makeShift({ id: 'shift-telefon', position: 'Telefon' }),
];

const renderMobileDay = (order: string[]): string[] => {
  sectionConfigMock.order = order;

  renderWithProviders(
    <MobileScheduleView
      currentDate={new Date(`${DAY}T12:00:00`)}
      setCurrentDate={() => undefined}
      shifts={SHIFTS}
      doctors={DOCTORS}
      workplaces={WORKPLACES}
      systemSettings={[]}
      isPublicHoliday={() => null}
      isSchoolHoliday={() => null}
    />,
    { withAuthProvider: false },
  );

  return screen
    .getAllByText(/^(Dienste|Abwesenheiten|Sonstiges)$/)
    .map((element) => element.textContent ?? '');
};

describe('MobileScheduleView section order', () => {
  beforeEach(() => {
    sectionConfigMock.order = [];
  });

  it('renders the blocks in the configured order', () => {
    expect(renderMobileDay(['Dienste', 'Abwesenheiten', 'Sonstiges']))
      .toEqual(['Dienste', 'Abwesenheiten', 'Sonstiges']);
  });

  it('follows a different configured order', () => {
    expect(renderMobileDay(['Abwesenheiten', 'Dienste', 'Sonstiges']))
      .toEqual(['Abwesenheiten', 'Dienste', 'Sonstiges']);
  });

  it('keeps unknown blocks before Sonstiges', () => {
    // „Dienste" fehlt in der Konfiguration (z. B. neu angelegte Kategorie).
    expect(renderMobileDay(['Abwesenheiten', 'Sonstiges']))
      .toEqual(['Abwesenheiten', 'Dienste', 'Sonstiges']);
  });
});
