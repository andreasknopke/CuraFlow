import { describe, it, expect } from 'vitest';
import { getAvailabilityWarnings } from '../staffingUtils';

// ---------------------------------------------------------------------------
// getAvailabilityWarnings — qualification counting
//
// Regression: a role-fallback used to derive qualifications from doctor.role
// when no explicit DoctorQualification rows existed, which produced false
// minimum-availability warnings (e.g. "Mamma-Schein" for a doctor who never
// held that qualification).
// ---------------------------------------------------------------------------

const QUAL_ID = 'q-mamma';
const threshold = [{ qualificationId: QUAL_ID, qualificationName: 'Mamma-Schein', min: 1 }];
const qualificationMap = { [QUAL_ID]: { id: QUAL_ID, name: 'Mamma-Schein' } };

function build(doctorQualByDoctor: Record<string, { qualification_id: string }[]>, role: string | null) {
  return getAvailabilityWarnings({
    doctors: [{ id: 'd1', role, exclude_from_staffing_plan: false }],
    shifts: [],
    dateStr: '2025-03-11',
    newAbsentDoctorId: 'd1',
    qualificationMap,
    doctorQualByDoctor,
    availabilityThresholds: threshold,
  });
}

describe('getAvailabilityWarnings', () => {
  it('does not count a doctor toward a qualification via role when no explicit qualification exists', () => {
    // Role text equals the qualification name — the old fallback matched it.
    const result = build({}, 'Mamma-Schein');
    expect(result.hasWarning).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it('counts a doctor only when an explicit DoctorQualification row exists', () => {
    const result = build({ d1: [{ qualification_id: QUAL_ID }] }, null);
    // d1 is the newly absent doctor → 0 present, min 1 → warning.
    expect(result.hasWarning).toBe(true);
    expect(result.warnings).toEqual([{ qualName: 'Mamma-Schein', present: 0, min: 1 }]);
  });

  it('ignores role entirely when explicit qualifications exist', () => {
    const result = build({ d1: [{ qualification_id: 'q-other' }] }, 'Mamma-Schein');
    expect(result.hasWarning).toBe(false);
  });

  it('returns no warnings when thresholds are empty', () => {
    const result = getAvailabilityWarnings({
      doctors: [{ id: 'd1' }],
      shifts: [],
      dateStr: '2025-03-11',
      availabilityThresholds: [],
    });
    expect(result).toEqual({ hasWarning: false, warnings: [] });
  });

  it('counts existing absences of qualified doctors against the threshold', () => {
    const result = getAvailabilityWarnings({
      doctors: [
        { id: 'd1' },
        { id: 'd2' },
      ],
      shifts: [
        { date: '2025-03-11', doctor_id: 'd1', position: 'Krank' },
        { date: '2025-03-11', doctor_id: 'd2', position: 'Dienste' },
      ],
      dateStr: '2025-03-11',
      qualificationMap,
      doctorQualByDoctor: {
        d1: [{ qualification_id: QUAL_ID }],
        d2: [{ qualification_id: QUAL_ID }],
      },
      availabilityThresholds: threshold,
    });
    expect(result.hasWarning).toBe(false); // d2 present, min 1
  });
});
