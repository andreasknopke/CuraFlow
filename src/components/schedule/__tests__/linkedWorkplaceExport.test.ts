// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import {
  buildLinkedExportColumns,
  buildLinkedWorkplaceShiftLines,
  type LinkedExportPartner,
} from '../linkedWorkplaceExport';

const partnerCT1: LinkedExportPartner = {
  tenant_id: 't2',
  tenant_name: 'MTR',
  workplace_name: 'CT1',
  shifts: [
    { date: '2026-10-26', doctor_name: 'Dr. X', start_time: '07:00:00', end_time: '15:00:00' },
    { date: '2026-10-26', doctor_name: 'Dr. Y', start_time: null, end_time: null },
    { date: '2026-10-27', doctor_name: 'Dr. Z', start_time: '08:00:00', end_time: '16:00:00' },
  ],
};

const partnerMRT: LinkedExportPartner = {
  tenant_id: 't3',
  tenant_name: 'Radio',
  workplace_name: 'MRT',
  shifts: [],
};

describe('buildLinkedExportColumns', () => {
  it('returns empty array when there are no partners', () => {
    expect(buildLinkedExportColumns({}, 't1')).toEqual([]);
  });

  it('creates one column per distinct partner, sorted by name', () => {
    const columns = buildLinkedExportColumns(
      { CT: [partnerCT1, partnerMRT], MRT2: [partnerMRT] },
      't1'
    );
    expect(columns.map((c) => c.header)).toEqual(['CT1', 'MRT']);
  });

  it('excludes partners of the requesting tenant itself', () => {
    const own: LinkedExportPartner = { tenant_id: 't1', workplace_name: 'CT-Backup', shifts: [] };
    const columns = buildLinkedExportColumns({ CT: [partnerCT1, own] }, 't1');
    expect(columns.map((c) => c.header)).toEqual(['CT1']);
  });

  it('keeps all partners when the tenant id is unknown', () => {
    const own: LinkedExportPartner = { tenant_id: 't1', workplace_name: 'CT-Backup', shifts: [] };
    const columns = buildLinkedExportColumns({ CT: [partnerCT1, own] }, null);
    expect(columns.map((c) => c.header)).toEqual(['CT-Backup', 'CT1']);
  });

  it('disambiguates equal workplace names with the tenant name', () => {
    const other: LinkedExportPartner = { tenant_id: 't9', tenant_name: 'Other', workplace_name: 'CT1', shifts: [] };
    const columns = buildLinkedExportColumns({ CT: [partnerCT1, other] }, 't1');
    expect(columns.map((c) => c.header)).toEqual(['CT1 (MTR)', 'CT1 (Other)']);
  });
});

describe('buildLinkedWorkplaceShiftLines', () => {
  it('returns empty array without partner', () => {
    expect(buildLinkedWorkplaceShiftLines(undefined, '2026-10-26')).toEqual([]);
  });

  it('shows "nicht besetzt" when the partner has no shift that day', () => {
    expect(buildLinkedWorkplaceShiftLines(partnerMRT, '2026-10-26')).toEqual(['nicht besetzt']);
  });

  it('formats shifts with time ranges and filters by date', () => {
    expect(buildLinkedWorkplaceShiftLines(partnerCT1, '2026-10-26')).toEqual([
      'Dr. X (07:00–15:00)',
      'Dr. Y',
    ]);
    expect(buildLinkedWorkplaceShiftLines(partnerCT1, '2026-10-27')).toEqual([
      'Dr. Z (08:00–16:00)',
    ]);
  });

  it('renders only a start time when the end time is missing', () => {
    const partner: LinkedExportPartner = {
      tenant_id: 't2',
      workplace_name: 'CT1',
      shifts: [{ date: '2026-10-26', doctor_name: 'Dr. X', start_time: '07:00:00', end_time: null }],
    };
    expect(buildLinkedWorkplaceShiftLines(partner, '2026-10-26')).toEqual(['Dr. X (07:00)']);
  });
});
