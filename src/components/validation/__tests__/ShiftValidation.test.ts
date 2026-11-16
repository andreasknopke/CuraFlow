import { describe, expect, it } from 'vitest';
import { createShiftValidator } from '../ShiftValidation';

function createValidator(workplaces: any[] = []) {
  return createShiftValidator({
    doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
    shifts: [
      {
        id: 'shift-1',
        doctor_id: 'doctor-1',
        date: '2026-05-19',
        position: 'Frei',
      },
    ] as any,
    workplaces: workplaces as any,
    wishes: [],
    systemSettings: [],
    staffingEntries: [],
    timeslots: [],
    qualificationMap: {},
    getDoctorQualIds: () => [],
    wpQualsByWorkplace: {},
  });
}

describe('ShiftValidator absence overlap setting', () => {
  it('blocks overlapping absence and duty by default', () => {
    const validator = createValidator([
      { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
    ]);

    const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Mitarbeiter ist bereits als "Frei" eingetragen (blockiert).');
  });

  it('blocks an assignment when the doctor is marked "Nicht verfügbar" (treated like Frei by default)', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts: [
        {
          id: 'shift-2',
          doctor_id: 'doctor-1',
          date: '2026-05-19',
          position: 'Nicht verfügbar',
        },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Mitarbeiter ist bereits als "Nicht verfügbar" eingetragen (blockiert).');
  });

  it('inherits the blocking default for stored absence rules that lack the "Nicht verfügbar" key', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts: [
        {
          id: 'shift-3',
          doctor_id: 'doctor-1',
          date: '2026-05-19',
          position: 'Nicht verfügbar',
        },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
      wishes: [],
      systemSettings: [
        // Legacy setting without the "Nicht verfügbar" key
        { id: 's1', key: 'absence_blocking_rules', value: '{"Urlaub":true,"Krank":true,"Frei":true,"Dienstreise":false}', created_date: '2026-01-01', updated_date: '2026-01-01' },
      ],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Mitarbeiter ist bereits als "Nicht verfügbar" eingetragen (blockiert).');
  });

  it('allows overlapping absence and duty when the workplace setting is enabled', () => {
    const validator = createValidator([
      { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste', allows_absence_overlap: true },
    ]);

    const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');

    expect(result.canProceed).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('blocks a tenant rotation when an exclusive cross-tenant service already exists for the linked employee', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' }] as any,
      shifts: [],
      sharedShifts: [
        {
          employee_id: 'employee-1',
          date: '2026-05-19',
          workplace_name: 'Pool Hintergrund',
          workplace_category: 'Dienste',
          allows_rotation_concurrently: false,
          affects_availability: true,
        },
      ],
      workplaces: [
        { id: 'workplace-1', name: 'CT Rotation', category: 'Rotationen', affects_availability: true },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    const result = validator.validate('doctor-1', '2026-05-19', 'CT Rotation');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Konflikt: "Pool Hintergrund" blockiert Rotation.');
  });

  it('blocks an availability-affecting non-service area when an exclusive cross-tenant service already exists for the linked employee', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' }] as any,
      shifts: [],
      sharedShifts: [
        {
          employee_id: 'employee-1',
          date: '2026-05-19',
          workplace_name: 'Pool Hintergrund',
          workplace_category: 'Dienste',
          allows_rotation_concurrently: false,
          affects_availability: true,
        },
      ],
      workplaces: [
        { id: 'workplace-1', name: 'CT Spezialbereich', category: 'Spezialbereiche', affects_availability: true },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    const result = validator.validate('doctor-1', '2026-05-19', 'CT Spezialbereich');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Konflikt: "Pool Hintergrund" blockiert diesen Bereich.');
  });

  it('does not block a Demo/Konsil area against an exclusive cross-tenant service', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' }] as any,
      shifts: [],
      sharedShifts: [
        {
          employee_id: 'employee-1',
          date: '2026-05-19',
          workplace_name: 'Pool Hintergrund',
          workplace_category: 'Dienste',
          allows_rotation_concurrently: false,
          affects_availability: true,
        },
      ],
      workplaces: [
        { id: 'workplace-1', name: 'Kardio-Demo', category: 'Demonstrationen & Konsile', affects_availability: true },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    const result = validator.validate('doctor-1', '2026-05-19', 'Kardio-Demo');

    expect(result.blockers).toEqual([]);
  });
});

/**
 * Vacation-overshoot rule: when a user plans an "Urlaub" shift that
 * would push the employee past their annual entitlement, the validator
 * must emit a warning. The actual save must still go through (warning,
 * not blocker) — managers explicitly asked for the "Warnsymbol wie bei
 * anderen Regelüberschreitungen" UX.
 */
describe('ShiftValidator vacation overshoot', () => {
  function build(overrides: any = {}) {
    return createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1, vacation_days: 30 }] as any,
      shifts: [],
      workplaces: [],
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      ...overrides,
    });
  }

  // Build N consecutive past weekdays in 2026 (Mon–Fri only).
  function buildPastWeekdays(start: any, count: any) {
    const dates: string[] = [];
    const cursor = new Date(start);
    while (dates.length < count) {
      const day = cursor.getDay();
      if (day !== 0 && day !== 6) {
        dates.push(cursor.toISOString().slice(0, 10));
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
  }

  it('does NOT warn when remaining Urlaub is within the annual entitlement', () => {
    const validator = build({
      shifts: [
        { id: 's-1', doctor_id: 'doctor-1', date: '2026-05-19', position: 'Urlaub' },
      ],
    });
    const result = validator.validate('doctor-1', '2026-05-20', 'Urlaub');
    expect(result.warnings.find((w: string) => w.startsWith('Urlaubskontingent'))).toBeUndefined();
    expect(result.canProceed).toBe(true);
  });

  it('warns when the new Urlaub would push the employee past the entitlement', () => {
    // 30 past weekdays already booked → entitlement exhausted. The next
    // workday (which the user is about to insert) must trigger the warning.
    const shifts = buildPastWeekdays(new Date('2026-01-05'), 30).map((date, i) => ({
      id: `s-${i}`,
      doctor_id: 'doctor-1',
      date,
      position: 'Urlaub',
      note: '[TISO:900] match',
    }));
    const validator = build({ shifts });
    // 2026-02-16 is a Monday — well within the year of the past dates.
    const result = validator.validate('doctor-1', '2026-02-16', 'Urlaub');
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Urlaubskontingent überschritten: 1 Tag über dem Jahresanspruch \(30 Tage\)\.$/),
      ])
    );
    // Warning, not blocker — the user can still proceed.
    expect(result.canProceed).toBe(true);
    expect(result.blockers).toEqual([]);
  });

  it('does NOT warn for non-Urlaub positions even when other Urlaub is overbooked', () => {
    const shifts = buildPastWeekdays(new Date('2026-01-05'), 35).map((date, i) => ({
      id: `s-${i}`,
      doctor_id: 'doctor-1',
      date,
      position: 'Urlaub',
    }));
    const validator = build({ shifts });
    const result = validator.validate('doctor-1', '2026-05-20', 'Krank');
    expect(result.warnings.find((w: string) => w.startsWith('Urlaubskontingent'))).toBeUndefined();
  });

  it('uses singular "Tag" for a 1-day overshoot', () => {
    // 30 past weekdays + candidate 2026-05-21 = 31, entitlement 30 → 1 over.
    const past = buildPastWeekdays(new Date('2026-01-05'), 30);
    const shifts = past.map((date, i) => ({
      id: `s-${i}`,
      doctor_id: 'doctor-1',
      date,
      position: 'Urlaub',
      note: '[TISO:900] match',
    }));
    const validator = build({ shifts });
    // 2026-05-21 is a Thursday
    const result = validator.validate('doctor-1', '2026-05-21', 'Urlaub');
    const warning = result.warnings.find((w: string) => w.startsWith('Urlaubskontingent'));
    expect(warning).toBeDefined();
    expect(warning).toMatch(/1 Tag über/);
  });

  it('does not double-count the candidate date when updating an existing shift', () => {
    // 29 past weekdays + 1 future Wednesday (the one we're "editing").
    // 29 + 1 (candidate) = 30 = entitlement → no overshoot when excludeShiftId works.
    const past = buildPastWeekdays(new Date('2026-01-05'), 29);
    const shifts = [
      ...past.map((date, i) => ({ id: `s-${i}`, doctor_id: 'doctor-1', date, position: 'Urlaub', note: '[TISO:900] match' })),
      { id: 's-edit', doctor_id: 'doctor-1', date: '2026-05-20', position: 'Urlaub', note: '[TISO:900] match' },
    ];
    const validator = build({ shifts });
    // Re-validate the SAME shift (exclude its own id) → no overshoot yet.
    const result = validator.validate('doctor-1', '2026-05-20', 'Urlaub', {
      excludeShiftId: 's-edit',
    });
    expect(result.warnings.find((w: string) => w.startsWith('Urlaubskontingent'))).toBeUndefined();
  });
});

