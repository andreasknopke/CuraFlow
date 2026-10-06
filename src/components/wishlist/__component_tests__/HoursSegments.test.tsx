import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import HoursSegments, { HOURS_TONE_CLASSES } from '@/components/wishlist/HoursSegments';
import type { HoursSegment } from '@/components/wishlist/wishlistHours';

const SEGMENTS: HoursSegment[] = [
  { key: 'worked', text: '35h', tone: 'worked' },
  { key: 'planned', text: '+10h', tone: 'planned' },
  { key: 'wished', text: '+5h', tone: 'wished' },
];

describe('HoursSegments', () => {
  it('renders every segment', () => {
    render(<HoursSegments segments={SEGMENTS} testId="hours" />);

    expect(screen.getByTestId('hours')).toHaveTextContent('35h+10h+5h');
  });

  it('colours worked grey, planned dark green and wished light green', () => {
    render(<HoursSegments segments={SEGMENTS} testId="hours" />);

    const tones = Array.from(screen.getByTestId('hours').querySelectorAll('[data-tone]'));

    expect(tones.map((node) => node.getAttribute('data-tone'))).toEqual(['worked', 'planned', 'wished']);
    expect(tones[0]).toHaveClass(HOURS_TONE_CLASSES.worked, 'text-slate-500');
    expect(tones[1]).toHaveClass(HOURS_TONE_CLASSES.planned, 'text-emerald-700');
    expect(tones[2]).toHaveClass(HOURS_TONE_CLASSES.wished, 'text-emerald-400');
  });

  it('wraps the segments in muted parentheses on request', () => {
    render(<HoursSegments segments={SEGMENTS} testId="hours" parentheses />);

    expect(screen.getByTestId('hours')).toHaveTextContent('(35h+10h+5h)');
  });
});
