import type { APIRequestContext, Page } from '@playwright/test';

import { backendURL, seededSchedule, storageStatePaths } from '../../support/config';
import { expect, test } from '../../fixtures/auth';

const DEMO = 'Demo / Konsil';
const FOREGROUND = 'Dienst Hintergrund';

type ShiftRow = { id: string; doctor_id: string; date: string; position: string };

async function getDbAuthHeaders(page: Page) {
  const authState = await page.evaluate(() => ({
    dbToken: localStorage.getItem('db_credentials'),
    dbTokenEnabled: localStorage.getItem('db_token_enabled'),
    jwtToken: localStorage.getItem('radioplan_jwt_token'),
  }));

  expect(authState.jwtToken).toBeTruthy();
  return {
    Authorization: `Bearer ${authState.jwtToken}`,
    'Content-Type': 'application/json',
    ...(authState.dbTokenEnabled === 'true' && authState.dbToken ? { 'X-DB-Token': authState.dbToken } : {}),
  };
}

async function fetchCellShifts(page: Page, request: APIRequestContext, date: string, position: string) {
  const response = await request.post(`${backendURL}/api/db`, {
    headers: await getDbAuthHeaders(page),
    data: { action: 'filter', table: 'ShiftEntry', query: { date, position } },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as ShiftRow[];
}

async function deleteShifts(page: Page, request: APIRequestContext, rows: ShiftRow[]) {
  const headers = await getDbAuthHeaders(page);
  for (const row of rows) {
    await request.post(`${backendURL}/api/db`, {
      headers,
      data: { action: 'delete', table: 'ShiftEntry', id: row.id },
    });
  }
}

test.describe('service staffing multi-occupancy', () => {
  test.use({ storageState: storageStatePaths.admin });

  const date = seededSchedule.focusDate; // 2026-05-05
  // A day with no seeded shifts for any doctor, so multi-occupancy toggles do
  // not trigger the cross-shift conflict dialog.
  const multiDate = '2026-05-10';

  test.beforeEach(async ({ serviceStaffingPage }) => {
    await serviceStaffingPage.goto();
    await serviceStaffingPage.goToMonth('Mai 2026');
  });

  test('adds multiple people to a multi-occupancy shift and removes one', async ({ page, request, serviceStaffingPage }) => {
    // Clean slate for this cell (no seeded Demo/Konsil shift on the focus date).
    await deleteShifts(page, request, await fetchCellShifts(page, request, multiDate, DEMO));

    // Multi-select: both people can be picked without reopening the dropdown.
    await serviceStaffingPage.toggle(multiDate, DEMO, 'doctor-anna');
    await serviceStaffingPage.toggle(multiDate, DEMO, 'doctor-bruno');
    // Close the popover so the chips below it are clickable.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    await expect(serviceStaffingPage.cell(multiDate, DEMO)).toContainText('Anna Adler');
    await expect(serviceStaffingPage.cell(multiDate, DEMO)).toContainText('Bruno Berg');
    expect(await serviceStaffingPage.chipCount(multiDate, DEMO)).toBe(2);

    let rows = await fetchCellShifts(page, request, multiDate, DEMO);
    expect(rows.map((r) => r.doctor_id).sort()).toEqual(['doctor-anna', 'doctor-bruno']);

    // Remove Anna's chip; the remaining entry must be Bruno.
    const annaRow = rows.find((r) => r.doctor_id === 'doctor-anna');
    expect(annaRow).toBeTruthy();
    await serviceStaffingPage.removeChip(annaRow!.id).click();
    await page.waitForTimeout(300);

    expect(await serviceStaffingPage.chipCount(multiDate, DEMO)).toBe(1);
    await expect(serviceStaffingPage.cell(multiDate, DEMO)).toContainText('Bruno Berg');
    rows = await fetchCellShifts(page, request, multiDate, DEMO);
    expect(rows.map((r) => r.doctor_id)).toEqual(['doctor-bruno']);

    await deleteShifts(page, request, rows);
  });

  test('toggling off a checked person removes them from the multi-occupancy shift', async ({ page, request, serviceStaffingPage }) => {
    await deleteShifts(page, request, await fetchCellShifts(page, request, multiDate, DEMO));

    await serviceStaffingPage.toggle(multiDate, DEMO, 'doctor-anna');
    expect(await serviceStaffingPage.chipCount(multiDate, DEMO)).toBe(1);

    // Re-clicking the checked person removes them again.
    await serviceStaffingPage.toggle(multiDate, DEMO, 'doctor-anna');
    expect(await serviceStaffingPage.chipCount(multiDate, DEMO)).toBe(0);
    const rows = await fetchCellShifts(page, request, multiDate, DEMO);
    expect(rows).toHaveLength(0);
  });

  test('single-assignment shift keeps only one person (replaces the previous)', async ({ page, request, serviceStaffingPage }) => {
    // Background duty column (single-occupancy). Bruno is seeded on 05-05.
    const seeded = await fetchCellShifts(page, request, date, FOREGROUND);
    const original = seeded.find((r) => r.position === FOREGROUND);
    expect(original).toBeTruthy();

    // Replace Bruno with David (both allowed for background duty).
    await serviceStaffingPage.assign(date, FOREGROUND, 'doctor-david');
    await page.waitForTimeout(300);

    const rows = await fetchCellShifts(page, request, date, FOREGROUND);
    expect(rows.filter((r) => r.position === FOREGROUND).map((r) => r.doctor_id)).toEqual(['doctor-david']);

    // Restore the seeded assignment for test hygiene.
    await deleteShifts(page, request, rows.filter((r) => r.position === FOREGROUND));
    if (original) {
      await request.post(`${backendURL}/api/db`, {
        headers: await getDbAuthHeaders(page),
        data: {
          action: 'create',
          table: 'ShiftEntry',
          data: { id: original.id, date: original.date, doctor_id: original.doctor_id, position: original.position, order: 2 },
        },
      });
    }
  });
});