describe('ShiftValidator employee relationship conflicts', () => {
  it('does not warn when no relationships are configured', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, central_employee_id: 'employee-2' },
        { id: 'doctor-3', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-4', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-5', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        { id: 'shift-1', doctor_id: 'doctor-2', date: '2026-06-22', position: 'Bereitschaftsdienst' },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      sharedShifts: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      employeeRelationships: new Map(),
    });

    const result = validator.validate('doctor-1', '2026-06-22', 'Bereitschaftsdienst');
    expect(result.canProceed).toBe(true);
    // Keine Dienstkonflikt-Warnung bei leerer Relationships-Map
    expect(result.warnings.filter((w: string) => w.includes('Dienstkonflikt'))).toEqual([]);
  });

  it('warns when a related employee with shift_conflict is already assigned a real shift on the same day', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1', name: 'Dr. Anna Müller' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, central_employee_id: 'employee-2', name: 'Dr. Max Schmidt' },
        { id: 'doctor-3', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-4', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-5', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        { id: 'shift-1', doctor_id: 'doctor-2', date: '2026-06-22', position: 'Bereitschaftsdienst' },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      sharedShifts: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      // Bidirektionale Beziehung zwischen employee-1 und employee-2 mit shift_conflict
      employeeRelationships: new Map([
        ['employee-1', ['employee-2']],
        ['employee-2', ['employee-1']],
      ]),
    });

    const result = validator.validate('doctor-1', '2026-06-22', 'Bereitschaftsdienst');
    expect(result.canProceed).toBe(true);
    const conflictWarnings = result.warnings.filter((w: string) => w.includes('Dienstkonflikt'));
    expect(conflictWarnings.length).toBeGreaterThan(0);
    expect(conflictWarnings[0]).toContain('Dr. Max Schmidt');
  });

  it('does not warn for absence positions (Frei, Urlaub, Krank)', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, central_employee_id: 'employee-2' },
        { id: 'doctor-3', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-4', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-5', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        { id: 'shift-1', doctor_id: 'doctor-2', date: '2026-06-22', position: 'Bereitschaftsdienst' },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      sharedShifts: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      employeeRelationships: new Map([
        ['employee-1', ['employee-2']],
        ['employee-2', ['employee-1']],
      ]),
    });

    // Frei sollte keine Dienstkonflikt-Warnung auslösen
    const result = validator.validate('doctor-1', '2026-06-22', 'Frei');
    expect(result.canProceed).toBe(true);
    // Es sollte keine Warnung wegen Dienstkonflikt geben (nur ggf. Mindestbesetzung, aber das ist ein anderes Feature)
    expect(result.warnings.filter((w: string) => w.includes('Dienstkonflikt'))).toEqual([]);
  });

  it('does not warn for routine categories (Rotationen)', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, central_employee_id: 'employee-2' },
        { id: 'doctor-3', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-4', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-5', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        { id: 'shift-1', doctor_id: 'doctor-2', date: '2026-06-22', position: 'CT Rotation' },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'CT Rotation', category: 'Rotationen' },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      sharedShifts: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      employeeRelationships: new Map([
        ['employee-1', ['employee-2']],
        ['employee-2', ['employee-1']],
      ]),
    });

    const result = validator.validate('doctor-1', '2026-06-22', 'CT Rotation');
    expect(result.canProceed).toBe(true);
    // Keine Dienstkonflikt-Warnung für Rotationen
    expect(result.warnings.filter((w: string) => w.includes('Dienstkonflikt'))).toEqual([]);
  });

  it('warns only when both employees are assigned to real shifts on the same day', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doctor-1', role: 'Facharzt', fte: 1, central_employee_id: 'employee-1', name: 'Dr. Anna Müller' },
        { id: 'doctor-2', role: 'Facharzt', fte: 1, central_employee_id: 'employee-2', name: 'Dr. Max Schmidt' },
        { id: 'doctor-3', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-4', role: 'Assistenzarzt', fte: 1 },
        { id: 'doctor-5', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        { id: 'shift-1', doctor_id: 'doctor-2', date: '2026-06-23', position: 'Bereitschaftsdienst' },
      ] as any,
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      sharedShifts: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      employeeRelationships: new Map([
        ['employee-1', ['employee-2']],
        ['employee-2', ['employee-1']],
      ]),
    });

    // doctor-2 ist am 2026-06-23, nicht am 2026-06-22 -> keine Warnung
    const result = validator.validate('doctor-1', '2026-06-22', 'Bereitschaftsdienst');
    expect(result.canProceed).toBe(true);
    // Keine Dienstkonflikt-Warnung, da doctor-2 nicht am gleichen Tag eingeteilt ist
    expect(result.warnings.filter((w: string) => w.includes('Dienstkonflikt'))).toEqual([]);
  });
});

