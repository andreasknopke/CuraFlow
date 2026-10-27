import { describe, expect, it, vi } from 'vitest';
import { scanAbsenceAssignmentConflicts, acknowledgeAbsenceAssignmentConflict } from '../utils/absenceAssignmentConflicts.js';

/**
 * Build a fake tenant pool. `data` drives the four tenant queries:
 *   doctors:    [{ id, name, central_employee_id }]
 *   workplaces: [{ name, allows_absence_overlap }]
 *   shifts:     [{ id, date, doctor_id, position }]
 *   rules:      absence_blocking_rules JSON string (or undefined to omit)
 *   showUnavailable: absence_conflicts_show_unavailable value (or undefined to omit)
 */
function createTenantDb(data) {
  return {
    async execute(sql) {
      if (sql.includes('FROM Doctor')) {
        return [data.doctors ?? [], []];
      }
      if (sql.includes('FROM Workplace')) {
        return [data.workplaces ?? [], []];
      }
      if (sql.includes('FROM ShiftEntry')) {
        return [data.shifts ?? [], []];
      }
      if (sql.includes('FROM AbsenceConflictAck')) {
        if (data.acks === undefined) return [[], []];
        return [data.acks, []];
      }
      if (sql.includes('FROM SystemSetting')) {
        const rows = [];
        if (data.rules !== undefined) {
          rows.push({ key: 'absence_blocking_rules', value: data.rules });
        }
        if (data.showUnavailable !== undefined) {
          rows.push({ key: 'absence_conflicts_show_unavailable', value: data.showUnavailable });
        }
        return [rows, []];
      }
      throw new Error(`Unexpected tenant SQL: ${sql}`);
    },
  };
}

/** Build a fake master pool keyed on the CentralAbsenceEntry query. */
function createMasterDb(absences) {
  return {
    async execute(sql) {
      if (sql.includes('FROM CentralAbsenceEntry')) {
        return [absences ?? [], []];
      }
      throw new Error(`Unexpected master SQL: ${sql}`);
    },
  };
}

const DAY = '2026-03-02';

