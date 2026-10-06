// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { buildPoolTimeslotOptions } from '@/components/schedule/poolTimeslotOptions';

const SLOTS = [
  { id: 'ts-frueh', label: 'Früh', start_time: '07:00:00', end_time: '14:00:00' },
  { id: 'ts-spaet', label: 'Spät', start_time: '15:00:00', end_time: '23:00:00' },
];

describe('buildPoolTimeslotOptions', () => {
  it('maps every configured rotation timeslot, one option each', () => {
    const options = buildPoolTimeslotOptions(SLOTS);

    expect(options.map((o) => o.label)).toEqual(['Früh', 'Spät']);
    expect(options.map((o) => o.id)).toEqual(['ts-frueh', 'ts-spaet']);
  });

  it('makes every slot customizable so its times can be adjusted', () => {
    const options = buildPoolTimeslotOptions(SLOTS);

    expect(options.every((o) => o.canCustomize)).toBe(true);
  });

  it('exposes the slot times as default and as bounds', () => {
    const [frueh] = buildPoolTimeslotOptions(SLOTS);

    expect(frueh.timeRange).toBe('07:00-14:00');
    expect(frueh.slotStartMinutes).toBe(7 * 60);
    expect(frueh.slotEndMinutes).toBe(14 * 60);
    expect(frueh.effectiveStartMinutes).toBe(7 * 60);
    expect(frueh.effectiveEndMinutes).toBe(14 * 60);
  });

  it('has no "Individuell" pseudo-option', () => {
    const options = buildPoolTimeslotOptions(SLOTS);

    expect(options.some((o) => String(o.id).startsWith('__'))).toBe(false);
    expect(options.some((o) => o.label === 'Individuell')).toBe(false);
  });

  it('returns an empty list when the rotation has no timeslots', () => {
    expect(buildPoolTimeslotOptions([])).toEqual([]);
  });

  it('treats an overnight slot as ending on the next day', () => {
    const options = buildPoolTimeslotOptions([
      { id: 'ts-nacht', label: 'Nacht', start_time: '23:00:00', end_time: '07:00:00' },
    ]);

    expect(options[0].slotEndMinutes).toBe((24 + 7) * 60);
  });
});