/**
 * Auto-Frei regression (2026-08): shouldCreateAutoFrei received the holiday
 * check as a FUNCTION (from useHolidays), but wrapped it in `() => …` before
 * passing it to getAutoFreiDate. getAutoFreiDate then resolved the callback
 * to a function (truthy) and treated EVERY day as a holiday — auto-frei was
 * silently disabled in the scheduler. The callback must be passed through
 * unchanged.
 */
describe('ShiftValidator shouldCreateAutoFrei', () => {
  function build(overrides: any = {}) {
    return createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts: [],
      workplaces: [],
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      ...overrides,
    });
  }

  it('returns the next workday when the workplace has auto_off and the holiday callback returns false', () => {
    const validator = build({
      workplaces: [
        { id: 'workplace-1', name: 'Dienst Vordergrund', category: 'Dienste', auto_off: true },
      ] as any,
    });

    // 2026-05-19 = Dienstag → Folgetag 2026-05-20 = Mittwoch (Werktag).
    // Regression: with `() => isPublicHoliday` wrapping, this returned null.
    const result = validator.shouldCreateAutoFrei('Dienst Vordergrund', '2026-05-19', () => false);
    expect(result).toBe('2026-05-20');
  });

  it('accepts a PublicHolidayResult-style callback that returns null for workdays', () => {
    const validator = build({
      workplaces: [
        { id: 'workplace-1', name: 'Dienst Vordergrund', category: 'Dienste', auto_off: true },
      ] as any,
    });

    // Mirrors useHolidays: (date) => { name, date } | null.
    const isHoliday = (date: Date) => {
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      return iso === '2026-05-20' ? { name: 'Test-Feiertag', date: iso } : null;
    };
    expect(validator.shouldCreateAutoFrei('Dienst Vordergrund', '2026-05-19', isHoliday)).toBeNull();
    expect(validator.shouldCreateAutoFrei('Dienst Vordergrund', '2026-05-21', isHoliday)).toBe('2026-05-22');
  });

  it('returns null when the next day is a weekend', () => {
    const validator = build({
      workplaces: [
        { id: 'workplace-1', name: 'Dienst Vordergrund', category: 'Dienste', auto_off: true },
      ] as any,
    });

    // 2026-05-22 = Freitag → Folgetag 2026-05-23 = Samstag.
    expect(validator.shouldCreateAutoFrei('Dienst Vordergrund', '2026-05-22', () => false)).toBeNull();
  });

  it('returns null when the workplace has no auto_off flag', () => {
    const validator = build({
      workplaces: [
        { id: 'workplace-1', name: 'Bereitschaftsdienst', category: 'Dienste' },
      ] as any,
    });

    expect(validator.shouldCreateAutoFrei('Bereitschaftsdienst', '2026-05-19', () => false)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Qualification rule (person-specific, incl. multiple occupancy)
// ---------------------------------------------------------------------------

/**
 * Workplace "CT" requires "Radiologie" (is_mandatory=true).
 * doc-qualified holds "Radiologie", doc-unqualified does not.
 * doc-qualified is already assigned to CT on the validated day.
 */
function createQualificationValidator() {
  return createShiftValidator({
    doctors: [
      { id: 'doc-qualified', role: 'Facharzt', fte: 1 },
      { id: 'doc-unqualified', role: 'Assistenzarzt', fte: 1 },
    ] as any,
    shifts: [
      {
        id: 'shift-qualified',
        doctor_id: 'doc-qualified',
        date: '2026-05-19',
        position: 'CT',
      },
    ] as any,
    workplaces: [
      { id: 'wp-ct', name: 'CT', category: 'Dienste', allows_multiple: true, min_staff: 1, optimal_staff: 2 },
    ] as any,
    wishes: [],
    systemSettings: [],
    staffingEntries: [],
    timeslots: [],
    qualificationMap: { 'qual-rad': { id: 'qual-rad', name: 'Radiologie' } },
    getDoctorQualIds: (id: string) => (id === 'doc-qualified' ? ['qual-rad'] : []),
    wpQualsByWorkplace: {
      'wp-ct': [
        { id: 'wq-1', workplace_id: 'wp-ct', qualification_id: 'qual-rad', is_mandatory: true, is_excluded: false },
      ],
    } as any,
  });
}

describe('ShiftValidator qualification rule (multiple occupancy)', () => {
  it('allows an unqualified doctor when a qualified colleague is already assigned (legacy training mode, default)', () => {
    const validator = createQualificationValidator();

    const result = validator.validate('doc-unqualified', '2026-05-19', 'CT');

    expect(result.canProceed).toBe(true);
    expect(result.blockers).toEqual([]);
  });

  it('blocks an unqualified doctor when a qualified colleague is assigned and training mode is disabled', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doc-qualified', role: 'Facharzt', fte: 1 },
        { id: 'doc-unqualified', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        {
          id: 'shift-qualified',
          doctor_id: 'doc-qualified',
          date: '2026-05-19',
          position: 'CT',
        },
      ] as any,
      workplaces: [
        { id: 'wp-ct', name: 'CT', category: 'Dienste', allows_multiple: true, min_staff: 1, optimal_staff: 2 },
      ] as any,
      wishes: [],
      systemSettings: [
        { id: 's-qual', key: 'qualification_training_mode', value: 'false', created_date: '2026-01-01', updated_date: '2026-01-01' },
      ],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: { 'qual-rad': { id: 'qual-rad', name: 'Radiologie' } },
      getDoctorQualIds: (id: string) => (id === 'doc-qualified' ? ['qual-rad'] : []),
      wpQualsByWorkplace: {
        'wp-ct': [
          { id: 'wq-1', workplace_id: 'wp-ct', qualification_id: 'qual-rad', is_mandatory: true, is_excluded: false },
        ],
      } as any,
    });

    const result = validator.validate('doc-unqualified', '2026-05-19', 'CT');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Fehlende Pflicht-Qualifikation: Radiologie');
  });

  it('allows a qualified doctor when an unqualified colleague is already assigned', () => {
    const validator = createShiftValidator({
      doctors: [
        { id: 'doc-qualified', role: 'Facharzt', fte: 1 },
        { id: 'doc-unqualified', role: 'Assistenzarzt', fte: 1 },
      ] as any,
      shifts: [
        {
          id: 'shift-unqualified',
          doctor_id: 'doc-unqualified',
          date: '2026-05-19',
          position: 'CT',
        },
      ] as any,
      workplaces: [
        { id: 'wp-ct', name: 'CT', category: 'Dienste', allows_multiple: true, min_staff: 1, optimal_staff: 2 },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: { 'qual-rad': { id: 'qual-rad', name: 'Radiologie' } },
      getDoctorQualIds: (id: string) => (id === 'doc-qualified' ? ['qual-rad'] : []),
      wpQualsByWorkplace: {
        'wp-ct': [
          { id: 'wq-1', workplace_id: 'wp-ct', qualification_id: 'qual-rad', is_mandatory: true, is_excluded: false },
        ],
      } as any,
    });

    const result = validator.validate('doc-qualified', '2026-05-19', 'CT');

    expect(result.canProceed).toBe(true);
    expect(result.blockers).toEqual([]);
  });

  it('blocks an unqualified doctor as the only occupant', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doc-unqualified', role: 'Assistenzarzt', fte: 1 }] as any,
      shifts: [] as any,
      workplaces: [
        { id: 'wp-ct', name: 'CT', category: 'Dienste', allows_multiple: true, min_staff: 1, optimal_staff: 2 },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [],
      qualificationMap: { 'qual-rad': { id: 'qual-rad', name: 'Radiologie' } },
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {
        'wp-ct': [
          { id: 'wq-1', workplace_id: 'wp-ct', qualification_id: 'qual-rad', is_mandatory: true, is_excluded: false },
        ],
      } as any,
    });

    const result = validator.validate('doc-unqualified', '2026-05-19', 'CT');

    expect(result.canProceed).toBe(false);
    expect(result.blockers).toContain('Fehlende Pflicht-Qualifikation: Radiologie');
  });
});

