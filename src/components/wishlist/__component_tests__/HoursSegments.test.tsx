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

  describe('stacked layout', () => {
    const RATIO: HoursSegment[] = [
      { key: 'worked', text: '15h', tone: 'worked' },
      { key: 'target', text: '/40h', tone: 'target', glue: true },
    ];

    it('places the target under the scheduled hours with a rule, without slash or parentheses', () => {
      render(<HoursSegments segments={RATIO} testId="hours" layout="stacked" />);

      const root = screen.getByTestId('hours');
      expect(root).not.toHaveTextContent('/');
      expect(root).not.toHaveTextContent('(');
      expect(root.querySelector('[data-tone="worked"]')).toHaveTextContent('15h');
      expect(root.querySelector('[data-tone="target"]')).toHaveTextContent('40h');
      expect(root.querySelector('.border-t')).toBeInTheDocument();
    });

    it('falls back to a single bare line when no target is enabled', () => {
      render(<HoursSegments segments={SEGMENTS} testId="hours" layout="stacked" />);

      const root = screen.getByTestId('hours');
      expect(root).toHaveTextContent('35h+10h+5h');
      expect(root).not.toHaveTextContent('(');
      expect(root.querySelector('.border-t')).toBeNull();
    });
  });
});
