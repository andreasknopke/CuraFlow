// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { buildPoolTimeslotOptions, CUSTOM_TIMESLOT_OPTION_ID } from '@/components/schedule/poolTimeslotOptions';

const SLOTS = [
  { id: 'ts-frueh', label: 'Früh', start_time: '07:00:00', end_time: '15:00:00' },
  { id: 'ts-spaet', label: 'Spät', start_time: '15:00:00', end_time: '23:00:00' },
];

describe('buildPoolTimeslotOptions', () => {
  it('maps every rotation timeslot and appends the "Individuell" entry last', () => {
    const options = buildPoolTimeslotOptions(SLOTS);

    expect(options.map((o) => o.label)).toEqual(['Früh', 'Spät', 'Individuell']);
    expect(options[2].id).toBe(CUSTOM_TIMESLOT_OPTION_ID);
    expect(options[2].isCustomOption).toBe(true);
  });

  it('keeps the configured slots read-only (no per-slot customizing)', () => {
    const options = buildPoolTimeslotOptions(SLOTS);

    expect(options[0].canCustomize).toBe(false);
    expect(options[0].slotStartMinutes).toBe(7 * 60);
    expect(options[0].slotEndMinutes).toBe(15 * 60);
    expect(options[0].timeRange).toBe('07:00-15:00');
  });

  it('gives "Individuell" the whole day so any time can be entered', () => {
    const custom = buildPoolTimeslotOptions(SLOTS)[2];

    expect(custom.canCustomize).toBe(true);
    expect(custom.slotStartMinutes).toBe(0);
    expect(custom.slotEndMinutes).toBe(24 * 60);
  });

  it('seeds the "Individuell" defaults from the first configured slot', () => {
    const custom = buildPoolTimeslotOptions(SLOTS)[2];

    expect(custom.effectiveStartMinutes).toBe(7 * 60);
    expect(custom.effectiveEndMinutes).toBe(15 * 60);
  });

  it('falls back to a 07:00–15:30 default when no slot is configured', () => {
    const options = buildPoolTimeslotOptions([]);

    expect(options).toHaveLength(1);
    expect(options[0].effectiveStartMinutes).toBe(7 * 60);
    expect(options[0].effectiveEndMinutes).toBe((15 * 60) + 30);
  });

  it('treats an overnight slot as ending on the next day', () => {
    const options = buildPoolTimeslotOptions([
      { id: 'ts-nacht', label: 'Nacht', start_time: '23:00:00', end_time: '07:00:00' },
    ]);

    expect(options[0].slotEndMinutes).toBe((24 + 7) * 60);
  });
});