describe('ShiftValidator day-set specific timeslots', () => {
  const createWeekdayValidator = () => createShiftValidator({
    doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
    shifts: [],
    workplaces: [
      { id: 'workplace-1', name: 'Anaesthesie', category: 'Dienste', timeslots_enabled: true },
    ] as any,
    wishes: [],
    systemSettings: [],
    staffingEntries: [],
    timeslots: [
      {
        id: 'ts-mon',
        workplace_id: 'workplace-1',
        label: 'Frueh',
        days: '0',
        start_time: '07:00:00',
        end_time: '15:00:00',
        overlap_tolerance_minutes: 0,
      },
    ] as any,
    qualificationMap: {},
    getDoctorQualIds: () => [],
    wpQualsByWorkplace: {},
  });

  // 2026-05-18 is a Monday, 2026-05-19 a Tuesday.
  it('warns when a day-specific window is used on another day', () => {
    const result = createWeekdayValidator()
      .validate('doctor-1', '2026-05-19', 'Anaesthesie', { timeslotId: 'ts-mon' });

    expect(result.warnings.join(' ')).toContain('gilt nur: Mo');
  });

  it('does not warn on a matching day', () => {
    const result = createWeekdayValidator()
      .validate('doctor-1', '2026-05-18', 'Anaesthesie', { timeslotId: 'ts-mon' });

    expect(result.warnings.join(' ')).not.toContain('gilt nur');
  });

  it('accepts a multi-day selection inside its set and warns outside it', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts: [],
      workplaces: [
        { id: 'workplace-1', name: 'Anaesthesie', category: 'Dienste', timeslots_enabled: true },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [
        {
          id: 'ts-werktags',
          workplace_id: 'workplace-1',
          label: 'Frueh',
          days: '0,1,2,3,4',
          start_time: '07:00:00',
          end_time: '15:00:00',
          overlap_tolerance_minutes: 0,
        },
      ] as any,
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    expect(validator.validate('doctor-1', '2026-05-19', 'Anaesthesie', { timeslotId: 'ts-werktags' })
      .warnings.join(' ')).not.toContain('gilt nur');
    expect(validator.validate('doctor-1', '2026-05-23', 'Anaesthesie', { timeslotId: 'ts-werktags' })
      .warnings.join(' ')).toContain('gilt nur: Mo–Fr');
  });

  it('warns for a holiday-only window on a normal day and accepts it on a holiday', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts: [],
      workplaces: [
        { id: 'workplace-1', name: 'Anaesthesie', category: 'Dienste', timeslots_enabled: true },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [
        {
          id: 'ts-feiertag',
          workplace_id: 'workplace-1',
          label: 'Feiertag',
          days: 'holiday',
          start_time: '09:00:00',
          end_time: '12:00:00',
          overlap_tolerance_minutes: 0,
        },
      ] as any,
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
      isPublicHolidayDate: (dateStr: string) => dateStr === '2026-05-19',
    });

    expect(validator.validate('doctor-1', '2026-05-19', 'Anaesthesie', { timeslotId: 'ts-feiertag' })
      .warnings.join(' ')).not.toContain('gilt nur');
    expect(validator.validate('doctor-1', '2026-05-20', 'Anaesthesie', { timeslotId: 'ts-feiertag' })
      .warnings.join(' ')).toContain('gilt nur: Feiertage');
  });
});

