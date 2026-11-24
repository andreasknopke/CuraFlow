import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ShiftPicker from '@/components/schedule/ShiftPicker';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const GROUPS = [
  {
    label: 'Dienste',
    options: [{ value: 'Röntgen Früh', label: 'RFr', description: 'Röntgen Früh' }],
  },
];

describe('ShiftPicker', () => {
  it('offers a „Vermerk“ action for an empty cell', async () => {
    const user = userEvent.setup();
    const onEditNote = vi.fn();
    renderWithProviders(
      <ShiftPicker groups={GROUPS} onSelect={() => {}} onEditNote={onEditNote} testId="cell" />,
    );

    await user.click(screen.getByTestId('cell'));
    await user.click(screen.getByTestId('cell-note'));

    expect(onEditNote).toHaveBeenCalledTimes(1);
  });

  it('hides the note action while editing an existing entry', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ShiftPicker
        groups={GROUPS}
        entry={{ onReplace: () => {}, onAdd: () => {}, onRemove: () => {} }}
        onEditNote={() => {}}
        testId="entry"
        trigger={<button type="button" data-testid="entry-trigger">RFr</button>}
      />,
    );

    await user.click(screen.getByTestId('entry-trigger'));

    expect(screen.queryByTestId('entry-note')).not.toBeInTheDocument();
  });
});
