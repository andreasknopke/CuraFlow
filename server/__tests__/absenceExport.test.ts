import { describe, expect, it } from 'vitest';

import {
  ABSENCE_EXPORT_CODES,
  buildAbsenceExport,
  canonicalAbsencePosition,
} from '../utils/absenceExport.js';

const DATES = ['2026-04-15', '2026-04-16'];

const doctor = (id: string, name: string, order: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  order,
  is_active: true,
  ...extra,
});

const labelFor = (entry: { name?: string | null }): string => entry.name ?? '';

describe('canonicalAbsencePosition', () => {
  it('maps canonical and legacy spellings to the canonical name', () => {
    expect(canonicalAbsencePosition('Urlaub')).toBe('Urlaub');
    expect(canonicalAbsencePosition('urlaub')).toBe('Urlaub');
    expect(canonicalAbsencePosition('Nicht verfügbar')).toBe('Nicht verfügbar');
    expect(canonicalAbsencePosition('nicht verfuegbar')).toBe('Nicht verfügbar');
  });

  it('returns null for services and unknown positions', () => {
    expect(canonicalAbsencePosition('Frühdienst')).toBeNull();
    expect(canonicalAbsencePosition('Fortbildung')).toBeNull();
    expect(canonicalAbsencePosition(null)).toBeNull();
  });
});

describe('buildAbsenceExport', () => {
  it('renders absence codes per employee and day and skips services', () => {
    const { rows, legend } = buildAbsenceExport({
      doctors: [doctor('d1', 'Anna Meyer', 1)],
      dates: DATES,
      shifts: [
        { date: '2026-04-15', position: 'Urlaub', doctor_id: 'd1' },
        { date: '2026-04-15', position: 'Frühdienst', doctor_id: 'd1' },
        { date: '2026-04-16', position: 'urlaub', doctor_id: 'd1' },
      ],
      labelFor,
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('Anna Meyer');
    expect(rows[0].cells).toEqual(['U', 'U']);
    expect(legend).toEqual(['U = Urlaub']);
  });

  it('limits the export to the allowed positions for read-only users', () => {
    const { rows, legend } = buildAbsenceExport({
      doctors: [doctor('d1', 'Anna Meyer', 1)],
      dates: DATES,
      shifts: [
        { date: '2026-04-15', position: 'Urlaub', doctor_id: 'd1' },
        { date: '2026-04-16', position: 'Krank', doctor_id: 'd1' },
      ],
      allowedPositions: new Set(['Urlaub', 'Frei', 'Dienstreise']),
      labelFor,
    });

    expect(rows[0].cells).toEqual(['U', '']);
    expect(legend).toEqual(['U = Urlaub']);
  });

  it('builds the legend in the fixed absence order with all used codes', () => {
    const { legend } = buildAbsenceExport({
      doctors: [doctor('d1', 'Anna Meyer', 1)],
      dates: DATES,
      shifts: [
        { date: '2026-04-15', position: 'Krank', doctor_id: 'd1' },
        { date: '2026-04-15', position: 'Schichturlaub', doctor_id: 'd1' },
        { date: '2026-04-16', position: 'Urlaub', doctor_id: 'd1' },
      ],
      labelFor,
    });

    expect(legend).toEqual([
      `${ABSENCE_EXPORT_CODES.Urlaub} = Urlaub`,
      `${ABSENCE_EXPORT_CODES.Schichturlaub} = Schichturlaub`,
      `${ABSENCE_EXPORT_CODES.Krank} = Krank`,
    ]);
  });
});
