/**
 * `useAbsenceSuggestions` holt beide offenen Status in einer Anfrage.
 * Nur `pending` zu fragen war der Grund, warum ein gemerkter Antrag nach dem
 * „Merken“ im Dashboard aus dem Plan verschwand.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/api/client', () => ({ api, db: {} }));

import { useAbsenceSuggestions } from '@/components/schedule/useAbsenceSuggestions';

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

const notedRequest = {
  id: 'ar-1',
  source_tenant_doctor_id: 'doc-1',
  date: '2026-08-05',
  position: 'Urlaub',
  status: 'noted',
};

describe('useAbsenceSuggestions', () => {
  it('requests pending and noted in one call', async () => {
    api.request.mockResolvedValue({ requests: [] });

    renderHook(() => useAbsenceSuggestions(true), { wrapper: wrapper() });

    await waitFor(() => { expect(api.request).toHaveBeenCalledTimes(1); });
    expect(api.request).toHaveBeenCalledWith('/api/absence-requests?status=pending,noted');
  });

  it('keeps a noted request as a suggestion', async () => {
    api.request.mockResolvedValue({ requests: [notedRequest] });

    const { result } = renderHook(() => useAbsenceSuggestions(true), { wrapper: wrapper() });

    await waitFor(() => { expect(result.current).toHaveLength(1); });
    expect(result.current[0]).toMatchObject({ id: 'ar-1', position: 'Urlaub' });
  });

  it('does not fetch while the planner has the hints switched off', async () => {
    api.request.mockResolvedValue({ requests: [] });

    renderHook(() => useAbsenceSuggestions(false), { wrapper: wrapper() });

    // Kurz warten: eine deaktivierte Query darf gar nicht erst anfragen.
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(api.request).not.toHaveBeenCalled();
  });
});
