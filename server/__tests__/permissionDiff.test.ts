import { describe, expect, it, vi } from 'vitest';

// permissions.ts imports the master pool from server/index.ts, which resolves
// MySQL config and starts the HTTP server at module load. Mock it so the pure
// permission helpers stay unit-testable.
vi.mock('../index.js', () => ({ db: {} }));

import { diffPermissionChanges } from '../utils/permissions.js';

describe('diffPermissionChanges', () => {
  it('reports no change when both sides omit the key (absent means granted)', () => {
    expect(diffPermissionChanges(null, null)).toEqual({ granted: [], revoked: [] });
    expect(diffPermissionChanges('{}', {})).toEqual({ granted: [], revoked: [] });
  });

  it('reports a grant when a denial is lifted', () => {
    expect(diffPermissionChanges({ can_manage_users: false }, {}))
      .toEqual({ granted: ['can_manage_users'], revoked: [] });
  });

  it('reports a revocation when a key becomes denied', () => {
    expect(diffPermissionChanges({}, { can_manage_users: false }))
      .toEqual({ granted: [], revoked: ['can_manage_users'] });
  });

  it('parses stored permissions given as a JSON string', () => {
    expect(diffPermissionChanges('{"can_manage_users":false}', '{}'))
      .toEqual({ granted: ['can_manage_users'], revoked: [] });
  });

  it('handles several simultaneous grants and revocations', () => {
    const before = { can_manage_users: false, can_edit_schedule: true };
    const after = { can_manage_users: true, can_edit_schedule: false };

    expect(diffPermissionChanges(before, after)).toEqual({
      granted: ['can_manage_users'],
      revoked: ['can_edit_schedule'],
    });
  });

  it('treats null and undefined values as granted, not as denials', () => {
    expect(diffPermissionChanges({ can_manage_users: null }, {}))
      .toEqual({ granted: [], revoked: [] });
  });

  it('treats malformed stored JSON as no denials instead of throwing', () => {
    expect(diffPermissionChanges('not-json', {})).toEqual({ granted: [], revoked: [] });
  });

  it('ignores keys that are not permission keys', () => {
    expect(diffPermissionChanges({ some_other_flag: false }, {}))
      .toEqual({ granted: [], revoked: [] });
  });

  it('ignores non-object permission values', () => {
    expect(diffPermissionChanges('[]', { can_manage_users: false }))
      .toEqual({ granted: [], revoked: ['can_manage_users'] });
  });
});
