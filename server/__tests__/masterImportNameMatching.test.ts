import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';

// The stammdat source DB is reached through createPool; mock it so the
// analysis can run against in-memory rows.
const stammdatRows: Record<string, unknown>[] = [];

vi.mock('mysql2/promise', () => ({
  createPool: () => ({
    query: async () => [stammdatRows, []],
    end: async () => {},
  }),
}));

const STAMMDAT_CONFIG = {
  host: 'localhost',
  port: 3306,
  user: 'user',
  password: 'password',
  database: 'mitarbeiter',
};

interface ExistingRow {
  id: string;
  last_name: string | null;
  first_name: string | null;
  payroll_id: string | null;
  email: string | null;
  stammdat_id: number | null;
}

function createDbPool(existing: ExistingRow[]): Pool {
  return {
    async execute() {
      return [existing, []];
    },
  } as unknown as Pool;
}

function stammdatRow(overrides: Record<string, unknown>) {
  return {
    id: 1,
    personalnummer: 1001,
    ma_arbeits_kst: 1,
    anrede: 'Frau',
    titel: null,
    vorname: 'Ulrike',
    nachname: 'Müller',
    beschaeftigt_als: 'Pflegefachkraft',
    kst: 'K1',
    kst_bez: 'Station 1',
    an_personal_gesendete_mail: null,
    von: '2024-01-01',
    bis: null,
    eintrittsmail_gesendet: 0,
    austrittsmail_gesendet: 0,
    ma_kst_anteil: 100,
    ...overrides,
  };
}

function makeRow(overrides: Partial<ExistingRow> & { id: string }): ExistingRow {
  return {
    last_name: null,
    first_name: null,
    payroll_id: null,
    email: null,
    stammdat_id: null,
    ...overrides,
  };
}

async function analyze(existing: ExistingRow[]) {
  const { analyzeStammdatImport } = await import('../utils/masterImport.js');
  return analyzeStammdatImport(createDbPool(existing), STAMMDAT_CONFIG);
}

describe('analyzeStammdatImport name matching', () => {
  it('treats a unique first+last name as exact match even with many same-surname colleagues', async () => {
    stammdatRows.length = 0;
    stammdatRows.push(stammdatRow({ vorname: 'Ulrike', nachname: 'Müller' }));

    const existing = [
      ...Array.from({ length: 30 }, (_, i) =>
        makeRow({ id: `m-${i}`, last_name: 'Müller', first_name: `Max ${i}` })
      ),
      makeRow({ id: 'target', last_name: 'Müller', first_name: 'Ulrike' }),
    ];

    const result = await analyze(existing);

    expect(result.exact_matches).toHaveLength(1);
    expect(result.exact_matches[0].existing_employee_id).toBe('target');
    expect(result.ambiguous).toHaveLength(0);
    expect(result.no_match).toHaveLength(0);
  });

  it('ignores middle names when matching given names', async () => {
    stammdatRows.length = 0;
    stammdatRows.push(stammdatRow({ vorname: 'Ulrike Marie', nachname: 'Müller' }));

    const result = await analyze([
      makeRow({ id: 'target', last_name: 'Müller', first_name: 'Ulrike' }),
    ]);

    expect(result.exact_matches).toHaveLength(1);
    expect(result.exact_matches[0].existing_employee_id).toBe('target');
    expect(result.ambiguous).toHaveLength(0);
  });

  it('matches when only the existing record carries the middle name', async () => {
    stammdatRows.length = 0;
    stammdatRows.push(stammdatRow({ vorname: 'Ulrike', nachname: 'Müller' }));

    const result = await analyze([
      makeRow({ id: 'target', last_name: 'Müller', first_name: 'Ulrike Marie' }),
    ]);

    expect(result.exact_matches).toHaveLength(1);
    expect(result.exact_matches[0].existing_employee_id).toBe('target');
  });

  it('treats a different first name as a new employee, not as ambiguous', async () => {
    stammdatRows.length = 0;
    stammdatRows.push(stammdatRow({ vorname: 'Ulrike', nachname: 'Müller' }));

    const result = await analyze([
      makeRow({ id: 'other', last_name: 'Müller', first_name: 'Bernd' }),
    ]);

    expect(result.no_match).toHaveLength(1);
    expect(result.ambiguous).toHaveLength(0);
    expect(result.exact_matches).toHaveLength(0);
  });

  it('reports ambiguous only when first and last name match multiple records', async () => {
    stammdatRows.length = 0;
    stammdatRows.push(stammdatRow({ vorname: 'Ulrike', nachname: 'Müller' }));

    const result = await analyze([
      makeRow({ id: 'a', last_name: 'Müller', first_name: 'Ulrike', payroll_id: '1' }),
      makeRow({ id: 'b', last_name: 'Müller', first_name: 'Ulrike', payroll_id: '2' }),
      makeRow({ id: 'c', last_name: 'Müller', first_name: 'Bernd' }),
    ]);

    expect(result.ambiguous).toHaveLength(1);
    expect(result.ambiguous[0].candidates?.map(c => c.id)).toEqual(['a', 'b']);
    expect(result.exact_matches).toHaveLength(0);
  });

  it('is case and whitespace insensitive for both names', async () => {
    stammdatRows.length = 0;
    stammdatRows.push(stammdatRow({ vorname: '  ulrike ', nachname: ' mÜLLER ' }));

    const result = await analyze([
      makeRow({ id: 'target', last_name: 'Müller', first_name: 'ULRIKE' }),
    ]);

    expect(result.exact_matches).toHaveLength(1);
    expect(result.exact_matches[0].existing_employee_id).toBe('target');
  });
});
