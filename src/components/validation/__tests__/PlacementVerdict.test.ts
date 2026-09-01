import { describe, expect, it } from 'vitest';
import { createShiftValidator } from '../ShiftValidation';

/**
 * Golden-verdict tests for the structured placement verdict.
 *
 * Each scenario pins the machine-readable verdict (violations + facets) for one
 * call-site path, so the derived `blockers`/`warnings` string views and the
 * `supervisorOverride`/`removableAbsence` facets can no longer silently drift.
 * These replace the old reliance on parsing German message text at the call sites.
 */

const DATE = '2026-05-19';

function baseOptions(overrides: Record<string, unknown> = {}) {
  return {
    doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, name: 'Dr. One' }] as any[],
    shifts: [] as any[],
    workplaces: [] as any[],
    wishes: [],
    systemSettings: [] as any[],
    staffingEntries: [],
    timeslots: [],
    qualificationMap: {} as Record<string, { id: string; name: string }>,
    getDoctorQualIds: () => [] as string[],
    wpQualsByWorkplace: {} as Record<string, any[]>,
    sharedShifts: [],
    ...overrides,
  };
}

describe('ShiftValidator golden verdict — qualification facet', () => {
  const wpQuals = {
    'workplace-1': [
      { qualification_id: 'q-required', is_mandatory: true, is_excluded: false },
    ],
  };
  const workplaces = [{ id: 'workplace-1', name: 'Station A', category: 'Stationen', multiple_occupancy: true }] as any[];

  it('surfaces a qualification blocker with no supervisor when no qualified colleague is present', () => {
    const validator = createShiftValidator(baseOptions({
      workplaces,
      wpQualsByWorkplace: wpQuals,
      qualificationMap: { 'q-required': { id: 'q-required', name: 'Notfall' } },
      // doctor-1 lacks the mandatory qualification
      getDoctorQualIds: () => [],
      systemSettings: [{ id: 's1', key: 'qualification_training_mode', value: 'false', created_date: '', updated_date: '' }],
    }));

    const result = validator.validate('doctor-1', DATE, 'Station A');

    expect(result.canProceed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ ruleId: 'qualification_requirements', severity: 'blocker' }),
    );
    expect(result.supervisorOverride).toBeUndefined();
    // derived string view still carries the human message
    expect(result.blockers.some((b: string) => b.includes('Fehlende Pflicht-Qualifikation'))).toBe(true);
  });

  it('names a qualified colleague as supervisorOverride when training mode is off but a qualified peer is assigned', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, name: 'Dr. One' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, name: 'Dr. Two' },
      ] as any[],
      shifts: [
        { id: 'shift-peer', doctor_id: 'doctor-2', date: DATE, position: 'Station A' },
      ] as any[],
      workplaces,
      wpQualsByWorkplace: wpQuals,
      qualificationMap: { 'q-required': { id: 'q-required', name: 'Notfall' } },
      // doctor-1 lacks the qualification, doctor-2 holds it
      getDoctorQualIds: (doctorId: string) => (doctorId === 'doctor-2' ? ['q-required'] : []),
      systemSettings: [{ id: 's1', key: 'qualification_training_mode', value: 'false', created_date: '', updated_date: '' }],
    }));

    const result = validator.validate('doctor-1', DATE, 'Station A');

    expect(result.canProceed).toBe(false);
    expect(result.supervisorOverride).toEqual({ supervisorDoctorId: 'doctor-2', supervisorName: 'Dr. Two' });
  });
});

describe('ShiftValidator golden verdict — removable absence facet', () => {
  it('surfaces the blocking "Nicht verfügbar" shift as removableAbsence', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any[],
      shifts: [
        { id: 'shift-unavail', doctor_id: 'doctor-1', date: DATE, position: 'Nicht verfügbar' },
      ] as any[],
      workplaces: [{ id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' }] as any[],
    }));

    const result = validator.validate('doctor-1', DATE, 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(false);
    expect(result.removableAbsence).toEqual({ shiftId: 'shift-unavail', position: 'Nicht verfügbar' });
  });

  it('omits removableAbsence when the block is not an unavailability', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any[],
      shifts: [
        { id: 'shift-frei', doctor_id: 'doctor-1', date: DATE, position: 'Frei' },
      ] as any[],
      workplaces: [{ id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' }] as any[],
    }));

    const result = validator.validate('doctor-1', DATE, 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(false);
    expect(result.removableAbsence).toBeUndefined();
  });
});

