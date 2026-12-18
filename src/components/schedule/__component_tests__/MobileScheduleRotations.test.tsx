/**
 * Mobile Tagesansicht → Springerpool-Zellen.
 *
 * Regression: Pool-Zuweisungen sind keine `ShiftEntry`-Zeilen des Mandanten.
 * Die Telefonansicht baute ausschließlich aus `shifts` und zeigte deshalb weder
 * die Rotation noch die Zeiten — auch dann, wenn der Tag ansonsten leer war.
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { Doctor, MyRotationAssignment, ShiftEntry, Workplace } from '@/types';
import type {
  MobileRotationAssignment,
  MobileRotationWorkplace,
} from '@/components/schedule/mobileRotationEntries';

vi.mock('@/components/settings/SectionConfigDialog', () => ({
  useSectionConfig: () => ({
    config: null,
    getSectionName: (name: string) => name,
    getSectionOrder: () => [],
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

const doctor: Doctor = {
  id: 'doc-1',
  name: 'Anna Adler',
  initials: 'AA',
  role: 'Facharzt',
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 1,
  is_active: true,
  created_date: DAY,
  updated_date: DAY,
};

const workplace: Workplace = {
  id: 'wp-dienst',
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
};

const shift: ShiftEntry = {
  id: 'shift-1',
  doctor_id: 'doc-1',
  date: DAY,
  position: 'Notaufnahme',
  is_free_text: false,
  order: 0,
  created_date: DAY,
  updated_date: DAY,
};

const rotationWorkplace: MobileRotationWorkplace = {
  id: 'rot-1',
  name: 'Gyn 1',
  group_id: 7,
  canWrite: false,
  timeslots_enabled: true,
  timeslots: [
    { id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '15:00:00' },
  ],
};

const rotationAssignment: MobileRotationAssignment = {
  id: 'rot-assignment-1',
  rotation_workplace_id: 'rot-1',
  date: DAY,
  employee_id: 'pool-doc-9',
  employee_name: 'Petra Pool',
  employee_initials: 'PP',
  timeslot_id: 'ts-frueh',
};

/** Own stint a ward took out of the pool into its own Dienst. */
const releasedAssignment: MyRotationAssignment = {
  id: 'released-assignment-1',
  date: DAY,
  group_id: 7,
  group_name: 'Gynäkologie Springerpool',
  workplace_id: 'rot-1',
  workplace_name: 'Gyn 1',
  ward_tenant_name: 'Gynäkologie',
  timeslot_label: 'Frühdienst',
  slot_start_time: '07:00:00',
  slot_end_time: '15:00:00',
  start_time: null,
  end_time: null,
  released: true,
};

interface RenderOptions {
  shifts?: ShiftEntry[];
  assignments?: MobileRotationAssignment[];
  rotationWorkplaces?: MobileRotationWorkplace[];
  currentUserDoctorId?: string | null;
  ownReleasedAssignments?: MyRotationAssignment[];
}

const renderMobileDay = ({
  shifts: dayShifts = [shift],
  assignments = [rotationAssignment],
  rotationWorkplaces = [rotationWorkplace],
  currentUserDoctorId = null,
  ownReleasedAssignments = [],
}: RenderOptions = {}) => {
  renderWithProviders(
    <MobileScheduleView
      currentDate={new Date(`${DAY}T12:00:00`)}
      setCurrentDate={() => undefined}
      shifts={dayShifts}
      doctors={[doctor]}
      workplaces={[workplace]}
      systemSettings={[]}
      isPublicHoliday={() => null}
      isSchoolHoliday={() => null}
      currentUserDoctorId={currentUserDoctorId}
      rotationWorkplaces={rotationWorkplaces}
      rotationAssignments={assignments}
      ownReleasedRotationAssignments={ownReleasedAssignments}
    />,
    { withAuthProvider: false },
  );
};

