import { describe, it, expect } from 'vitest';
import { filterByCostCenters } from '../costCenterFilter';

interface Row {
  name: string;
  cost_center?: string | null;
}

const rows: Row[] = [
  { name: 'Alice', cost_center: '1001' },
  { name: 'Bob', cost_center: '2002' },
  { name: 'Carol', cost_center: ' 2002 ' },
  { name: 'Dave', cost_center: null },
  { name: 'Eve' },
];

describe('filterByCostCenters', () => {
  it('returns the unfiltered list when no cost centers are selected', () => {
    expect(filterByCostCenters(rows, [])).toBe(rows);
  });

  it('keeps only employees on a selected cost center', () => {
    const result = filterByCostCenters(rows, ['1001']);
    expect(result.map((r) => r.name)).toEqual(['Alice']);
  });

  it('matches multiple selected cost centers', () => {
    const result = filterByCostCenters(rows, ['1001', '2002']);
    expect(result.map((r) => r.name)).toEqual(['Alice', 'Bob', 'Carol']);
  });

  it('trims whitespace around stored cost center codes', () => {
    const result = filterByCostCenters(rows, ['2002']);
    expect(result.map((r) => r.name)).toContain('Carol');
  });

  it('excludes employees without a cost center when a filter is active', () => {
    const result = filterByCostCenters(rows, ['1001', '2002']);
    expect(result.map((r) => r.name)).not.toContain('Dave');
    expect(result.map((r) => r.name)).not.toContain('Eve');
  });

  it('returns an empty list when no employee matches the selection', () => {
    expect(filterByCostCenters(rows, ['9999'])).toEqual([]);
  });
});
