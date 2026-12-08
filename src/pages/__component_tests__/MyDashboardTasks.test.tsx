/**
 * CuraFlow — grouped decisions in the dashboard task list ("Meine Aufgaben").
 *
 * One card per employee offers the same three decisions as a single wish, so a
 * planner does not have to click every wish of a multi-day request:
 * „Alle eintragen“ (positive wishes only), „Alle merken“ (everything that can
 * be decided) and „Alle ablehnen“.
 *
 * @module pages/__component_tests__/MyDashboardTasks
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays, format } from 'date-fns';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import { AdminTasksSection } from '@/pages/MyDashboard';

const doctors = [
  { id: 'd1', name: 'Anna Meyer', initials: 'AM', role: 'Facharzt' },
  { id: 'd2', name: 'Bruno Kern', initials: 'BK', role: 'Assistenzarzt' },
];

const soon = format(addDays(new Date(), 5), 'yyyy-MM-dd');
const later = format(addDays(new Date(), 6), 'yyyy-MM-dd');

interface WishLike {
  id: string;
  doctor_id: string;
  date: string;
  type: string;
  position?: string;
  status: string;
}

function wish(id: string, type: string, date = soon): WishLike {
  return {
    id,
    doctor_id: 'd1',
    date,
    type,
    position: 'Frühdienst',
    status: 'pending',
  };
}

const silentDeleteWishMutation = { mutate: vi.fn(), isPending: false };

describe('AdminTasksSection — grouped decisions', () => {
  let handleBulkDecision: Mock<(targets: WishLike[], action: string) => void>;
  let handleQuickDecision: Mock<(...args: unknown[]) => void>;

  beforeEach(() => {
    handleBulkDecision = vi.fn<(targets: WishLike[], action: string) => void>();
    handleQuickDecision = vi.fn<(...args: unknown[]) => void>();
    silentDeleteWishMutation.mutate.mockClear();
  });

  function renderSection(wishes: WishLike[]) {
    return renderWithProviders(
      <AdminTasksSection
        allPendingWishes={wishes}
        isLoadingPending={false}
        doctors={doctors}
        handleQuickDecision={handleQuickDecision}
        handleBulkDecision={handleBulkDecision}
        silentDeleteWishMutation={silentDeleteWishMutation}
        isUpdating={false}
        standardWindowByPosition={new Map()}
      />,
      { withAuthProvider: false },
    );
  }

  it('notiert alle offenen Wünsche der Gruppe, auch negative', async () => {
    const user = userEvent.setup();
    const service = wish('w1', 'service');
    const avoid = wish('w2', 'avoid_service', later);
    renderSection([service, avoid]);

    await user.click(await screen.findByTestId('admin-task-group-noted-d1'));

    expect(handleBulkDecision).toHaveBeenCalledTimes(1);
    const [targets, action] = handleBulkDecision.mock.calls[0];
    expect(action).toBe('noted');
    expect(targets.map((entry) => entry.id)).toEqual(['w1', 'w2']);
  });

  it('trägt beim Sammel-Eintragen nur positive Wünsche ein', async () => {
    const user = userEvent.setup();
    const service = wish('w1', 'service');
    const avoid = wish('w2', 'avoid_service', later);
    renderSection([service, avoid]);

    await user.click(await screen.findByTestId('admin-task-group-approve-d1'));

    expect(handleBulkDecision).toHaveBeenCalledTimes(1);
    const [targets, action] = handleBulkDecision.mock.calls[0];
    expect(action).toBe('approved');
    expect(targets.map((entry) => entry.id)).toEqual(['w1']);
  });

  it('bietet „Alle merken“ auch einer Gruppe aus lauter negativen Wünschen an', async () => {
    renderSection([wish('w1', 'avoid_service'), wish('w2', 'no_service', later)]);

    expect(await screen.findByTestId('admin-task-group-noted-d1')).toBeInTheDocument();
    // "Eintragen" ergäbe hier keinen Dienst — der Button bleibt weg.
    expect(screen.queryByTestId('admin-task-group-approve-d1')).not.toBeInTheDocument();
  });

  it('zeigt den Gruppennamen vollständig in eigener Zeile über den Sammel-Buttons an', async () => {
    // Regression: bei breiten Buttons (drei Aktionen) wurde der Name in der
    // Auto-Spalte verdrängt bzw. abgeschnitten. Er muss immer über den
    // Buttons stehen und vollständig lesbar sein.
    const longName = 'Dr. Maria Samantha Wahrschnowska-Langenazar';
    renderWithProviders(
      <AdminTasksSection
        allPendingWishes={[wish('w1', 'service')]}
        isLoadingPending={false}
        doctors={[{ id: 'd1', name: longName, initials: 'MW', role: 'Facharzt' }]}
        handleQuickDecision={handleQuickDecision}
        handleBulkDecision={handleBulkDecision}
        silentDeleteWishMutation={silentDeleteWishMutation}
        isUpdating={false}
        standardWindowByPosition={new Map()}
      />,
      { withAuthProvider: false },
    );

    const name = await screen.findByText(longName);
    expect(name).not.toHaveClass('truncate');
    // Eigene, über die volle Kartenbreite laufende Zeile (col-span-2 im Grid).
    const nameRow = name.closest('div');
    expect(nameRow).toHaveClass('col-span-2');
    // Die Buttons stehen in einer darunterliegenden, ebenfalls vollen Zeile.
    const buttonsRow = screen.getByTestId('admin-task-group-approve-d1').closest('div.flex');
    expect(buttonsRow).toHaveClass('col-span-2');
    if (nameRow && buttonsRow) {
      expect(
        nameRow.compareDocumentPosition(buttonsRow) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('lässt Storno-Anfragen bei den Sammel-Aktionen aus', async () => {
    const user = userEvent.setup();
    const pending = wish('w1', 'service');
    const cancellation = { ...wish('w2', 'service', later), status: 'cancellation_requested' };
    renderSection([pending, cancellation]);

    await user.click(await screen.findByTestId('admin-task-group-noted-d1'));

    const [targets] = handleBulkDecision.mock.calls[0];
    expect(targets.map((entry) => entry.id)).toEqual(['w1']);
  });
});
