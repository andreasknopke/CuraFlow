import { describe, expect, it } from 'vitest';

import { filterByDutyRoles } from '@/utils/serviceStaffingCandidates';

interface TestDoctor {
  id: string;
  role: string;
}

const doctors: TestDoctor[] = [
  { id: 'a', role: 'Facharzt' },
  { id: 'b', role: 'Oberarzt' },
  { id: 'c', role: 'Assistenzarzt' },
];

describe('filterByDutyRoles', () => {
  it('returns everyone when the Dienst has no role list', () => {
    expect(filterByDutyRoles(doctors, undefined).map((d) => d.id)).toEqual(['a', 'b', 'c']);
    expect(filterByDutyRoles(doctors, null).map((d) => d.id)).toEqual(['a', 'b', 'c']);
  });

  it('treats an empty role list as "no restriction"', () => {
    // A tenant with no `TeamRole` rows at all produced an empty capability
    // list, which used to hide every employee from the picker.
    expect(filterByDutyRoles(doctors, []).map((d) => d.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps only the roles the Dienst allows', () => {
    expect(filterByDutyRoles(doctors, ['Facharzt', 'Oberarzt']).map((d) => d.id))
      .toEqual(['a', 'b']);
  });

  it('returns everyone when no doctor matches the role list', () => {
    // Imported role names ("Radiologe", "Facharzt Radiologie") do not have to
    // match the tenant's TeamRole names; an empty picker is a dead end.
    const imported = [{ id: 'x', role: 'Radiologe' }, { id: 'y', role: 'Facharzt Radiologie' }];
    expect(filterByDutyRoles(imported, ['Facharzt', 'Oberarzt']).map((d) => d.id))
      .toEqual(['x', 'y']);
  });

  it('preserves the input order and does not mutate the input', () => {
    const source = [...doctors].reverse();
    const result = filterByDutyRoles(source, ['Facharzt', 'Oberarzt', 'Assistenzarzt']);

    expect(result.map((d) => d.id)).toEqual(['c', 'b', 'a']);
    expect(source.map((d) => d.id)).toEqual(['c', 'b', 'a']);
    expect(result).not.toBe(source);
  });

  it('handles an empty candidate list', () => {
    expect(filterByDutyRoles([], ['Facharzt'])).toEqual([]);
    expect(filterByDutyRoles([], undefined)).toEqual([]);
  });
});
