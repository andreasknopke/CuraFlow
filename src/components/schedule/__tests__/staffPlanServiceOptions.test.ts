import { describe, expect, it } from 'vitest';

import type { WorkplaceQualification } from '@/types';
import { splitServiceOptionsForEmployee } from '@/components/schedule/staffPlanServiceOptions';

const qualify = (
  workplaceId: string,
  qualificationId: string,
  { mandatory = false, excluded = false } = {},
): WorkplaceQualification => ({
  id: `${workplaceId}-${qualificationId}`,
  workplace_id: workplaceId,
  qualification_id: qualificationId,
  is_mandatory: mandatory,
  is_excluded: excluded,
  created_date: '2026-01-01T00:00:00.000Z',
  updated_date: '2026-01-01T00:00:00.000Z',
});

const WORKPLACES = [
  { id: 'w1', name: 'Röntgen Früh', short_name: 'RFr' },
  { id: 'w2', name: 'Spätdienst', short_name: 'SP' },
  { id: 'w3', name: 'Bereitschaft', short_name: null },
];

const abbrev: Record<string, string> = {
  'Röntgen Früh': 'RFr',
  'Spätdienst': 'SP',
  Bereitschaft: 'BE',
};

const labelFor = (position: string): string => abbrev[position] ?? position;

const build = (
  qualsByWorkplace: Record<string, WorkplaceQualification[]>,
  doctorQualIds: string[],
  qualificationsReady = true,
) => splitServiceOptionsForEmployee({
  workplaces: WORKPLACES,
  doctorQualIds,
  qualsForWorkplace: (workplaceId) => qualsByWorkplace[workplaceId] ?? [],
  qualificationName: (id) => (id === 'q-rad' ? 'Strahlenschutz' : id === 'q-notarzt' ? 'Nicht-Arzt' : 'Unbekannt'),
  labelFor,
  qualificationsReady,
});

describe('splitServiceOptionsForEmployee', () => {
  it('keeps every service in the allowed group when the workplace sets no requirements', () => {
    const { allowed, conflicted } = build({}, []);

    expect(allowed.map((option) => option.value)).toEqual([
      'Röntgen Früh',
      'Spätdienst',
      'Bereitschaft',
    ]);
    expect(conflicted).toEqual([]);
    expect(allowed[0]).toMatchObject({ label: 'RFr', description: 'Röntgen Früh', keywords: 'RFr' });
  });

  it('keeps a service the employee is fully qualified for in the allowed group', () => {
    const { allowed, conflicted } = build(
      { w1: [qualify('w1', 'q-rad', { mandatory: true })] },
      ['q-rad'],
    );

    expect(allowed.map((option) => option.value)).toContain('Röntgen Früh');
    expect(conflicted).toEqual([]);
  });

  it('moves a service with a missing mandatory qualification to the conflict group', () => {
    const { allowed, conflicted } = build(
      { w1: [qualify('w1', 'q-rad', { mandatory: true })] },
      [],
    );

    expect(allowed.map((option) => option.value)).toEqual(['Spätdienst', 'Bereitschaft']);
    expect(conflicted).toHaveLength(1);
    expect(conflicted[0]).toMatchObject({
      value: 'Röntgen Früh',
      label: 'RFr',
      note: 'Fehlende Pflicht-Qualifikation: Strahlenschutz',
    });
    expect(conflicted[0].itemClassName).toContain('text-red-700');
  });

  it('names the excluded qualification when the employee holds one', () => {
    const { conflicted } = build(
      { w3: [qualify('w3', 'q-notarzt', { excluded: true })] },
      ['q-notarzt'],
    );

    expect(conflicted[0]).toMatchObject({
      value: 'Bereitschaft',
      note: 'Ausgeschlossen: Nicht-Arzt',
    });
  });

  it('treats an exclusion as the stronger reason when both problems apply', () => {
    const { conflicted } = build(
      {
        w1: [
          qualify('w1', 'q-rad', { mandatory: true }),
          qualify('w1', 'q-notarzt', { excluded: true }),
        ],
      },
      ['q-notarzt'],
    );

    expect(conflicted[0].note).toBe('Ausgeschlossen: Nicht-Arzt');
  });

  it('ignores preferred-only requirements', () => {
    const { allowed, conflicted } = build(
      { w1: [qualify('w1', 'q-rad')] },
      [],
    );

    expect(allowed.map((option) => option.value)).toContain('Röntgen Früh');
    expect(conflicted).toEqual([]);
  });

  it('puts nothing into the conflict group while the qualification data is loading', () => {
    const { allowed, conflicted } = build(
      { w1: [qualify('w1', 'q-rad', { mandatory: true })] },
      [],
      false,
    );

    expect(allowed).toHaveLength(3);
    expect(conflicted).toEqual([]);
  });
});
