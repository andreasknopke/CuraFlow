import { describe, it, expect, vi, afterEach } from 'vitest';

// The mocked partner DB answers per SQL pattern; tests may swap the handler
// for scenarios like a missing ColorSetting table.
const mocks = vi.hoisted(() => ({
  state: {
    colorSettingRows: [{ name: 'Azubi', bg_color: '#3b82f6', text_color: '#ffffff' }],
    throwOnColorSetting: false,
    partnerReleaseStatus: 'released',
  },
}));

vi.mock('mysql2/promise', () => ({
  createPool: vi.fn(() => ({
    execute: vi.fn(async (sql) => {
      if (/FROM PlanReleaseSetting/.test(sql)) {
        return [[{ status: 'released' }]];
      }
      if (/FROM PlanRelease/.test(sql)) {
        return [mocks.state.partnerReleaseStatus === 'draft' ? [{
          id: 'partner-draft', plan_type: 'schedule', period: 'day',
          start_date: '2026-10-26', end_date: '2026-10-27', status: 'draft',
        }] : []];
      }
      if (/FROM Workplace\s/.test(sql)) {
        return [[{ name: 'CT1' }]];
      }
      if (/FROM ShiftEntry/.test(sql)) {
        return [[
          { id: 'shift-1', date: '2026-10-26', position: 'CT1', start_time: '07:00:00', end_time: '15:00:00', timeslot_id: null, doctor_name: 'Dr. X', doctor_role: 'MTR' },
          { id: 'shift-2', date: '2026-10-27', position: 'CT1', start_time: null, end_time: null, timeslot_id: 'ts1', doctor_name: null, doctor_role: null },
        ]];
      }
      if (/FROM ColorSetting/.test(sql)) {
        if (mocks.state.throwOnColorSetting) {
          const err = new Error("Table doesn't exist");
          err.code = 'ER_NO_SUCH_TABLE';
          throw err;
        }
        return [mocks.state.colorSettingRows];
      }
      if (/FROM WorkplaceTimeslot/.test(sql)) {
        return [[{ id: 'ts1', start_time: '08:00:00', end_time: '16:00:00' }]];
      }
      return [[]];
    }),
    end: vi.fn(async () => {}),
  })),
}));

vi.mock('../../server/utils/crypto.js', () => ({
  parseDbToken: vi.fn(() => ({ host: 'localhost', database: 'partner', user: 'u', password: 'p' })),
}));

import {
  loadLinkedWorkplaceShiftsForTenant,
  loadPartnerRoleColors,
  fetchPartnerShifts,
  buildLinkedWorkplaceShiftLines,
  buildLinkedExportColumns,
} from '../../server/utils/workplaceLinks.js';

function createMockDb(responses) {
  const execute = vi.fn(async (sql) => {
    for (const [pattern, result] of responses) {
      if (pattern.test(sql)) return [result];
    }
    return [[]];
  });
  return { execute };
}

const partnerCT1 = {
  tenant_id: 't2',
  tenant_name: 'MTR',
  workplace_name: 'CT1',
  shifts: [
    { date: '2026-10-26', doctor_name: 'Dr. X', start_time: '07:00:00', end_time: '15:00:00' },
    { date: '2026-10-26', doctor_name: 'Dr. Y', start_time: null, end_time: null },
    { date: '2026-10-27', doctor_name: 'Dr. Z', start_time: '08:00:00', end_time: '16:00:00' },
  ],
};

const partnerMRT = {
  tenant_id: 't3',
  tenant_name: 'Radio',
  workplace_name: 'MRT',
  shifts: [],
};

describe('buildLinkedWorkplaceShiftLines', () => {
  it('returns empty array without partner', () => {
    expect(buildLinkedWorkplaceShiftLines(undefined, '2026-10-26', true)).toEqual([]);
  });

  it('shows "nicht besetzt" when the partner has no shift that day', () => {
    expect(buildLinkedWorkplaceShiftLines(partnerMRT, '2026-10-26', true)).toEqual(['nicht besetzt']);
  });

  it('formats shifts with time ranges and filters by date', () => {
    expect(buildLinkedWorkplaceShiftLines(partnerCT1, '2026-10-26', true)).toEqual([
      'Dr. X (07:00–15:00)',
      'Dr. Y',
    ]);
    expect(buildLinkedWorkplaceShiftLines(partnerCT1, '2026-10-27', true)).toEqual([
      'Dr. Z (08:00–16:00)',
    ]);
  });

  it('omits times when includeTimes is false', () => {
    expect(buildLinkedWorkplaceShiftLines(partnerCT1, '2026-10-26', false)).toEqual([
      'Dr. X',
      'Dr. Y',
    ]);
  });

  it('renders only a start time when the end time is missing', () => {
    const partner = {
      tenant_id: 't2',
      tenant_name: 'MTR',
      workplace_name: 'CT1',
      shifts: [{ date: '2026-10-26', doctor_name: 'Dr. X', start_time: '07:00:00', end_time: null }],
    };
    expect(buildLinkedWorkplaceShiftLines(partner, '2026-10-26', true)).toEqual(['Dr. X (07:00)']);
  });
});

