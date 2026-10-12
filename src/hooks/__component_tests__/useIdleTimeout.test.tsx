import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useIdleTimeout } from '../useIdleTimeout';

describe('useIdleTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('does nothing when disabled', () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout(false, onTimeout));

    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });

    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('fires the timeout after the default idle window without activity', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '');
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout(true, onTimeout));

    // 15 Minuten (Default) ohne Aktivität.
    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000);
    });

    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('respects a configured idle duration', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '2');
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout(true, onTimeout));

    act(() => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });

    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('resets the countdown on user activity', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '10');
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout(true, onTimeout));

    // Nach 9 Minuten Aktivität → Timer wird zurückgesetzt.
    act(() => {
      vi.advanceTimersByTime(9 * 60 * 1000);
      window.dispatchEvent(new Event('mousedown'));
    });

    // Weitere 9 Minuten: Gesamt 18 Minuten, aber wegen des Resets erst 9 nach
    // der letzten Aktivität → noch kein Timeout.
    act(() => {
      vi.advanceTimersByTime(9 * 60 * 1000);
    });
    expect(onTimeout).not.toHaveBeenCalled();

    // Erst nach insgesamt 10 Minuten Inaktivität seit dem Reset.
    act(() => {
      vi.advanceTimersByTime(1 * 60 * 1000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('falls back to the default when the env value is invalid', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', 'nicht-parsebar');
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout(true, onTimeout));

    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000);
    });

    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('uses a per-user minutes override instead of the env value', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '2');
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout(true, onTimeout, { minutes: 60 }));

    // 60-Minuten-Override: nach 2 Minuten noch kein Timeout.
    act(() => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });
    expect(onTimeout).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(58 * 60 * 1000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('suspends the timer while disabledUntil lies in the future', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '15');
    const onTimeout = vi.fn();
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    renderHook(() => useIdleTimeout(true, onTimeout, { disabledUntil: future }));

    // Innerhalb der Aussetzung (hier 60 Minuten) wird nicht abgemeldet.
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 - 1);
    });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('resumes the idle countdown when the suspension expires', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '15');
    const onTimeout = vi.fn();
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    renderHook(() => useIdleTimeout(true, onTimeout, { disabledUntil: future }));

    // Kurz vor Ablauf der Aussetzung: noch kein Timeout.
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 - 1);
    });
    expect(onTimeout).not.toHaveBeenCalled();

    // Nach Ablauf beginnt das 15-Minuten-Fenster von vorn.
    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000 + 1);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('accepts a Date object as suspension value', () => {
    vi.stubEnv('VITE_IDLE_TIMEOUT_MINUTES', '15');
    const onTimeout = vi.fn();
    const future = new Date(Date.now() + 60 * 60 * 1000);
    renderHook(() => useIdleTimeout(true, onTimeout, { disabledUntil: future }));

    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 - 1);
    });
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