describe('scanAbsenceAssignmentConflicts', () => {
  it('reports a hard conflict when a linked doctor is sick centrally but assigned', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-1', date: DAY, position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      doctorId: 'doc-1',
      doctorName: 'Müller',
      employeeId: 'emp-1',
      date: DAY,
      absencePosition: 'Krank',
      workplace: 'CT',
      shiftId: 'shift-1',
    });
  });

  it('skips conflicts when the workplace allows absence overlap', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: true }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
    });
    const masterDb = createMasterDb([{ employee_id: 'emp-1', date: DAY, position: 'Krank' }]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('does not report a conflict for a non-blocking position (Dienstreise)', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Meier', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
    });
    const masterDb = createMasterDb([{ employee_id: 'emp-1', date: DAY, position: 'Dienstreise' }]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('honours tenant absence_blocking_rules overrides', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Meier', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
      rules: JSON.stringify({ Dienstreise: true }),
    });
    const masterDb = createMasterDb([{ employee_id: 'emp-1', date: DAY, position: 'Dienstreise' }]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].absencePosition).toBe('Dienstreise');
  });

  it('reports a "Nicht verfügbar" conflict by default', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
    });
    const masterDb = createMasterDb([{ employee_id: 'emp-1', date: DAY, position: 'Nicht verfügbar' }]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].absencePosition).toBe('Nicht verfügbar');
  });

  it('hides "Nicht verfügbar" conflicts when the tenant disabled them', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
      showUnavailable: 'false',
    });
    // Umlaut/diacritic variants must be matched as well.
    const masterDb = createMasterDb([{ employee_id: 'emp-1', date: DAY, position: 'nicht verfugbar' }]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('keeps a same-day blocking absence when "Nicht verfügbar" is hidden', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
      showUnavailable: 'false',
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-1', date: DAY, position: 'Nicht verfügbar' },
      { employee_id: 'emp-1', date: DAY, position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].absencePosition).toBe('Krank');
  });

  it('skips doctors that are not linked to a central employee', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Unlinked', central_employee_id: null }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
    });
    const masterDb = createMasterDb([]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('ignores ShiftEntry rows whose position is itself a central absence', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'Krank' }],
    });
    const masterDb = createMasterDb([{ employee_id: 'emp-1', date: DAY, position: 'Krank' }]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('returns no conflicts when there are no linked doctors', async () => {
    const tenantDb = createTenantDb({ doctors: [] });
    const masterDb = createMasterDb([]);
    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('keeps the strongest blocking absence when several exist for one day', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-1', date: DAY, position: 'Dienstreise' },
      { employee_id: 'emp-1', date: DAY, position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].absencePosition).toBe('Krank');
  });

  it('skips conflicts that were acknowledged as kept', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
      acks: [
        { doctor_id: 'doc-1', date: DAY, absence_position: 'Krank', workplace: 'CT' },
      ],
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-1', date: DAY, position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('still reports a conflict when the ack is for a different position or workplace', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [
        { name: 'CT', allows_absence_overlap: false },
        { name: 'MR', allows_absence_overlap: false },
      ],
      shifts: [
        { id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' },
        { id: 'shift-2', date: DAY, doctor_id: 'doc-1', position: 'MR' },
      ],
      acks: [
        { doctor_id: 'doc-1', date: DAY, absence_position: 'Urlaub', workplace: 'CT' },
      ],
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-1', date: DAY, position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts.map((c) => c.shiftId)).toEqual(['shift-1', 'shift-2']);
  });

  it('matches acks case- and umlaut-insensitively on the absence position', async () => {
    const tenantDb = createTenantDb({
      doctors: [{ id: 'doc-1', name: 'Müller', central_employee_id: 'emp-1' }],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [{ id: 'shift-1', date: DAY, doctor_id: 'doc-1', position: 'CT' }],
      acks: [
        { doctor_id: 'doc-1', date: DAY, absence_position: 'krank', workplace: 'CT' },
      ],
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-1', date: DAY, position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: DAY });
    expect(conflicts).toHaveLength(0);
  });

  it('sorts conflicts by date then doctor name', async () => {
    const tenantDb = createTenantDb({
      doctors: [
        { id: 'doc-2', name: 'Berta', central_employee_id: 'emp-2' },
        { id: 'doc-1', name: 'Anton', central_employee_id: 'emp-1' },
      ],
      workplaces: [{ name: 'CT', allows_absence_overlap: false }],
      shifts: [
        { id: 'shift-2', date: '2026-03-03', doctor_id: 'doc-2', position: 'CT' },
        { id: 'shift-1', date: '2026-03-02', doctor_id: 'doc-1', position: 'CT' },
      ],
    });
    const masterDb = createMasterDb([
      { employee_id: 'emp-2', date: '2026-03-03', position: 'Krank' },
      { employee_id: 'emp-1', date: '2026-03-02', position: 'Krank' },
    ]);

    const conflicts = await scanAbsenceAssignmentConflicts(tenantDb, masterDb, { dateFrom: '2026-03-01' });
    expect(conflicts.map((c) => c.shiftId)).toEqual(['shift-1', 'shift-2']);
  });
});

describe('acknowledgeAbsenceAssignmentConflict', () => {
  it('inserts an idempotent ack row with the conflict tuple', async () => {
    const executed = [];
    const tenantDb = {
      async execute(sql, params) {
        executed.push({ sql, params });
        return [{ affectedRows: 1 }, []];
      },
    };

    await acknowledgeAbsenceAssignmentConflict(
      tenantDb,
      { doctorId: 'doc-1', date: DAY, absencePosition: 'Krank', workplace: 'CT' },
      'user-1'
    );

    expect(executed).toHaveLength(1);
    expect(executed[0].sql).toContain('INSERT IGNORE INTO AbsenceConflictAck');
    expect(executed[0].params).toEqual([
      expect.any(String),
      'doc-1',
      DAY,
      'Krank',
      'CT',
      'user-1',
    ]);
  });
});