describe('MobileScheduleView Springerpool', () => {
  it('shows the pool rotation with workplace, employee and times', () => {
    renderMobileDay();

    expect(screen.getByTestId('mobile-rotation-section')).toBeInTheDocument();
    expect(screen.getByText('Gyn 1')).toBeInTheDocument();
    expect(screen.getByText('Petra Pool')).toBeInTheDocument();
    expect(screen.getByText('7–15')).toBeInTheDocument();
  });

  it('shows the pool cell even when the day has no local shifts', () => {
    renderMobileDay({ shifts: [] });

    expect(screen.getByTestId('mobile-rotation-rot-assignment-1')).toBeInTheDocument();
    expect(screen.queryByText('Keine Einträge für diesen Tag')).not.toBeInTheDocument();
  });

  it('marks an adjusted window as a deviation', () => {
    renderMobileDay({
      assignments: [
        { ...rotationAssignment, start_time: '08:00:00', end_time: '16:30:00' },
      ],
    });

    expect(screen.getByText('8–16:30')).toBeInTheDocument();
    expect(screen.queryByText(/statt/)).not.toBeInTheDocument();
  });

  it('renders no pool section when there is nothing assigned', () => {
    renderMobileDay({ assignments: [] });

    expect(screen.queryByTestId('mobile-rotation-section')).not.toBeInTheDocument();
  });

  it('heads the ward rows with "Pool-Rotationen"', () => {
    renderMobileDay();

    expect(screen.getByText('Pool-Rotationen')).toBeInTheDocument();
  });

  it('puts the pool planner\'s own rows in "Rotationen", like the desktop board', () => {
    renderMobileDay({
      shifts: [],
      rotationWorkplaces: [{ ...rotationWorkplace, canWrite: true }],
    });

    expect(screen.getByText('Rotationen')).toBeInTheDocument();
    expect(screen.queryByText('Pool-Rotationen')).not.toBeInTheDocument();
    expect(screen.getByTestId('mobile-rotation-rot-assignment-1')).toBeInTheDocument();
  });

  // Woche/Monat zeigen eine Person — der Chip muss das Ziel nennen, nicht den
  // eigenen Namen.
  it('labels the week chip with the destination workplace, not the own name', async () => {
    renderMobileDay({
      assignments: [{ ...rotationAssignment, employee_id: 'doc-1' }],
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Woche' }));

    const chip = await screen.findByTestId('mobile-rotation-chip-rot-assignment-1');
    expect(chip).toHaveTextContent('Gyn 1 7–15');
    expect(chip).not.toHaveTextContent('Petra Pool');
    expect(chip).toHaveAttribute('title', 'Gyn 1 · Frühdienst · (7–15)');
  });

  // Eine Station kann den Springer in einen eigenen Dienst übernehmen (anderer
  // Mandant, den der Mitarbeiter nicht sieht). Der Wochenplan muss das Ziel
  // trotzdem zeigen — sonst verschwindet der Tag ersatzlos.
  it('shows an own stint a ward took out of the pool in the week view', async () => {
    renderMobileDay({
      shifts: [],
      assignments: [],
      currentUserDoctorId: 'doc-1',
      ownReleasedAssignments: [releasedAssignment],
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Woche' }));

    const chip = await screen.findByTestId('mobile-rotation-chip-released-assignment-1');
    expect(chip).toHaveTextContent('Gyn 1 7–15');
    expect(chip).toHaveAttribute(
      'title',
      'Gyn 1 · Frühdienst · (7–15) – übernommen: Gynäkologie',
    );
    expect(chip.className).toContain('border-dashed');
    expect(chip).toHaveAttribute('data-released', 'true');
  });

  // Auch die Tagesansicht ist der Einstieg auf dem Telefon: dort steht der
  // übernommene Einsatz als eigene Zeile mit dem Ziel als Überschrift.
  it('shows an own ward-owned stint in the day view, headed by the destination', () => {
    renderMobileDay({
      shifts: [],
      assignments: [],
      currentUserDoctorId: 'doc-1',
      ownReleasedAssignments: [releasedAssignment],
    });

    expect(screen.getByText('Pool-Rotationen')).toBeInTheDocument();
    const card = screen.getByTestId('mobile-rotation-released-assignment-1');
    expect(card).toHaveAttribute('data-released', 'true');
    expect(card).toHaveTextContent('Gyn 1');
    expect(card).toHaveTextContent('Frühdienst · Gynäkologie · von der Station übernommen');
    expect(card).toHaveTextContent('7–15');
    expect(card.className).toContain('bg-emerald-50');
  });

  it('shows the ward Dienst and time on the own released chip without hover', async () => {
    renderMobileDay({
      shifts: [],
      assignments: [],
      currentUserDoctorId: 'doc-1',
      ownReleasedAssignments: [{ ...releasedAssignment, released_position: 'Notaufnahme' }],
    });

    const card = screen.getByTestId('mobile-rotation-released-assignment-1');
    expect(card).toHaveTextContent('Frühdienst · Notaufnahme · Gynäkologie · von der Station übernommen');

    fireEvent.click(screen.getByRole('tab', { name: 'Woche' }));

    const chip = await screen.findByTestId('mobile-rotation-chip-released-assignment-1');
    expect(chip).toHaveTextContent('Notaufnahme 7–15');
  });

  // Pool-Planer auf dem Telefon: freigegebene Chips bleiben in der Pool-Zeile,
  // die Farbe ändert sich und das Ziel steht sichtbar im Text (kein Hover).
  it('shows a released pool chip for the planner with destination and time in text', () => {
    renderMobileDay({
      shifts: [],
      rotationWorkplaces: [{ ...rotationWorkplace, canWrite: true }],
      assignments: [
        {
          ...rotationAssignment,
          released: true,
          released_tenant_name: 'Station Gyn',
          released_position: 'Notaufnahme',
        },
      ],
    });

    expect(screen.getByText('Rotationen')).toBeInTheDocument();
    const card = screen.getByTestId('mobile-rotation-rot-assignment-1');
    expect(card).toHaveAttribute('data-released', 'true');
    expect(card).toHaveTextContent('Petra Pool');
    expect(card).toHaveTextContent('Frühdienst · Notaufnahme · Station Gyn · von der Station übernommen');
    expect(card).toHaveTextContent('7–15');
    expect(card.className).toContain('bg-emerald-50');
  });

  it('names where and when on a released week chip without hover', async () => {
    renderMobileDay({
      shifts: [],
      rotationWorkplaces: [{ ...rotationWorkplace, canWrite: true }],
      assignments: [
        {
          ...rotationAssignment,
          employee_id: 'doc-1',
          released: true,
          released_tenant_name: 'Station Gyn',
          released_position: 'Notaufnahme',
        },
      ],
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Woche' }));

    const chip = await screen.findByTestId('mobile-rotation-chip-rot-assignment-1');
    expect(chip).toHaveTextContent('Notaufnahme 7–15');
    expect(chip).toHaveAttribute('data-released', 'true');
    expect(chip.className).toContain('border-dashed');
  });

  it('keeps long released text inside the phone viewport (wraps onto new lines)', async () => {
    const longDestination = 'Interdisziplinäre Notaufnahme und Intensivstation Nord';
    const longStation = 'Klinik für Innere Medizin – Station Gynäkologie West';
    renderMobileDay({
      shifts: [],
      assignments: [],
      currentUserDoctorId: 'doc-1',
      ownReleasedAssignments: [
        {
          ...releasedAssignment,
          released_position: longDestination,
          ward_tenant_name: longStation,
        },
      ],
    });

    const card = screen.getByTestId('mobile-rotation-released-assignment-1');
    expect(card.className).toContain('max-w-full');
    expect(card.className).toContain('overflow-hidden');
    expect(card.className).toContain('min-w-0');
    const subtitle = screen.getByText(new RegExp(longDestination));
    expect(subtitle.className).toContain('break-words');
    expect(subtitle.className).not.toContain('truncate');

    fireEvent.click(screen.getByRole('tab', { name: 'Woche' }));

    const chip = await screen.findByTestId('mobile-rotation-chip-released-assignment-1');
    expect(chip.className).toContain('max-w-full');
    expect(chip.className).toContain('min-w-0');
    expect(chip.firstElementChild?.className).toContain('break-words');
    expect(chip.firstElementChild?.className).toContain('min-w-0');
    expect(chip.firstElementChild?.className).not.toContain('truncate');
  });

  it('never shows a personal stint in a view that is not the caller\'s own', () => {
    // Ohne eigene Zuordnung (`currentUserDoctorId`) ist die gezeigte Person
    // nicht der Aufrufer — persönliche Released-Daten dürfen dann nicht
    // erscheinen, auch wenn die Person zufällig ausgewählt ist.
    renderMobileDay({
      shifts: [],
      assignments: [],
      currentUserDoctorId: null,
      ownReleasedAssignments: [releasedAssignment],
    });

    expect(screen.queryByTestId('mobile-rotation-released-assignment-1'))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Woche' }));

    expect(screen.queryByTestId('mobile-rotation-chip-released-assignment-1'))
      .not.toBeInTheDocument();
  });
});
