// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { buildLinkedWorkplacePdfLines } from '../linkedWorkplaceExport';

describe('buildLinkedWorkplacePdfLines', () => {
  const partners = [
    {
      tenant_id: 't2',
      workplace_name: 'CT1',
      shifts: [
        { date: '2026-10-26', doctor_name: 'Dr. X', start_time: '07:00:00', end_time: '15:00:00' },
        { date: '2026-10-26', doctor_name: 'Dr. Y', start_time: null, end_time: null },
        { date: '2026-10-27', doctor_name: 'Dr. Z', start_time: '08:00:00', end_time: '16:00:00' },
      ],
    },
    {
      tenant_id: 't3',
      workplace_name: 'MRT',
      shifts: [],
    },
  ];

  it('returns empty array when there are no partners', () => {
    expect(buildLinkedWorkplacePdfLines(undefined, '2026-10-26', 't1')).toEqual([]);
    expect(buildLinkedWorkplacePdfLines([], '2026-10-26', 't1')).toEqual([]);
  });

  it('labels each partner workplace and joins multiple staff with commas', () => {
    expect(buildLinkedWorkplacePdfLines(partners, '2026-10-26', 't1')).toEqual([
      'CT1: Dr. X (07:00–15:00), Dr. Y',
      'MRT: nicht besetzt',
    ]);
  });

  it('filters shifts by date', () => {
    expect(buildLinkedWorkplacePdfLines(partners, '2026-10-27', 't1')).toEqual([
      'CT1: Dr. Z (08:00–16:00)',
      'MRT: nicht besetzt',
    ]);
  });

  it('excludes partners that belong to the requesting tenant itself', () => {
    const withOwn = [
      ...partners,
      { tenant_id: 't1', workplace_name: 'CT-Backup', shifts: [{ date: '2026-10-26', doctor_name: 'Dr. Own', start_time: null, end_time: null }] },
    ];
    expect(buildLinkedWorkplacePdfLines(withOwn, '2026-10-26', 't1')).toEqual([
      'CT1: Dr. X (07:00–15:00), Dr. Y',
      'MRT: nicht besetzt',
    ]);
  });

  it('keeps all partners when the tenant id is unknown', () => {
    const withOwn = [
      ...partners,
      { tenant_id: 't1', workplace_name: 'CT-Backup', shifts: [{ date: '2026-10-26', doctor_name: 'Dr. Own', start_time: null, end_time: null }] },
    ];
    const lines = buildLinkedWorkplacePdfLines(withOwn, '2026-10-26', null);
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('CT-Backup: Dr. Own');
  });

  it('renders only a start time when the end time is missing', () => {
    const single = [{ tenant_id: 't2', workplace_name: 'CT1', shifts: [{ date: '2026-10-26', doctor_name: 'Dr. X', start_time: '07:00:00', end_time: null }] }];
    expect(buildLinkedWorkplacePdfLines(single, '2026-10-26', 't1')).toEqual(['CT1: Dr. X (07:00)']);
  });
});
