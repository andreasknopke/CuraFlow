import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd';
import DraggableShift from '@/components/schedule/DraggableShift';
import type { Doctor, ShiftEntry } from '@/types';

const makeDoctor = (overrides: Partial<Doctor> = {}): Doctor => ({
  id: 'doc-1',
  name: 'Sandra Müller',
  initials: 'SM',
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 0,
  is_active: true,
  created_date: '2024-01-01',
  updated_date: '2024-01-01',
  ...overrides,
});

const makeShift = (overrides: Partial<ShiftEntry> = {}): ShiftEntry => ({
  id: 'sh-1',
  doctor_id: 'doc-1',
  date: '2026-07-06',
  position: 'Notaufnahme',
  is_free_text: false,
  order: 0,
  created_date: '2024-01-01',
  updated_date: '2024-01-01',
  ...overrides,
});

const handleDragEnd = (_result: DropResult): void => {};

function renderShift(props: Partial<ComponentProps<typeof DraggableShift>> = {}) {
  return render(
    <DragDropContext onDragEnd={handleDragEnd}>
      <Droppable droppableId="cell-1">
        {(provided) => (
          <div ref={provided.innerRef} {...provided.droppableProps}>
            <DraggableShift shift={makeShift()} doctor={makeDoctor()} index={0} {...props} />
          </div>
        )}
      </Droppable>
    </DragDropContext>
  );
}

describe('DraggableShift', () => {
  it('renders the chip label in compact mode', () => {
    renderShift({ displayMode: 'compact', compactLabel: 'SM' });
    expect(screen.getByTestId('schedule-shift-sh-1')).toBeInTheDocument();
    expect(screen.getByText('SM')).toBeInTheDocument();
    expect(screen.queryByText('Sandra Müller')).not.toBeInTheDocument();
  });

  it('shows the Dienst, Zeitfenster and time in the hover text', () => {
    renderShift({ compactLabel: 'SM', hoverTitle: 'RFr · Früh · 7-14' });

    expect(screen.getByTestId('schedule-shift-sh-1')).toHaveAttribute(
      'title',
      'RFr · Früh · 7-14',
    );
  });

  it('keeps the hover text readable next to the other tooltip lines', () => {
    renderShift({
      compactLabel: 'SM',
      hoverTitle: 'RFr · Früh · 7-14',
      tisowareDescription: 'Krank ohne AU-Bescheinigung',
    });

    expect(screen.getByTestId('schedule-shift-sh-1').getAttribute('title'))
      .toBe('RFr · Früh · 7-14\nKrank ohne AU-Bescheinigung');
  });

  it('renders the full name and the Kürzel handle in full mode', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM' });
    expect(screen.getByText('Sandra Müller')).toBeInTheDocument();
    expect(screen.getByText('SM')).toBeInTheDocument();
  });

  it('renders a custom nameLabel instead of the doctor name', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', nameLabel: 'Müller' });
    expect(screen.getByText('Müller')).toBeInTheDocument();
    expect(screen.queryByText('Sandra Müller')).not.toBeInTheDocument();
  });

  it('applies the fitted font size to the name label', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', nameLabel: 'Sandra Müller', nameFontSize: 10 });
    const name = screen.getByText('Sandra Müller');
    expect(name.style.fontSize).toBe('10px');
  });

  it('hides the Kürzel handle when hideHandle is set', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', nameLabel: 'Sandra Müller', hideHandle: true });
    expect(screen.getByText('Sandra Müller')).toBeInTheDocument();
    expect(screen.queryByText('SM')).not.toBeInTheDocument();
  });

  it('fills the cell height in adaptive single-shift mode (fillHeight)', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', fillHeight: true });
    expect(screen.getByTestId('schedule-shift-sh-1').style.height).toBe('100%');
  });

  it('is content-sized when fillHeight is off so stacked name bars grow the cell', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', nameLabel: 'Sandra Müller', fillHeight: false });
    const bar = screen.getByTestId('schedule-shift-sh-1');
    expect(bar.style.height).not.toBe('100%');
    expect(bar.style.minHeight).not.toBe('');
  });

  it('shares the row width in flexible full mode (multi-staff side-by-side)', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', nameLabel: 'Sandra Müller', flexibleWidth: true });
    const bar = screen.getByTestId('schedule-shift-sh-1');
    expect(bar.style.flex).toBe('1 1 0px');
    expect(bar.style.minWidth).toBe('0');
  });

  it('keeps full-width layout when flexibleWidth is off', () => {
    renderShift({ displayMode: 'full', compactLabel: 'SM', nameLabel: 'Sandra Müller' });
    const bar = screen.getByTestId('schedule-shift-sh-1');
    expect(bar.style.width).toBe('100%');
  });
});

