// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  AUTO_FREI_AUTO_REPLACE_SETTING_KEY,
  isAutoFreiAutoReplaceEnabled,
  readSessionAutoReplace,
  writeSessionAutoReplace,
} from '../autoFreiReplace';

describe('autoFreiReplace', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('exposes the tenant setting key', () => {
    expect(AUTO_FREI_AUTO_REPLACE_SETTING_KEY).toBe('auto_frei_auto_replace');
  });

  it('stays disabled when neither the tenant nor the session enabled it', () => {
    expect(isAutoFreiAutoReplaceEnabled({ settingValue: 'false', sessionAutoReplace: false })).toBe(false);
    expect(isAutoFreiAutoReplaceEnabled({ settingValue: undefined })).toBe(false);
    expect(isAutoFreiAutoReplaceEnabled({ settingValue: null })).toBe(false);
  });

  it('enables the replacement through the tenant setting', () => {
    expect(isAutoFreiAutoReplaceEnabled({ settingValue: 'true' })).toBe(true);
  });

  it('lets the session opt-in win over a disabled tenant setting', () => {
    expect(isAutoFreiAutoReplaceEnabled({ settingValue: 'false', sessionAutoReplace: true })).toBe(true);
  });

  it('round-trips the session opt-in through sessionStorage', () => {
    expect(readSessionAutoReplace()).toBe(false);
    writeSessionAutoReplace(true);
    expect(readSessionAutoReplace()).toBe(true);
    writeSessionAutoReplace(false);
    expect(readSessionAutoReplace()).toBe(false);
  });
});
