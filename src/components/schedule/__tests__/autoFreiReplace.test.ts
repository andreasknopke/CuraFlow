// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AUTO_FREI_AUTO_REPLACE_SETTING_KEY,
  answerToDecision,
  decideAutoFreiReplace,
  findAutoFreiReplaceRequest,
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

describe('findAutoFreiReplaceRequest', () => {
  // 2026-12-07 is a Monday, so the next working day is Tuesday the 8th.
  const dateStr = '2026-12-07';
  const doctorId = 'd1';

  it('returns null for a workplace without auto-off', () => {
    expect(findAutoFreiReplaceRequest({
      doctorId,
      dateStr,
      position: 'Spätdienst',
      shifts: [],
      workplaces: [{ name: 'Spätdienst', auto_off: false }],
    })).toBeNull();
  });

  it('returns null when the next working day is free', () => {
    expect(findAutoFreiReplaceRequest({
      doctorId,
      dateStr,
      position: 'Spätdienst',
      shifts: [],
      workplaces: [{ name: 'Spätdienst', auto_off: true }],
    })).toBeNull();
  });

  it('names the entry that auto-Frei would replace', () => {
    const request = findAutoFreiReplaceRequest({
      doctorId,
      dateStr,
      position: 'Spätdienst',
      shifts: [{ id: 's2', date: '2026-12-08', doctor_id: doctorId, position: 'Frühdienst' }],
      workplaces: [{ name: 'Spätdienst', auto_off: true }],
    });

    expect(request).toEqual({ date: '2026-12-08', position: 'Frühdienst' });
  });

  it('does not ask when the next day already is "Frei"', () => {
    expect(findAutoFreiReplaceRequest({
      doctorId,
      dateStr,
      position: 'Spätdienst',
      shifts: [{ id: 's2', date: '2026-12-08', doctor_id: doctorId, position: 'Frei' }],
      workplaces: [{ name: 'Spätdienst', auto_off: true }],
    })).toBeNull();
  });

  it('ignores entries of other employees', () => {
    expect(findAutoFreiReplaceRequest({
      doctorId,
      dateStr,
      position: 'Spätdienst',
      shifts: [{ id: 's2', date: '2026-12-08', doctor_id: 'd2', position: 'Frühdienst' }],
      workplaces: [{ name: 'Spätdienst', auto_off: true }],
    })).toBeNull();
  });
});

describe('decideAutoFreiReplace', () => {
  const conflict = { date: '2026-12-08', position: 'Frühdienst' };

  it('proceeds without asking when there is nothing to replace', async () => {
    const ask = vi.fn();
    await expect(decideAutoFreiReplace({ conflict: null, autoReplace: false, ask }))
      .resolves.toEqual({ proceed: true, replace: true });
    expect(ask).not.toHaveBeenCalled();
  });

  it('proceeds without asking when the replacement is auto-approved', async () => {
    const ask = vi.fn();
    await expect(decideAutoFreiReplace({ conflict, autoReplace: true, ask }))
      .resolves.toEqual({ proceed: true, replace: true });
    expect(ask).not.toHaveBeenCalled();
  });

  it('writes nothing on "Abbrechen"', async () => {
    const ask = vi.fn(() => Promise.resolve<'cancel'>('cancel'));
    await expect(decideAutoFreiReplace({ conflict, autoReplace: false, ask }))
      .resolves.toEqual({ proceed: false, replace: false });
    expect(ask).toHaveBeenCalledWith(conflict);
  });

  it('keeps the next day on "Nein"', async () => {
    const ask = vi.fn(() => Promise.resolve<'no'>('no'));
    await expect(decideAutoFreiReplace({ conflict, autoReplace: false, ask }))
      .resolves.toEqual({ proceed: true, replace: false });
  });

  it('maps the raw answers onto the write decision', () => {
    expect(answerToDecision('yes')).toEqual({ proceed: true, replace: true });
    expect(answerToDecision('no')).toEqual({ proceed: true, replace: false });
    expect(answerToDecision('cancel')).toEqual({ proceed: false, replace: false });
  });
});
