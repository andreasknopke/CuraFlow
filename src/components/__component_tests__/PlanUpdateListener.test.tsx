// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import PlanUpdateListener from '@/components/PlanUpdateListener';
import { createTestQueryClient } from '@/test-utils/renderWithProviders';
import { getRealtimeClientId } from '@/lib/realtimeClientId';

type Listener = (event: MessageEvent) => void;

class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readyState = 1;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }

  removeEventListener(name: string, listener: Listener) {
    this.listeners.set(name, (this.listeners.get(name) ?? []).filter((l) => l !== listener));
  }

  close() {
    this.readyState = 2;
  }

  emit(name: string, data: unknown) {
    const event = new MessageEvent(name, { data: JSON.stringify(data) });
    for (const listener of this.listeners.get(name) ?? []) listener(event);
  }
}

vi.mock('@/api/client', () => ({
  api: {
    baseURL: '',
    getToken: () => 'test-token',
  },
}));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    token: 'test-token',
    user: { id: 'u1', email: 'planner@example.com' },
  }),
}));

vi.mock('@/components/dbTokenStorage', () => ({
  getActiveDbToken: () => null,
}));

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), error: vi.fn() },
}));

const openStream = () => {
  const stream = FakeEventSource.instances.at(-1);
  if (!stream) throw new Error('realtime stream was not opened');
  return stream;
};

const renderListener = (queryClient = createTestQueryClient()) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  render(<PlanUpdateListener isAuthenticated user={{ email: 'planner@example.com' }} />, { wrapper });
  return queryClient;
};

const emitPlanUpdate = (stream: FakeEventSource, payload: Record<string, unknown>) => {
  act(() => {
    stream.emit('plan-update', payload);
    vi.advanceTimersByTime(400);
  });
};

describe('PlanUpdateListener — own write echo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('skips the shift list invalidation for a write of this tab', () => {
    const queryClient = renderListener();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    emitPlanUpdate(openStream(), {
      entity: 'ShiftEntry',
      action: 'create',
      originClientId: getRealtimeClientId(),
    });

    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['shifts'] });
  });

  it('invalidates the shift list for another client’s write', () => {
    const queryClient = renderListener();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    emitPlanUpdate(openStream(), {
      entity: 'ShiftEntry',
      action: 'create',
      originClientId: 'another-tab',
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['shifts'] });
  });

  it('keeps other entities of an own write invalidated', () => {
    const queryClient = renderListener();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    emitPlanUpdate(openStream(), {
      entity: 'WishRequest',
      action: 'update',
      originClientId: getRealtimeClientId(),
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['wishes'] });
  });
});