/**
 * The time on a chip carries planning information (when does this person
 * work?), so it has to stay readable. It used to render at 7 px with an extra
 * 60 % opacity, which was too small and too faint on a ward monitor.
 */
describe('DraggableShift time label legibility', () => {
  function timeLabel(container: HTMLElement): HTMLElement {
    const el = container.querySelector('[data-testid="shift-time-label"]');
    if (!el) throw new Error('time label not found');
    return el as HTMLElement;
  }

  it('renders the time at a legible size in compact mode', () => {
    const { container } = renderShift({
      displayMode: 'compact',
      compactLabel: 'SM',
      timeLabelOverride: '08:00–15:30',
    });

    const label = timeLabel(container);
    const size = parseFloat(label.style.fontSize);
    expect(size).toBeGreaterThanOrEqual(9);
  });

  it('inherits the chip foreground instead of a fixed slate shade', () => {
    const { container } = renderShift({
      displayMode: 'compact',
      compactLabel: 'SM',
      timeLabelOverride: '08:00–15:30',
    });

    const label = timeLabel(container);
    // A fixed shade breaks one of the two themes: light text on a light chip in
    // dark mode, or dark text on a dark chip. Inheriting the chip colour keeps
    // the time readable in both.
    expect(label.className).not.toContain('opacity-60');
    expect(label.className).not.toMatch(/text-slate-[0-9]/);
    expect(label.className).toContain('opacity-80');
  });

  it('renders the time at a legible size in full mode', () => {
    const { container } = renderShift({
      displayMode: 'full',
      compactLabel: 'SM',
      timeLabelOverride: '08:00–15:30',
    });

    const label = timeLabel(container);
    expect(parseFloat(label.style.fontSize)).toBeGreaterThanOrEqual(9);
  });

  it('keeps a deviation highlighted instead of muted', () => {
    const { container } = renderShift({
      displayMode: 'compact',
      compactLabel: 'SM',
      timeLabelOverride: '08:00–15:30',
      timeLabelDeviation: true,
    });

    const label = timeLabel(container);
    expect(label.className).toContain('text-red-600');
    expect(label.className).toContain('font-semibold');
  });

  describe('marker', () => {
    it('renders the marker as a badge', () => {
      renderShift({ compactLabel: 'SM', marker: '🌙' });
      expect(screen.getByTestId('shift-marker-badge')).toHaveTextContent('🌙');
    });

    it('opens the marker menu on right click and reports the choice', async () => {
      const user = userEvent.setup();
      const onMarkerChange = vi.fn();
      renderShift({ compactLabel: 'SM', marker: '🌙', onMarkerChange });

      fireEvent.contextMenu(screen.getByTestId('schedule-shift-sh-1'));
      await user.click(await screen.findByTestId('shift-marker-option-Sonne'));

      expect(onMarkerChange).toHaveBeenCalledWith('☀️');
    });

    it('offers no marker menu without a change handler (read-only chip)', () => {
      renderShift({ compactLabel: 'SM' });

      fireEvent.contextMenu(screen.getByTestId('schedule-shift-sh-1'));

      expect(screen.queryByTestId('shift-marker-menu')).not.toBeInTheDocument();
    });

    it('shows twenty markers without any meaning printed next to them', async () => {
      const onMarkerChange = vi.fn();
      renderShift({ compactLabel: 'SM', onMarkerChange });

      fireEvent.contextMenu(screen.getByTestId('schedule-shift-sh-1'));
      const grid = await screen.findByTestId('shift-marker-grid');

      expect(grid.querySelectorAll('button')).toHaveLength(20);
      // The palette is the planner's own vocabulary, so it carries no legend.
      expect(grid).toHaveTextContent(/^[^A-Za-zÄÖÜäöü]*$/);
    });
  });
});
