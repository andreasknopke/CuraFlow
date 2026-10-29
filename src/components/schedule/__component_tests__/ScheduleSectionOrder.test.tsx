/**
 * Panel-Konfiguration → Darstellung im Wochenplan.
 *
 * Die gespeicherte Reihenfolge (`section_config` SystemSetting) muss die
 * Reihenfolge der Bereiche im Plan bestimmen. Ausnahme: „Anwesenheiten" ist
 * angeheftet und haftet am unteren Rand, bleibt also immer der letzte Bereich.
 */

import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import React from 'react';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import {
  createAuthHandlers,
  createDbHandlers,
  createRouteHandler,
  server,
} from '@/test-utils/server';

vi.mock('@radix-ui/react-dropdown-menu', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...(actual as object), Portal: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});

import ScheduleBoard from '@/components/schedule/ScheduleBoard';

const FOCUS_DATE = '2026-07-06';
const ADMIN_USER = { id: 'user-admin', email: 'admin@test.local', role: 'admin', must_change_password: false };

const DEFAULT_ORDER = [
  'Abwesenheiten',
  'Dienste',
  'Rotationen',
  'Anwesenheiten',
  'Demonstrationen & Konsile',
  'Pool-Rotationen',
  'Sonstiges',
];

const sectionConfigValue = (order: string[]): string =>
  JSON.stringify({
    sections: order.map((defaultName, index) => ({
      id: defaultName.toLowerCase().replace(/[^a-z0-9]/g, '_'),
      defaultName,
      order: index,
      customName: '',
    })),
  });

async function renderBoardWith(order: string[]): Promise<string[]> {
  localStorage.setItem('radioplan_jwt_token', 'stored-test-token');

  server.use(
    ...createDbHandlers({
      entities: {
        Doctor: [{ id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', active: true, role: 'Facharzt', fte: 1 }],
        Workplace: [
          { id: 'wp-na', name: 'Notaufnahme', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5] },
        ],
        ShiftEntry: [
          { id: 'shift-fg', date: FOCUS_DATE, position: 'Notaufnahme', doctor_id: 'doc-1', start_time: '07:00', end_time: '15:00' },
        ],
        WorkplaceTimeslot: [],
        SystemSetting: [{ id: 'ss-1', key: 'section_config', value: sectionConfigValue(order) }],
        StaffingPlanEntry: [],
        WishRequest: [],
        TrainingRotation: [],
        ColorSetting: [],
        ScheduleNote: [],
        ScheduleBlock: [],
        Qualification: [],
        DoctorQualification: [],
        WorkplaceQualification: [],
        TeamRole: [],
        Holiday: [],
      },
    }),
    ...createAuthHandlers({ user: ADMIN_USER }),
    createRouteHandler('get', '*/api/auth/my-groups', () => Response.json({ groups: [] })),
    createRouteHandler('post', '*/api/auth/presence', () => Response.json({ success: true })),
    createRouteHandler('get', '*/api/*', () => Response.json([])),
    createRouteHandler('patch', '*/api/*', () => Response.json({ success: true })),
  );

  renderWithProviders(<ScheduleBoard />, {
    route: `/schedule?view=week&date=${FOCUS_DATE}`,
    withAuthProvider: true,
    withToaster: true,
  });

  await screen.findByTestId('schedule-toolbar');

  // Section headers are the only elements styled as uppercase tracking headers.
  const collect = (): string[] => Array.from(document.querySelectorAll('div'))
    .filter((el) => el.className.includes('uppercase') && el.className.includes('tracking-wider'))
    .map((el) => (el.textContent || '').replace(/\d+$/, '').trim());

  await waitFor(() => expect(collect().length).toBeGreaterThan(0));
  return collect();
}

describe('section order from the panel configuration', () => {
  it('renders the sections in the configured order', async () => {
    const headers = await renderBoardWith([
      'Dienste',
      'Abwesenheiten',
      'Rotationen',
      'Anwesenheiten',
      'Demonstrationen & Konsile',
      'Sonstiges',
    ]);

    expect(headers).toEqual(['Dienste', 'Abwesenheiten', 'Sonstiges', 'Anwesenheiten']);
  });

  it('pins Anwesenheiten to the end even when the configuration puts it first', async () => {
    const headers = await renderBoardWith([
      'Anwesenheiten',
      'Abwesenheiten',
      'Dienste',
      'Rotationen',
      'Sonstiges',
    ]);

    expect(headers).toEqual(['Abwesenheiten', 'Dienste', 'Sonstiges', 'Anwesenheiten']);
  });

  it('falls back to the default order when nothing is configured', async () => {
    const headers = await renderBoardWith(DEFAULT_ORDER);

    expect(headers).toEqual(['Abwesenheiten', 'Dienste', 'Sonstiges', 'Anwesenheiten']);
  });

  it('anchors the pinned Anwesenheiten panel at the bottom edge', async () => {
    await renderBoardWith(DEFAULT_ORDER);

    const header = Array.from(document.querySelectorAll('div')).find((el) =>
      el.className.includes('uppercase')
      && el.className.includes('tracking-wider')
      && (el.textContent || '').startsWith('Anwesenheiten'));

    expect(header?.parentElement?.className).toContain('sticky');
    expect(header?.parentElement?.style.bottom).toBe('0px');
  });

  it('bounds the plan to the space left until the bottom of the window', async () => {
    await renderBoardWith(DEFAULT_ORDER);

    const header = Array.from(document.querySelectorAll('div')).find((el) =>
      el.className.includes('uppercase')
      && el.className.includes('tracking-wider')
      && (el.textContent || '').startsWith('Anwesenheiten'));

    // Section wrapper → content wrapper → scroll container of the plan.
    const matrix = header?.parentElement?.parentElement?.parentElement;
    expect(matrix?.style.getPropertyValue('--schedule-board-max-height')).toMatch(/^\d+px$/);
  });
});
