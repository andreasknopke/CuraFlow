import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

// ── Capture the options passed to useQuery ─────────────────────────────────
const queryCalls = vi.hoisted(() => ({ options: [] as Array<Record<string, unknown>> }));

vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: Record<string, unknown>) => {
    queryCalls.options.push(options);
    return { data: [], isLoading: false };
  },
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock('@/api/client', () => ({
  api: {},
  db: {
    SystemSetting: { list: vi.fn(async () => []) },
    Workplace: { list: vi.fn(async () => []) },
  },
}));

const tokenMock = vi.hoisted(() => ({ getActiveDbToken: vi.fn() }));

vi.mock('@/components/dbTokenStorage', () => ({
  getActiveDbToken: tokenMock.getActiveDbToken,
}));

import { useSectionConfig } from '@/components/settings/SectionConfigDialog';

describe('useSectionConfig', () => {
  beforeEach(() => {
    queryCalls.options.length = 0;
    tokenMock.getActiveDbToken.mockReset();
  });

  // The Layout calls this hook on every page, including /authlogin. Without a
  // tenant token the generic DB endpoint answers 403 (master-DB guard), so the
  // request must not be sent at all.
  it('does not query while no tenant token is active', () => {
    tokenMock.getActiveDbToken.mockReturnValue(null);

    renderHook(() => useSectionConfig());

    const options = queryCalls.options.at(-1);
    expect(options?.queryKey).toEqual(['systemSettings']);
    expect(options?.enabled).toBe(false);
  });

  it('queries once a tenant token is active', () => {
    tokenMock.getActiveDbToken.mockReturnValue('tenant-token');

    renderHook(() => useSectionConfig());

    const options = queryCalls.options.at(-1);
    expect(options?.enabled).toBe(true);
  });

  it('falls back to the default section names without data', () => {
    tokenMock.getActiveDbToken.mockReturnValue(null);

    const { result } = renderHook(() => useSectionConfig());

    expect(result.current.getSectionName('Dienste')).toBe('Dienste');
    expect(result.current.getSectionOrder().length).toBeGreaterThan(0);
  });
});
