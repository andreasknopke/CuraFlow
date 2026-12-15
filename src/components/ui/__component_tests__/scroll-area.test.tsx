// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { StickyHorizontalScrollbar } from '@/components/ui/sticky-horizontal-scrollbar';

/**
 * Regression: Radix wraps scroll content in `display: table; min-width: 100%`.
 * That wrapper grows to the max-content width of nowrap/truncated text, so a
 * long mobile card subtitle pushed the whole scroll area wider than the phone
 * viewport. The viewport must override the wrapper to a block box.
 */
describe('ScrollArea content wrapper', () => {
  it('overrides the Radix table wrapper in ScrollArea', () => {
    const { container } = render(
      <ScrollArea>
        <div>Inhalt</div>
      </ScrollArea>,
    );

    const viewport = container.querySelector('[data-radix-scroll-area-viewport]');
    expect(viewport).not.toBeNull();
    expect(viewport?.className).toContain('[&>div]:!block');
  });

  it('overrides the Radix table wrapper in StickyHorizontalScrollbar', () => {
    const { container } = render(
      <StickyHorizontalScrollbar>
        <div>Inhalt</div>
      </StickyHorizontalScrollbar>,
    );

    const viewport = container.querySelector('[data-radix-scroll-area-viewport]');
    expect(viewport).not.toBeNull();
    expect(viewport?.className).toContain('[&>div]:!block');
  });
});
