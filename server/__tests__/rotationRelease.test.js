import { describe, expect, it } from 'vitest';
import {
  releasePoolAssignment,
  returnReleasedPoolAssignment,
} from '../utils/rotationRelease.js';

/** Records statements and reports a configurable affectedRows count. */
function createMockDb(affectedRows = 1) {
  const calls = [];
  return {
    calls,
    async execute(sql, params = []) {
      calls.push({ sql, params });
      return [{ affectedRows }, []];
    },
  };
}

describe('releasePoolAssignment', () => {
  it('marks the assignment as released for the calling tenant', async () => {
    const db = createMockDb(1);

    const affected = await releasePoolAssignment(db, 'a-1', 'tenant-1');

    expect(affected).toBe(1);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toContain('UPDATE rotation_assignment');
    expect(db.calls[0].sql).toContain('released_at = CURRENT_TIMESTAMP(3)');
    expect(db.calls[0].params).toEqual(['tenant-1', 'a-1']);
  });

  it('only releases an assignment that is not already released', async () => {
    const db = createMockDb(1);

    await releasePoolAssignment(db, 'a-1', 'tenant-1');

    expect(db.calls[0].sql).toContain('released_at IS NULL');
  });

  it('reports 0 when nothing matched', async () => {
    const db = createMockDb(0);

    expect(await releasePoolAssignment(db, 'missing', 'tenant-1')).toBe(0);
  });
});

describe('returnReleasedPoolAssignment', () => {
  it('clears the release for the matching employee and date', async () => {
    const db = createMockDb(1);

    const affected = await returnReleasedPoolAssignment(db, {
      tenantId: 'tenant-1',
      employeeId: 'emp-9',
      date: '2026-10-06',
    });

    expect(affected).toBe(1);
    expect(db.calls[0].sql).toContain('SET released_at = NULL');
    expect(db.calls[0].params).toEqual(['tenant-1', 'emp-9', '2026-10-06']);
  });

  it('scopes the return to the tenant that released it', async () => {
    const db = createMockDb(1);

    await returnReleasedPoolAssignment(db, {
      tenantId: 'tenant-1',
      employeeId: 'emp-9',
      date: '2026-10-06',
    });

    expect(db.calls[0].sql).toContain('released_tenant_id = ?');
    expect(db.calls[0].sql).toContain('released_at IS NOT NULL');
  });

  it('does nothing when any input is missing', async () => {
    const db = createMockDb(1);

    expect(await returnReleasedPoolAssignment(db, { tenantId: null, employeeId: 'e', date: '2026-10-06' })).toBe(0);
    expect(await returnReleasedPoolAssignment(db, { tenantId: 't', employeeId: null, date: '2026-10-06' })).toBe(0);
    expect(await returnReleasedPoolAssignment(db, { tenantId: 't', employeeId: 'e', date: null })).toBe(0);
    expect(db.calls).toHaveLength(0);
  });

  it('reports 0 when the deleted shift had nothing to do with the pool', async () => {
    const db = createMockDb(0);

    expect(await returnReleasedPoolAssignment(db, {
      tenantId: 'tenant-1',
      employeeId: 'emp-local',
      date: '2026-10-06',
    })).toBe(0);
  });
});