describe('ShiftValidator golden verdict — ruleId routing', () => {
  it('tags a cross-tenant rotation conflict with service_rotation_conflict', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' }] as any[],
      sharedShifts: [
        {
          employee_id: 'employee-1',
          date: DATE,
          workplace_name: 'Pool Hintergrund',
          workplace_category: 'Dienste',
          allows_rotation_concurrently: false,
          affects_availability: true,
        },
      ],
      workplaces: [{ id: 'workplace-1', name: 'CT Rotation', category: 'Rotationen', affects_availability: true }] as any[],
    }));

    const result = validator.validate('doctor-1', DATE, 'CT Rotation');

    expect(result.canProceed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ ruleId: 'service_rotation_conflict', severity: 'blocker' }),
    );
  });

  it('tags a vacation overshoot with vacation_overshoot as a warning', () => {
    // 30 distinct past weekdays already booked → entitlement exhausted.
    const pastWeekdays: string[] = [];
    const cursor = new Date('2026-01-05');
    while (pastWeekdays.length < 30) {
      const day = cursor.getDay();
      if (day !== 0 && day !== 6) pastWeekdays.push(cursor.toISOString().slice(0, 10));
      cursor.setDate(cursor.getDate() + 1);
    }
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, vacation_days: 30 }] as any[],
      shifts: pastWeekdays.map((date, i) => ({
        id: `s-${i}`,
        doctor_id: 'doctor-1',
        date,
        position: 'Urlaub',
        note: '[TISO:900] match',
      })) as any[],
    }));

    const result = validator.validate('doctor-1', '2026-02-16', 'Urlaub');

    expect(result.violations).toContainEqual(
      expect.objectContaining({ ruleId: 'vacation_overshoot', severity: 'warning' }),
    );
  });

  it('tags a relationship conflict with relationship_conflict as a warning', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1', name: 'Dr. Anna Müller' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, central_employee_id: 'employee-2', name: 'Dr. Max Schmidt' },
      ] as any[],
      shifts: [{ id: 'shift-1', doctor_id: 'doctor-2', date: '2026-06-22', position: 'Bereitschaftsdienst' }] as any[],
      workplaces: [{ id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' }] as any[],
      employeeRelationships: new Map([
        ['employee-1', ['employee-2']],
        ['employee-2', ['employee-1']],
      ]),
    }));

    const result = validator.validate('doctor-1', '2026-06-22', 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(true);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ ruleId: 'relationship_conflict', severity: 'warning' }),
    );
  });
});

describe('ShiftValidator golden verdict — absence overlap setting', () => {
  it('blocks an overlapping absence by default', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any[],
      shifts: [{ id: 'shift-1', doctor_id: 'doctor-1', date: DATE, position: 'Frei' }] as any[],
      workplaces: [{ id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' }] as any[],
    }));

    const result = validator.validate('doctor-1', DATE, 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ ruleId: 'absence_conflict', severity: 'blocker' }),
    );
  });

  it('allows the overlap when the workplace permits it', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any[],
      shifts: [{ id: 'shift-1', doctor_id: 'doctor-1', date: DATE, position: 'Frei' }] as any[],
      workplaces: [{ id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste', allows_absence_overlap: true }] as any[],
    }));

    const result = validator.validate('doctor-1', DATE, 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(true);
    expect(result.violations).toEqual([]);
  });
});

describe('ShiftValidator golden verdict — derived string views', () => {
  it('derives blockers/warnings from violations rather than authoring them separately', () => {
    const validator = createShiftValidator(baseOptions({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any[],
      shifts: [{ id: 'shift-1', doctor_id: 'doctor-1', date: DATE, position: 'Frei' }] as any[],
      workplaces: [{ id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' }] as any[],
    }));

    const result = validator.validate('doctor-1', DATE, 'Bereitschaftsdienst');

    expect(result.blockers).toEqual(
      result.violations.filter(v => v.severity === 'blocker').map(v => v.message),
    );
    expect(result.warnings).toEqual(
      result.violations.filter(v => v.severity === 'warning').map(v => v.message),
    );
  });
});
