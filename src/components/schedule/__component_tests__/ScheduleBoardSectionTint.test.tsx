/**
 * A section band coloured under "Farben anpassen" must not stay at full
 * intensity in the dark theme.
 *
 * The configured pair is a pastel background plus dark text — right for the
 * light theme, the brightest element on a dark screen. The board therefore
 * hands those colours to the element as CSS custom properties and lets
 * `.cf-tint` / `.cf-tint-wash` (src/index.css) derive the dark variant, so
 * both themes come from one configured value.
 *
 * These tests pin the wiring: the class is applied and the configured colours
 * arrive as variables (which is what makes the dark derivation possible). The
 * colour maths itself lives in CSS and is verified in the browser.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import {
  createAuthHandlers,
  createDbHandlers,
  createRouteHandler,
  server,
} from '@/test-utils/server';

import ScheduleBoard from '@/components/schedule/ScheduleBoard';

vi.mock('@radix-ui/react-dropdown-menu', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    Portal: ({ children }: { children?: unknown }) => <>{children}</>,
  };
});

const FOCUS_DATE = '2026-07-06';

const USER = {
  id: 'user-admin',
  email: 'admin@test.local',
  role: 'admin',
  must_change_password: false,
};

/** Minimal board seed: one service row, so the "Dienste" section renders. */
function seed(colorSettings: Array<Record<string, unknown>>) {
  return {
    Doctor: [
      { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', active: true, role: 'Facharzt', fte: 1 },
    ],
    Workplace: [
      { id: 'wp-na', name: 'Notaufnahme', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5] },
    ],
    ShiftEntry: [],
    WorkplaceTimeslot: [],
    SystemSetting: [],
    StaffingPlanEntry: [],
    WishRequest: [],
    TrainingRotation: [],
    ColorSetting: colorSettings,
    ScheduleNote: [],
    ScheduleBlock: [],
    Qualification: [],
    DoctorQualification: [],
    WorkplaceQualification: [],
    TeamRole: [{ id: 'tr-1', name: 'Facharzt', priority: 1 }],
    Holiday: [],
  };
}

function renderBoard(colorSettings: Array<Record<string, unknown>>) {
  server.use(
    ...createDbHandlers({ entities: seed(colorSettings) }),
    ...createAuthHandlers({ user: USER }),
    createRouteHandler('get', '*/api/auth/my-groups', () => Response.json({ groups: [] })),
    createRouteHandler('post', '*/api/auth/presence', () => Response.json({ success: true })),
  );

  return renderWithProviders(<ScheduleBoard />, {
    route: `/schedule?view=week&date=${FOCUS_DATE}`,
    withAuthProvider: true,
    withToaster: true,
  });
}

/** The "Dienste" section header band. */
async function sectionHeader(): Promise<HTMLElement> {
  const label = await screen.findByText('Dienste');
  const band = label.closest('div[class*="cf-tint"], div[class*="bg-blue-100"]');
  if (!band) throw new Error('section header band not found');
  return band as HTMLElement;
}

describe('ScheduleBoard section colours', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the built-in palette with a dark-mode variant when nothing is configured', async () => {
    renderBoard([]);

    const band = await sectionHeader();
    // The built-in pastel is fine in the light theme; the dark variant is what
    // keeps it from glaring there.
    expect(band.className).toContain('bg-blue-100');
    expect(band.className).toContain('dark:bg-blue-400/15');
    expect(band.className).not.toContain('cf-tint');
  });

  it('passes a configured section colour through the tint class as variables', async () => {
    renderBoard([
      {
        id: 'cs-1',
        name: 'Dienste',
        category: 'section',
        bg_color: '#dbeafe',
        text_color: '#1e3a8a',
      },
    ]);

    await waitFor(async () => {
      const band = await sectionHeader();
      expect(band.className).toContain('cf-tint');
      // Not a resolved colour: the CSS needs the raw value to derive the dark
      // variant from it.
      expect(band.style.getPropertyValue('--cf-tint-bg')).toBe('#dbeafe');
      expect(band.style.getPropertyValue('--cf-tint-text')).toBe('#1e3a8a');
      expect(band.style.backgroundColor).toBe('');
      expect(band.className).not.toContain('bg-blue-100');
    });
  });

  it('tints the row label of a configured section as well', async () => {
    renderBoard([
      {
        id: 'cs-1',
        name: 'Anwesenheiten',
        category: 'section',
        bg_color: '#c7d2fe',
        text_color: '#312e81',
      },
    ]);

    await waitFor(() => {
      const rowLabel = screen.getByTestId('schedule-row-header-rowHeader__Verf%C3%BCgbar');
      expect(rowLabel.className).toContain('cf-tint');
      expect(rowLabel.style.getPropertyValue('--cf-tint-bg')).toBe('#c7d2fe');
    });
  });

  it('tints a configured workplace (position) row as a wash with its strength', async () => {
    renderBoard([
      {
        id: 'cs-1',
        name: 'Notaufnahme',
        category: 'position',
        bg_color: '#fee2e2',
        text_color: '#991b1b',
      },
    ]);

    await waitFor(() => {
      const cell = screen.getByTestId('schedule-cell-2026-07-06__Notaufnahme');
      expect(cell.className).toContain('cf-tint-wash');
      expect(cell.style.getPropertyValue('--cf-tint-bg')).toBe('#fee2e2');
      expect(cell.style.getPropertyValue('--cf-tint-strength')).toBe('20%');
    });
  });

  it('keeps the configured row wash readable by carrying its text colour', async () => {
    renderBoard([
      {
        id: 'cs-1',
        name: 'Notaufnahme',
        category: 'position',
        bg_color: '#fee2e2',
        text_color: '#991b1b',
      },
    ]);

    await waitFor(() => {
      const cell = screen.getByTestId('schedule-cell-2026-07-06__Notaufnahme');
      expect(cell.style.getPropertyValue('--cf-tint-text')).toBe('#991b1b');
    });
  });
});