describe('buildLinkedExportColumns', () => {
  it('returns empty array when there are no partners', () => {
    expect(buildLinkedExportColumns(new Map())).toEqual([]);
  });

  it('creates one column per distinct partner, sorted by name', () => {
    const map = new Map([
      ['CT', [partnerCT1, partnerMRT]],
      ['MRT2', [partnerMRT]],
    ]);
    expect(buildLinkedExportColumns(map).map((c) => c.header)).toEqual(['CT1', 'MRT']);
  });

  it('disambiguates equal workplace names with the tenant name', () => {
    const other = { tenant_id: 't9', tenant_name: 'Other', workplace_name: 'CT1', shifts: [] };
    const map = new Map([['CT', [partnerCT1, other]]]);
    expect(buildLinkedExportColumns(map).map((c) => c.header)).toEqual(['CT1 (MTR)', 'CT1 (Other)']);
  });
});

describe('loadLinkedWorkplaceShiftsForTenant', () => {
  it('returns empty map without tenantId', async () => {
    const db = createMockDb([]);
    const result = await loadLinkedWorkplaceShiftsForTenant(db, null, '2026-10-26', '2026-10-26');
    expect(result.size).toBe(0);
  });

  it('returns empty map when the tenant has no links', async () => {
    const db = createMockDb([[/FROM workplace_link_member m1/, []]]);
    const result = await loadLinkedWorkplaceShiftsForTenant(db, 't1', '2026-10-26', '2026-10-26');
    expect(result.size).toBe(0);
  });

  it('excludes partners in the requesting tenant itself', async () => {
    const db = createMockDb([
      [/FROM workplace_link_member m1/, [
        { own_workplace_name: 'CT', tenant_id: 't1', tenant_name: 'Radio', workplace_name: 'CT-Backup', link_group_id: 1 },
      ]],
    ]);
    const result = await loadLinkedWorkplaceShiftsForTenant(db, 't1', '2026-10-26', '2026-10-26');
    expect(result.size).toBe(0);
  });

  it('loads partner shifts from the partner tenant and groups them by own workplace', async () => {
    const db = createMockDb([
      [/FROM workplace_link_member m1/, [
        { own_workplace_name: 'CT', tenant_id: 't2', tenant_name: 'MTR', workplace_name: 'CT1', link_group_id: 1 },
      ]],
      [/FROM db_tokens/, [{ id: 't2', name: 'MTR', token: 'enc' }]],
    ]);
    const result = await loadLinkedWorkplaceShiftsForTenant(db, 't1', '2026-10-26', '2026-10-27');
    const partners = result.get('CT');
    expect(partners).toHaveLength(1);
    expect(partners[0].workplace_name).toBe('CT1');
    // The partner tenant's role travels with each shift so the day view can
    // colour chips like inside that tenant (e.g. blue "Azubi" in MTR).
    expect(partners[0].shifts).toEqual([
      { date: '2026-10-26', doctor_name: 'Dr. X', doctor_role: 'MTR', start_time: '07:00:00', end_time: '15:00:00' },
      { date: '2026-10-27', doctor_name: 'Unbekannt', doctor_role: null, start_time: '08:00:00', end_time: '16:00:00' },
    ]);
  });

  it('keeps export alive when a partner tenant cannot be reached', async () => {
    const db = createMockDb([
      [/FROM workplace_link_member m1/, [
        { own_workplace_name: 'CT', tenant_id: 't2', tenant_name: 'MTR', workplace_name: 'CT1', link_group_id: 1 },
      ]],
      [/FROM db_tokens/, []], // no token row → no shifts
    ]);
    const result = await loadLinkedWorkplaceShiftsForTenant(db, 't1', '2026-10-26', '2026-10-26');
    const partners = result.get('CT');
    expect(partners).toHaveLength(1);
    expect(partners[0].shifts).toEqual([]);
  });
});

describe('fetchPartnerShifts — role passthrough', () => {
  it('includes the assigned person\'s role from the Doctor table', async () => {
    const rows = await fetchPartnerShifts({ id: 't2', name: 'MTR', token: 'enc' }, ['CT1'], undefined, undefined);
    expect(rows.map((r) => r.doctor_role)).toEqual(['MTR', null]);
  });

  it('hides unreleased partner shifts from non-admins', async () => {
    mocks.state.partnerReleaseStatus = 'draft';
    const rows = await fetchPartnerShifts(
      { id: 't2', name: 'MTR', token: 'enc' },
      ['CT1'], undefined, undefined, false,
    );
    expect(rows).toEqual([]);
    mocks.state.partnerReleaseStatus = 'released';
  });
});

describe('loadPartnerRoleColors', () => {
  afterEach(() => {
    mocks.state.colorSettingRows = [{ name: 'Azubi', bg_color: '#3b82f6', text_color: '#ffffff' }];
    mocks.state.throwOnColorSetting = false;
  });

  it('returns configured role colour rows with normalised strings', async () => {
    const colors = await loadPartnerRoleColors({ id: 't2', name: 'MTR', token: 'enc' });
    expect(colors).toEqual([{ name: 'Azubi', bg_color: '#3b82f6', text_color: '#ffffff' }]);
  });

  it('normalises empty colour values to null (half-filled rows are unusable)', async () => {
    mocks.state.colorSettingRows = [{ name: 'Oberarzt', bg_color: '', text_color: null }];
    const colors = await loadPartnerRoleColors({ id: 't2', name: 'MTR', token: 'enc' });
    expect(colors).toEqual([{ name: 'Oberarzt', bg_color: null, text_color: null }]);
  });

  it('returns an empty array when the partner has no ColorSetting table yet', async () => {
    mocks.state.throwOnColorSetting = true;
    const colors = await loadPartnerRoleColors({ id: 't2', name: 'MTR', token: 'enc' });
    expect(colors).toEqual([]);
  });
});
