import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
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
