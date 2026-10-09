import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { applyAppBadge } from '../useAppBadge';

type BadgedNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

const nav = navigator as BadgedNavigator;

function clearBadgingApi() {
  Reflect.deleteProperty(nav, 'setAppBadge');
  Reflect.deleteProperty(nav, 'clearAppBadge');
}

describe('applyAppBadge', () => {
  beforeEach(() => {
    clearBadgingApi();
  });

  afterEach(() => {
    clearBadgingApi();
  });

  it('sets the badge with the given count', async () => {
    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    nav.setAppBadge = setAppBadge;

    await applyAppBadge(3);

    expect(setAppBadge).toHaveBeenCalledWith(3);
  });

  it('clears the badge at zero instead of setting it', async () => {
    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    const clearAppBadge = vi.fn().mockResolvedValue(undefined);
    nav.setAppBadge = setAppBadge;
    nav.clearAppBadge = clearAppBadge;

    await applyAppBadge(0);

    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it('does nothing when the Badging API is unavailable', async () => {
    await expect(applyAppBadge(5)).resolves.toBeUndefined();
  });

  it('swallows a rejected badge call', async () => {
    nav.setAppBadge = vi.fn().mockRejectedValue(new Error('denied'));

    await expect(applyAppBadge(2)).resolves.toBeUndefined();
  });
});
