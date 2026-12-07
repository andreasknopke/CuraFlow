import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';

import {
  getTisowareImportMode,
  parseTisowareImportMode,
  TISOWARE_IMPORT_MODE_KEY,
} from '../utils/tisowareImportSettings.js';

describe('parseTisowareImportMode', () => {
  it('defaults to daily when the value is missing', () => {
    expect(parseTisowareImportMode(undefined)).toBe('daily');
    expect(parseTisowareImportMode(null)).toBe('daily');
    expect(parseTisowareImportMode('')).toBe('daily');
  });

  it('reads never case-insensitively and trimmed', () => {
    expect(parseTisowareImportMode('never')).toBe('never');
    expect(parseTisowareImportMode(' NEVER ')).toBe('never');
  });

  it('falls back to daily for unknown values', () => {
    expect(parseTisowareImportMode('weekly')).toBe('daily');
    expect(parseTisowareImportMode('false')).toBe('daily');
  });
});

describe('getTisowareImportMode', () => {
  it('reads the tenant SystemSetting row', async () => {
    const execute = vi.fn().mockResolvedValue([[{ value: 'never' }], []]);
    const tenantDb = { execute } as unknown as Pool;

    await expect(getTisowareImportMode(tenantDb)).resolves.toBe('never');
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('FROM SystemSetting'),
      [TISOWARE_IMPORT_MODE_KEY],
    );
  });

  it('returns daily when the setting row is absent', async () => {
    const tenantDb = { execute: vi.fn().mockResolvedValue([[], []]) } as unknown as Pool;
    await expect(getTisowareImportMode(tenantDb)).resolves.toBe('daily');
  });

  it('returns daily when the table does not exist yet', async () => {
    const tenantDb = {
      execute: vi.fn().mockRejectedValue(new Error("Table 'SystemSetting' doesn't exist")),
    } as unknown as Pool;

    await expect(getTisowareImportMode(tenantDb)).resolves.toBe('daily');
  });
});
