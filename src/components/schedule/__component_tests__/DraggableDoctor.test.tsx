/**
 * Sidebar card of the Wochenplan (ADR: staff list).
 *
 * The card body shows the name exactly as the board hands it over — that is how
 * "Nachname, Vorname" reaches the sidebar when the list is sorted by surname.
 * The component itself knows nothing about sort modes, so these tests pin the
 * contract: use `displayName` when present, otherwise fall back to the stored
 * name.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd';
import DraggableDoctor from '@/components/schedule/DraggableDoctor';
import type { Doctor } from '@/types';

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

const handleDragEnd = (_result: DropResult): void => {};

function renderDoctor(props: Partial<ComponentProps<typeof DraggableDoctor>> = {}) {
    return render(
        <DragDropContext onDragEnd={handleDragEnd}>
            <Droppable droppableId="sidebar">
                {(provided) => (
                    <div ref={provided.innerRef} {...provided.droppableProps}>
                        <DraggableDoctor doctor={makeDoctor()} index={0} compactLabel="SM" {...props} />
                    </div>
                )}
            </Droppable>
        </DragDropContext>,
    );
}

describe('DraggableDoctor', () => {
    it('shows the stored name when no display name is given', () => {
        renderDoctor();

        expect(screen.getByText('Sandra Müller')).toBeInTheDocument();
    });

    it('shows the display name the board hands over', () => {
        renderDoctor({ displayName: 'Müller, Sandra' });

        expect(screen.getByText('Müller, Sandra')).toBeInTheDocument();
        // The stored spelling must not also be rendered — the card has one name.
        expect(screen.queryByText('Sandra Müller')).not.toBeInTheDocument();
    });

    it('keeps the Kürzel badge independent of the display name', () => {
        renderDoctor({ displayName: 'Müller, Sandra' });

        expect(screen.getByTestId('schedule-sidebar-doctor-handle-doc-1')).toHaveTextContent('SM');
    });
});
