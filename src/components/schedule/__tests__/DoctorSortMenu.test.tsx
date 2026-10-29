// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import {
  DOCTOR_SORT_OPTIONS,
  DoctorSortSection,
  DoctorSortSubmenu,
  useDoctorOrderDialog,
} from '@/components/schedule/DoctorSortMenu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DOCTOR_SORT_MODES } from '@/types/schedule';

// The unit project runs without globals, so Testing Library cannot clean up on
// its own; without this, portals from an earlier test stay in the document.
afterEach(cleanup);

const doctors = [
  { id: 'd1', name: 'Anna Meyer', initials: 'AM', order: 1 },
  { id: 'd2', name: 'Bruno Kern', initials: 'BK', order: 2 },
] as never[];

describe('DOCTOR_SORT_OPTIONS', () => {
  it('offers every sort mode plus the personal order', () => {
    expect(DOCTOR_SORT_OPTIONS.map((option) => option.value)).toEqual([...DOCTOR_SORT_MODES]);
  });

  it('ends with the personal order, so the default stays on top', () => {
    expect(DOCTOR_SORT_OPTIONS.at(-1)).toEqual({
      value: 'custom',
      label: 'Individuell (eigene Reihenfolge)',
    });
  });
});

describe('useDoctorOrderDialog', () => {
  const setup = (overrides: Partial<Parameters<typeof useDoctorOrderDialog>[0]> = {}) => {
    const onCustomOrderChange = vi.fn();
    const onModeChange = vi.fn();
    const { result } = renderHook(() => useDoctorOrderDialog({
      doctors,
      customOrder: [],
      onCustomOrderChange,
      onModeChange,
      testIdPrefix: 'test',
      ...overrides,
    }));
    return { result, onCustomOrderChange, onModeChange };
  };

  it('exposes an opener and a dialog element', () => {
    const { result } = setup();

    expect(typeof result.current.openDialog).toBe('function');
    expect(result.current.dialog).toBeTruthy();
  });

  it('does not write anything until the dialog is saved', () => {
    const { result, onCustomOrderChange, onModeChange } = setup();

    result.current.openDialog();

    expect(onCustomOrderChange).not.toHaveBeenCalled();
    expect(onModeChange).not.toHaveBeenCalled();
  });
});

describe('DoctorSortSubmenu', () => {
  const renderSubmenu = (hasCustomOrder: boolean) => {
    const onModeChange = vi.fn();
    const onEditOrder = vi.fn();
    render(
      <MemoryRouter>
        <DropdownMenu defaultOpen>
          <DropdownMenuTrigger asChild>
            <button type="button">Ansicht anpassen</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Ansicht</DropdownMenuLabel>
            <DoctorSortSubmenu
              mode="order"
              onModeChange={onModeChange}
              hasCustomOrder={hasCustomOrder}
              onEditOrder={onEditOrder}
              testIdPrefix="test"
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </MemoryRouter>,
    );
    return { onModeChange, onEditOrder };
  };

  it('hides the options behind an arrow-out trigger, like the other view options', () => {
    renderSubmenu(false);

    const trigger = screen.getByText('Mitarbeiter sortieren');
    // A submenu trigger opens a nested menu; the options are not inline.
    expect(trigger.closest('[aria-haspopup="menu"]')).not.toBeNull();
    expect(screen.queryByTestId('test-doctor-sort-mode')).toBeNull();
  });
});

describe('DoctorSortSection', () => {
  const renderSection = (hasCustomOrder: boolean) => {
    const onModeChange = vi.fn();
    const onEditOrder = vi.fn();
    render(
      <MemoryRouter>
        <DropdownMenu defaultOpen>
          <DropdownMenuTrigger asChild>
            <button type="button">Ansicht anpassen</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DoctorSortSection
              mode="order"
              onModeChange={onModeChange}
              hasCustomOrder={hasCustomOrder}
              onEditOrder={onEditOrder}
              testIdPrefix="test"
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </MemoryRouter>,
    );
    return { onModeChange, onEditOrder };
  };

  it('shows the options inline, without an extra click', () => {
    renderSection(false);

    expect(screen.getByTestId('test-doctor-sort-mode')).toBeTruthy();
  });

  it('asks for an arrangement when choosing the mode for the first time', async () => {
    const user = userEvent.setup();
    const { onModeChange, onEditOrder } = renderSection(false);

    await user.click(screen.getByRole('menuitemradio', { name: /Individuell/ }));

    expect(onModeChange).toHaveBeenCalledWith('custom');
    expect(onEditOrder).toHaveBeenCalledOnce();
  });

  it('switches silently when an order already exists', async () => {
    const user = userEvent.setup();
    const { onModeChange, onEditOrder } = renderSection(true);

    await user.click(screen.getByRole('menuitemradio', { name: /Individuell/ }));

    expect(onModeChange).toHaveBeenCalledWith('custom');
    expect(onEditOrder).not.toHaveBeenCalled();
  });
});

describe('useDoctorOrderDialog — dialog layout', () => {
  const dialogDoctors = [
    { id: 'd1', name: 'Anna Meyer', initials: 'AM', order: 1 },
    { id: 'd2', name: 'Bruno Kern', initials: 'BK', order: 2 },
  ] as never[];

  /** Renders the hook's dialog opened, so its markup can be inspected. */
  const renderOpenDialog = (customOrder: string[] = []) => {
    const Harness = () => {
      const { openDialog, dialog } = useDoctorOrderDialog({
        doctors: dialogDoctors,
        customOrder,
        onCustomOrderChange: vi.fn(),
        onModeChange: vi.fn(),
        testIdPrefix: 'test',
      });
      return (
        <>
          <button type="button" onClick={openDialog}>open</button>
          {dialog}
        </>
      );
    };

    render(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>,
    );
  };

  it('reserves the vertical scrollbar so it never sits off-screen', async () => {
    const user = userEvent.setup();
    renderOpenDialog();
    await user.click(screen.getByRole('button', { name: 'open' }));

    const list = screen.getByTestId('test-doctor-order-list');

    // A self-hiding bar (`overflow-y-auto`) proved to be the symptom: with a
    // wider footer the dialog scrolled sideways and the bar left the viewport.
    expect(list.className).toContain('overflow-y-scroll');
    // Never let the rows widen the list — that is what caused the sideways
    // scroll in the first place.
    expect(list.className).toContain('overflow-x-hidden');
    expect(list.className).toContain('min-w-0');
  });

  it('widens the dialog past the default `max-w-lg` of the base component', async () => {
    const user = userEvent.setup();
    renderOpenDialog();
    await user.click(screen.getByRole('button', { name: 'open' }));

    const dialog = screen.getByRole('dialog');
    // `max-w-lg` is what DialogContent already uses, so a wider surface needs
    // to say so explicitly; and no content may widen it sideways.
    expect(dialog.className).toContain('max-w-2xl');
    expect(dialog.className).toContain('overflow-x-hidden');
  });

  it('keeps the footer able to wrap instead of forcing the dialog wider', async () => {
    const user = userEvent.setup();
    renderOpenDialog(['d2', 'd1']);
    await user.click(screen.getByRole('button', { name: 'open' }));

    // Buttons are `whitespace-nowrap`; the long reset label used to exceed the
    // dialog width and push the whole content sideways.
    const reset = screen.getByTestId('test-doctor-order-reset');
    expect(reset.textContent).toBe('Zurücksetzen');
    expect(reset.getAttribute('title')).toBe('Auf Teamsortierung zurücksetzen');
    expect(reset.parentElement?.className).toContain('flex-wrap');
  });
});
