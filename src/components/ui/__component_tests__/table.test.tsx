// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

/**
 * Pinned table viewport contract.
 *
 * The `scroll` mode decides which element owns the scrollport:
 *  - "auto"   → legacy: the wrapper is an unbounded overflow container.
 *  - "region" → the wrapper is a bounded scroll region (pinned header + frozen columns).
 *  - "page"   → the wrapper has no overflow; an ancestor (window/dialog) scrolls.
 *
 * In "region"/"page" modes the header pins automatically; "auto" leaves every
 * table byte-identical to before. `pin="left"` freezes a column.
 */
function renderTable(
  tableProps: React.ComponentProps<typeof Table> = {},
  { sticky, pin }: { sticky?: boolean; pin?: 'left' } = {},
) {
  return render(
    <Table {...tableProps}>
      <TableHeader sticky={sticky}>
        <TableRow>
          <TableHead pin={pin}>Name</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell pin={pin}>Alice</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
}

function getWrapper(container: HTMLElement): HTMLElement {
  const table = container.querySelector('table');
  if (!table || !table.parentElement) {
    throw new Error('table wrapper not found');
  }
  return table.parentElement;
}

describe('Table — scroll modes', () => {
  it('defaults to the legacy unbounded overflow wrapper (no behaviour change)', () => {
    const { container } = renderTable();
    const wrapper = getWrapper(container);
    expect(wrapper.className).toContain('overflow-auto');
    expect(wrapper.className).not.toContain('table-scroll-region');
    expect(container.querySelector('thead')!.className).not.toContain('table-sticky-head');
  });

  it('"region" owns a bounded scrollport and pins the header', () => {
    const { container } = renderTable({ scroll: 'region' });
    const wrapper = getWrapper(container);
    expect(wrapper.className).toContain('table-scroll-region');
    expect(wrapper.className).not.toContain('overflow-auto');
    expect(container.querySelector('thead')!.className).toContain('table-sticky-head');
  });

  it('"page" removes the wrapper overflow so the page can own the scrollport', () => {
    const { container } = renderTable({ scroll: 'page' });
    const wrapper = getWrapper(container);
    expect(wrapper.className).not.toContain('overflow-auto');
    expect(wrapper.className).not.toContain('table-scroll-region');
    expect(container.querySelector('thead')!.className).toContain('table-sticky-head');
  });

  it('keeps caller layout classes supplied via wrapperClassName', () => {
    const { container } = renderTable({
      scroll: 'region',
      wrapperClassName: 'max-h-[400px] border',
    });
    expect(getWrapper(container).className).toContain('max-h-[400px]');
  });
});

describe('TableHeader — explicit sticky override', () => {
  it('pins even in the legacy "auto" mode when sticky is requested', () => {
    const { container } = renderTable({}, { sticky: true });
    expect(container.querySelector('thead')!.className).toContain('table-sticky-head');
  });
});

describe('frozen columns (pin="left")', () => {
  it('marks a pinned header cell and body cell', () => {
    const { container } = renderTable({ scroll: 'region' }, { pin: 'left' });
    expect(container.querySelector('th')!.className).toContain('table-pin-left');
    expect(container.querySelector('td')!.className).toContain('table-pin-left');
  });

  it('leaves unpinned cells untouched', () => {
    const { container } = renderTable({ scroll: 'region' });
    expect(container.querySelector('th')!.className).not.toContain('table-pin-left');
    expect(container.querySelector('td')!.className).not.toContain('table-pin-left');
  });
});
