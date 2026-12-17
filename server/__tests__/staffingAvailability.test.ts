/**
 * Unit tests for the server-side staffing-plan availability port
 * (server/utils/staffingAvailability). It mirrors the frontend
 * `isDoctorAvailable`, so the rotation-mirror planner suppresses rows exactly
 * when the scheduler would not place the doctor.
 */
import { describe, it, expect } from 'vitest';
import {
  getDoctorEffectiveFte,
  isDoctorAvailable,
  type AvailabilityDoctor,
  type AvailabilityPlanEntry,
} from '../utils/staffingAvailability.js';

const DOCTOR: AvailabilityDoctor = { id: 'doc-1', fte: 1.0 };

/** 2026-01-15 as UTC midnight (the format the planner passes). */
const DAY = new Date('2026-01-15T00:00:00.000Z');

function entry(overrides: Partial<AvailabilityPlanEntry> = {}): AvailabilityPlanEntry {
  return { doctor_id: 'doc-1', year: 2026, month: 1, value: '1.0', ...overrides };
}

describe('getDoctorEffectiveFte', () => {
  it('falls back to the doctor fte when no plan entry exists', () => {
    expect(getDoctorEffectiveFte(DOCTOR, DAY, [])).toBe(1.0);
    expect(getDoctorEffectiveFte({ id: 'doc-1', fte: 0.5 }, DAY, [])).toBe(0.5);
  });

  it('parses a comma decimal fte', () => {
    expect(getDoctorEffectiveFte({ id: 'doc-1', fte: '0,75' }, DAY, [])).toBe(0.75);
  });

  it('returns the numeric plan value', () => {
    expect(getDoctorEffectiveFte(DOCTOR, DAY, [entry({ value: '0.6' })])).toBe(0.6);
  });

  it('returns 0 for KO inside the status range', () => {
    expect(getDoctorEffectiveFte(DOCTOR, DAY, [entry({ value: 'KO' })])).toBe(0);
  });

  it('ignores the plan value outside the status range', () => {
    const inRange = entry({ value: 'KO', status_start_day: 1, status_end_day: 10 });
    expect(getDoctorEffectiveFte(DOCTOR, DAY, [inRange])).toBe(1.0);
  });

  it('uses the last numeric fte of the same year for BV', () => {
    const entries = [
      entry({ month: 2, value: '0.5' }),
      entry({ month: 3, value: 'BV' }),
    ];
    const march = new Date('2026-03-15T00:00:00.000Z');
    expect(getDoctorEffectiveFte(DOCTOR, march, entries)).toBe(0.5);
  });
});

describe('isDoctorAvailable', () => {
  it('is available without plan entries', () => {
    expect(isDoctorAvailable(DOCTOR, DAY, [])).toBe(true);
  });

  it('is unavailable when the doctor has zero fte', () => {
    expect(isDoctorAvailable({ id: 'doc-1', fte: 0 }, DAY, [])).toBe(false);
  });

  it('is unavailable when the plan entry is KO for the full month', () => {
    expect(isDoctorAvailable(DOCTOR, DAY, [entry({ value: 'KO' })])).toBe(false);
  });

  it('is available before a KO status range starts', () => {
    const limited = entry({ value: 'KO', status_start_day: 20, status_end_day: 28 });
    expect(isDoctorAvailable(DOCTOR, DAY, [limited])).toBe(true);
  });

  it('is available with OU when the effective fte is zero', () => {
    expect(isDoctorAvailable(DOCTOR, DAY, [entry({ value: 'OU' })])).toBe(true);
  });

  it('is unavailable before the contract start date', () => {
    const future = { ...DOCTOR, contract_start_date: '2026-02-01' };
    expect(isDoctorAvailable(future, DAY, [])).toBe(false);
  });

  it('is unavailable after the contract end date', () => {
    const past = { ...DOCTOR, contract_end_date: '2025-12-31' };
    expect(isDoctorAvailable(past, DAY, [])).toBe(false);
  });

  it('is available on the contract start date', () => {
    const starts = { ...DOCTOR, contract_start_date: '2026-01-15T00:00:00.000Z' };
    expect(isDoctorAvailable(starts, DAY, [])).toBe(true);
  });

  it('is unavailable when the numeric plan fte is zero', () => {
    expect(isDoctorAvailable(DOCTOR, DAY, [entry({ value: '0' })])).toBe(false);
  });
});