/**
 * Demo and Konsil rows are workplace-neutral: a doctor attends them *in
 * addition to* a real assignment, so they must not trigger the workplace
 * rules — otherwise every Dienst + Demo day shows up in the Regelprüfung as
 * a blocker, which is what made the panel unusable.
 */
describe('ShiftValidator workplace-neutral areas (Demonstrationen & Konsile)', () => {
  const workplaces = [
    {
      id: 'wp-dienst',
      name: 'Vordergrund',
      category: 'Dienste',
      timeslots_enabled: true,
      allows_rotation_concurrently: false,
      affects_availability: true,
      allows_multiple: false,
    },
    {
      id: 'wp-demo',
      name: 'Kardio-Demo',
      category: 'Demonstrationen & Konsile',
      timeslots_enabled: false,
      affects_availability: true,
      allows_multiple: false,
    },
    {
      id: 'wp-hintergrund',
      name: 'Hintergrund',
      category: 'Dienste',
      timeslots_enabled: true,
      allows_rotation_concurrently: true,
      affects_availability: true,
      allows_multiple: false,
    },
  ];

  function build(shifts: any[]) {
    return createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts,
      workplaces: workplaces as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [
        {
          id: 'ts-frueh',
          workplace_id: 'wp-dienst',
          label: 'Frueh',
          days: '0,1,2,3,4,5,6',
          start_time: '07:00:00',
          end_time: '15:30:00',
          overlap_tolerance_minutes: 0,
        },
        {
          id: 'ts-spaet',
          workplace_id: 'wp-hintergrund',
          label: 'Spaet',
          days: '0,1,2,3,4,5,6',
          start_time: '10:00:00',
          end_time: '18:00:00',
          overlap_tolerance_minutes: 0,
        },
      ] as any,
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });
  }

  const demoShift = {
    id: 'demo-shift',
    doctor_id: 'doctor-1',
    date: '2026-05-19',
    position: 'Kardio-Demo',
  };

  it('does not report a timeslot conflict for an existing demo on a service day', () => {
    const result = build([demoShift])
      .validate('doctor-1', '2026-05-19', 'Vordergrund', { timeslotId: 'ts-frueh' });

    expect(result.blockers).toEqual([]);
    expect(result.canProceed).toBe(true);
  });

  it('does not report a service conflict when placing a demo next to an exclusive service', () => {
    const result = build([
      { id: 'dienst-shift', doctor_id: 'doctor-1', date: '2026-05-19', position: 'Vordergrund', timeslot_id: 'ts-frueh' },
    ]).validate('doctor-1', '2026-05-19', 'Kardio-Demo');

    expect(result.blockers).toEqual([]);
  });

  it('still reports the overlap between two real workplaces on the same day', () => {
    const result = build([
      { id: 'dienst-shift', doctor_id: 'doctor-1', date: '2026-05-19', position: 'Hintergrund', timeslot_id: 'ts-spaet' },
    ]).validate('doctor-1', '2026-05-19', 'Vordergrund', { timeslotId: 'ts-frueh' });

    expect(result.canProceed).toBe(false);
    expect(result.blockers.join(' ')).toContain('Zeitkonflikt');
  });

  it('keeps the day-set warning for a demo with a weekday-only window', () => {
    const validator = createShiftValidator({
      doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }] as any,
      shifts: [],
      workplaces: [
        {
          id: 'wp-demo',
          name: 'Kardio-Demo',
          category: 'Demonstrationen & Konsile',
          timeslots_enabled: true,
          affects_availability: true,
        },
      ] as any,
      wishes: [],
      systemSettings: [],
      staffingEntries: [],
      timeslots: [
        {
          id: 'ts-mo',
          workplace_id: 'wp-demo',
          label: 'Demo-Fenster',
          days: '0',
          start_time: '08:00:00',
          end_time: '09:00:00',
          overlap_tolerance_minutes: 0,
        },
      ] as any,
      qualificationMap: {},
      getDoctorQualIds: () => [],
      wpQualsByWorkplace: {},
    });

    const result = validator.validate('doctor-1', '2026-05-19', 'Kardio-Demo', { timeslotId: 'ts-mo' });

    expect(result.warnings.join(' ')).toContain('gilt nur: Mo');
  });
});
