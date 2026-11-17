import { describe, expect, it } from 'vitest';

import {
  DEFAULT_STAFF_PLAN_CHIP_LABEL_MODE,
  STAFF_PLAN_CHIP_LABEL_OPTIONS,
  STAFF_PLAN_CHIP_LABEL_STORAGE_KEY,
  readStaffPlanChipLabelMode,
  resolveStaffPlanChipLabel,
  writeStaffPlanChipLabelMode,
} from '@/utils/staffPlanChipLabel';
import type { PreferenceStorage } from '@/utils/scheduleTimeDisplay';

/** In-memory storage so the tests never touch a real DOM. */
const createStorage = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  const storage: PreferenceStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
  return { storage, data };
};

describe('STAFF_PLAN_CHIP_LABEL_OPTIONS', () => {
  it('offers exactly the three label kinds, abbreviation first', () => {
    expect(STAFF_PLAN_CHIP_LABEL_OPTIONS).toEqual([
      { value: 'abbreviation', label: 'Dienstkürzel' },
      { value: 'timeslot', label: 'Zeitfenster' },
      { value: 'time', label: 'Genaue Zeit' },
    ]);
  });
});

describe('resolveStaffPlanChipLabel', () => {
  const base = { abbreviation: 'RFr', timeslotLabel: 'Früh', timeRange: '07:00-14:00' };

  it('shows the service label in abbreviation mode', () => {
    expect(resolveStaffPlanChipLabel({ ...base, mode: 'abbreviation' })).toBe('RFr');
  });

  it('shows the Zeitfenster name in timeslot mode', () => {
    expect(resolveStaffPlanChipLabel({ ...base, mode: 'timeslot' })).toBe('Früh');
  });

  it('shows the exact window in time mode', () => {
    expect(resolveStaffPlanChipLabel({ ...base, mode: 'time' })).toBe('07:00-14:00');
  });

  it('shows the abbreviation when the window is only the automatic placeholder', () => {
    // Every workplace is seeded with a slot called "Standard" (07:00-15:30), so
    // a rotation that was never given its own windows reported "Standard" as
    // its label. The chip replaces the code with a detail, so with no real
    // detail the code is the only useful label.
    expect(resolveStaffPlanChipLabel({
      mode: 'timeslot',
      abbreviation: 'S1',
      timeslotLabel: 'Standard',
      timeRange: '07:00-15:30',
    })).toBe('S1');
  });

  it('ignores the placeholder in every casing the data can carry', () => {
    for (const label of ['Standard', 'standard', ' STANDARD ']) {
      expect(resolveStaffPlanChipLabel({
        mode: 'timeslot',
        abbreviation: 'CT',
        timeslotLabel: label,
        timeRange: '07:00-15:30',
      })).toBe('CT');
    }
  });

  it('still shows a real window name in timeslot mode', () => {
    expect(resolveStaffPlanChipLabel({
      ...base,
      mode: 'timeslot',
      timeslotLabel: 'Saal 1',
    })).toBe('Saal 1');
  });

  it('falls back to the abbreviation when the wanted value is missing', () => {
    // A service without a Zeitfenster must stay identifiable, not go blank.
    expect(resolveStaffPlanChipLabel({
      mode: 'timeslot',
      abbreviation: 'SP',
      timeslotLabel: null,
      timeRange: null,
    })).toBe('SP');
    expect(resolveStaffPlanChipLabel({
      mode: 'time',
      abbreviation: 'SP',
      timeslotLabel: null,
      timeRange: null,
    })).toBe('SP');
  });

  it('still carries the time when only the Zeitfenster name is known', () => {
    expect(resolveStaffPlanChipLabel({
      mode: 'time',
      abbreviation: 'SP',
      timeslotLabel: 'Spät',
      timeRange: null,
    })).toBe('Spät');
  });

  it('keeps the absence code in every mode', () => {
    for (const mode of ['abbreviation', 'timeslot', 'time'] as const) {
      expect(resolveStaffPlanChipLabel({ mode, abbreviation: 'U' })).toBe('U');
    }
  });
});

describe('readStaffPlanChipLabelMode', () => {
  it('defaults to the abbreviation when nothing is stored', () => {
    expect(readStaffPlanChipLabelMode(undefined, createStorage().storage)).toBe('abbreviation');
    expect(DEFAULT_STAFF_PLAN_CHIP_LABEL_MODE).toBe('abbreviation');
  });

  it('returns the stored mode', () => {
    const { storage } = createStorage({
      [STAFF_PLAN_CHIP_LABEL_STORAGE_KEY]: JSON.stringify('timeslot'),
    });

    expect(readStaffPlanChipLabelMode(undefined, storage)).toBe('timeslot');
  });

  it('prefers the profile value over the local mirror', () => {
    // The profile is what makes the choice follow the user to another device.
    const { storage } = createStorage({
      [STAFF_PLAN_CHIP_LABEL_STORAGE_KEY]: JSON.stringify('timeslot'),
    });

    expect(readStaffPlanChipLabelMode('time', storage)).toBe('time');
  });

  it('ignores an unknown profile value and uses the stored one', () => {
    const { storage } = createStorage({
      [STAFF_PLAN_CHIP_LABEL_STORAGE_KEY]: JSON.stringify('time'),
    });

    expect(readStaffPlanChipLabelMode('duration', storage)).toBe('time');
    expect(readStaffPlanChipLabelMode(null, storage)).toBe('time');
  });

  it('ignores an unknown or corrupt value', () => {
    expect(readStaffPlanChipLabelMode(undefined, createStorage({
      [STAFF_PLAN_CHIP_LABEL_STORAGE_KEY]: JSON.stringify('duration'),
    }).storage)).toBe('abbreviation');
    expect(readStaffPlanChipLabelMode(undefined, createStorage({
      [STAFF_PLAN_CHIP_LABEL_STORAGE_KEY]: '{not json',
    }).storage)).toBe('abbreviation');
  });

  it('works without any storage', () => {
    expect(readStaffPlanChipLabelMode(undefined, null)).toBe('abbreviation');
  });
});

describe('writeStaffPlanChipLabelMode', () => {
  it('stores the mode under its own key', () => {
    const { storage, data } = createStorage();

    writeStaffPlanChipLabelMode('time', storage);

    expect(JSON.parse(data.get(STAFF_PLAN_CHIP_LABEL_STORAGE_KEY) ?? 'null')).toBe('time');
  });

  it('ignores a failing storage instead of throwing', () => {
    const broken: PreferenceStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota'); },
    };

    expect(() => { writeStaffPlanChipLabelMode('time', broken); }).not.toThrow();
  });
});
