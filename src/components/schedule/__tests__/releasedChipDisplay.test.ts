import { describe, expect, it } from 'vitest';

import {
  releasedChipTitlePart,
  releasedDestinationLabel,
} from '@/components/schedule/releasedChipDisplay';

describe('releasedDestinationLabel', () => {
  it('names Dienst and station', () => {
    expect(releasedDestinationLabel({
      released: true,
      released_position: 'Notaufnahme',
      released_tenant_name: 'Station Gyn',
    })).toBe('Notaufnahme · Station Gyn');
  });

  it('falls back to whichever part is known', () => {
    expect(releasedDestinationLabel({ released_tenant_name: 'Station Gyn' })).toBe('Station Gyn');
    expect(releasedDestinationLabel({ released_position: 'Notaufnahme' })).toBe('Notaufnahme');
    expect(releasedDestinationLabel({})).toBeNull();
  });
});

describe('releasedChipTitlePart', () => {
  it('returns null for a normal assignment', () => {
    expect(releasedChipTitlePart({ released: false, released_tenant_name: 'X' })).toBeNull();
    expect(releasedChipTitlePart({})).toBeNull();
  });

  it('names the destination when known', () => {
    expect(releasedChipTitlePart({
      released: true,
      released_position: 'Notaufnahme',
      released_tenant_name: 'Station Gyn',
    })).toBe('übernommen: Notaufnahme · Station Gyn');
  });

  it('keeps the generic note when the destination is unknown', () => {
    expect(releasedChipTitlePart({ released: true })).toBe('von der Station übernommen');
  });
});
