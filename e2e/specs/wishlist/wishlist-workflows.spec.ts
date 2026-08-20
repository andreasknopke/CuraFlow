import { addDays, addMonths, format, startOfMonth } from 'date-fns';
import type { BrowserContext, Page } from '@playwright/test';

import { expect, test } from '../../fixtures/auth';
import { DashboardPage } from '../../pages/DashboardPage';
import { WishListPage } from '../../pages/WishListPage';
import {
  dbDelete,
  dbFilter,
  dbRequest,
  dbUpdate,
  getAuthHeaders,
  type DbAuthHeaders,
} from '../../support/api';
import { storageStatePaths } from '../../support/config';

type SystemSetting = {
  id: string;
  key: string;
  value: string;
};

type WishRequest = {
  id: string;
  doctor_id: string;
  date: string;
  position: string;
  status: string;
};

type ShiftEntry = {
  id: string;
  doctor_id: string;
  date: string;
  position: string;
};

function capturePageErrors(page: Page) {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.stack || error.message);
  });
  return pageErrors;
}

function assertNoPageErrors(pageErrors: string[]) {
  if (pageErrors.length > 0) {
    throw new Error(`Unexpected page errors:\n${pageErrors.join('\n\n')}`);
  }
}

async function deleteMatchingWishes(
  request: Parameters<typeof dbFilter>[0],
  authHeaders: DbAuthHeaders,
  doctorId: string,
  date: string,
  position: string
) {
  const wishes = await dbFilter<WishRequest>(request, authHeaders, 'WishRequest', {
    doctor_id: doctorId,
    date,
    position,
  });

  for (const wish of wishes) {
    await dbDelete(request, authHeaders, 'WishRequest', wish.id);
  }
}

async function deleteMatchingShifts(
  request: Parameters<typeof dbFilter>[0],
  authHeaders: DbAuthHeaders,
  doctorId: string,
  date: string,
  position: string
) {
  const shifts = await dbFilter<ShiftEntry>(request, authHeaders, 'ShiftEntry', {
    doctor_id: doctorId,
    date,
    position,
  });

  for (const shift of shifts) {
    await dbDelete(request, authHeaders, 'ShiftEntry', shift.id);
  }
}

test.describe('wishlist workflows', () => {
  test('a user can submit a wish and an admin can approve it', async ({ browser, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'This flow mutates shared seeded wishes and settings across browser projects.');

    const doctorId = 'doctor-clara';
    const position = 'Dienst Vordergrund';
    // Use a future date (first day of the month after the current month) so the
    // test never targets a past date regardless of when the suite runs.
    const wishDate = startOfMonth(addMonths(new Date(), 1));
    const wishDateString = format(wishDate, 'yyyy-MM-dd');

    let adminContext: BrowserContext | null = null;
    let userContext: BrowserContext | null = null;
    let adminHeaders: DbAuthHeaders | null = null;
    let originalDeadlineSetting: SystemSetting | null = null;
    let originalApprovalSetting: SystemSetting | null = null;
    let adminPageErrors: string[] = [];
    let userPageErrors: string[] = [];

    try {
      adminContext = await browser.newContext({ storageState: storageStatePaths.admin });
      const adminPage = await adminContext.newPage();
      adminPageErrors = capturePageErrors(adminPage);
      const adminWishListPage = new WishListPage(adminPage);
      await adminWishListPage.goto();
      adminHeaders = await getAuthHeaders(adminPage);

      [originalDeadlineSetting] = await dbFilter<SystemSetting>(request, adminHeaders, 'SystemSetting', {
        key: 'wish_deadline_months',
      });
      [originalApprovalSetting] = await dbFilter<SystemSetting>(request, adminHeaders, 'SystemSetting', {
        key: 'wish_approval_rules',
      });

      if (!originalDeadlineSetting || !originalApprovalSetting) {
        throw new Error('Seeded wish settings were not found');
      }

      const updatedApprovalRules = {
        ...JSON.parse(originalApprovalSetting.value || '{}'),
        service_requires_approval: true,
        auto_create_shift_on_approval: true,
      };

      await dbUpdate(request, adminHeaders, 'SystemSetting', originalDeadlineSetting.id, { value: '' });
      await dbUpdate(request, adminHeaders, 'SystemSetting', originalApprovalSetting.id, {
        value: JSON.stringify(updatedApprovalRules),
      });

      await deleteMatchingWishes(request, adminHeaders, doctorId, wishDateString, position);
      await deleteMatchingShifts(request, adminHeaders, doctorId, wishDateString, position);

      userContext = await browser.newContext({ storageState: storageStatePaths.user });
      const userPage = await userContext.newPage();
      userPageErrors = capturePageErrors(userPage);
      const userWishListPage = new WishListPage(userPage);

      await userWishListPage.goto();
      await userWishListPage.setDisplayedYear(wishDate.getFullYear());
      await userWishListPage.openWishForDate(wishDateString);
      await userWishListPage.submitWish('Playwright approval workflow');

      await expect
        .poll(async () => await userWishListPage.dayCell(wishDateString).getAttribute('title'))
        .toContain('Ausstehend');

      await expect
        .poll(async () => {
          const wishes = await dbFilter<WishRequest>(request, adminHeaders!, 'WishRequest', {
            doctor_id: doctorId,
            date: wishDateString,
            position,
          });
          return wishes[0]?.status ?? null;
        })
        .toBe('pending');

      await adminWishListPage.setDisplayedYear(wishDate.getFullYear());
      await adminWishListPage.selectDoctor(doctorId);
      await adminWishListPage.openWishForDate(wishDateString);
      await adminWishListPage.approveWish();

      await adminPage.waitForTimeout(800); // allow shift auto-creation to commit

      await expect
        .poll(async () => await adminWishListPage.dayCell(wishDateString).getAttribute('title'))
        .toContain('Genehmigt');

      await expect
        .poll(async () => {
          const wishes = await dbFilter<WishRequest>(request, adminHeaders!, 'WishRequest', {
            doctor_id: doctorId,
            date: wishDateString,
            position,
          });
          const shifts = await dbFilter<ShiftEntry>(request, adminHeaders!, 'ShiftEntry', {
            doctor_id: doctorId,
            date: wishDateString,
            position,
          });

          return {
            shiftCount: shifts.length,
            wishStatus: wishes[0]?.status ?? null,
          };
        })
        .toEqual({
          shiftCount: 1,
          wishStatus: 'approved',
        });

      assertNoPageErrors(userPageErrors);
      assertNoPageErrors(adminPageErrors);
    } finally {
      if (adminHeaders) {
        await deleteMatchingShifts(request, adminHeaders, doctorId, wishDateString, position);
        await deleteMatchingWishes(request, adminHeaders, doctorId, wishDateString, position);

        if (originalDeadlineSetting) {
          await dbUpdate(request, adminHeaders, 'SystemSetting', originalDeadlineSetting.id, {
            value: originalDeadlineSetting.value,
          });
        }

        if (originalApprovalSetting) {
          await dbUpdate(request, adminHeaders, 'SystemSetting', originalApprovalSetting.id, {
            value: originalApprovalSetting.value,
          });
        }
      }

      await userContext?.close();
      await adminContext?.close();
    }
  });

  test('a user can submit wishes for multiple services on one day', async ({ browser, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'This flow mutates shared seeded wishes and settings across browser projects.');

    const doctorId = 'doctor-clara';
    const positions = ['Dienst Vordergrund', 'Dienst Hintergrund'];
    const wishDate = startOfMonth(addMonths(new Date(), 1));
    const wishDateString = format(wishDate, 'yyyy-MM-dd');

    let adminContext: BrowserContext | null = null;
    let userContext: BrowserContext | null = null;
    let adminHeaders: DbAuthHeaders | null = null;
    let originalDeadlineSetting: SystemSetting | null = null;
    let originalApprovalSetting: SystemSetting | null = null;
    let adminPageErrors: string[] = [];
    let userPageErrors: string[] = [];

    try {
      adminContext = await browser.newContext({ storageState: storageStatePaths.admin });
      const adminPage = await adminContext.newPage();
      adminPageErrors = capturePageErrors(adminPage);
      // Navigate to the app origin first — getAuthHeaders reads localStorage,
      // which is inaccessible on about:blank.
      const dashboard = new DashboardPage(adminPage);
      await dashboard.goto();
      adminHeaders = await getAuthHeaders(adminPage);

      [originalDeadlineSetting] = await dbFilter<SystemSetting>(request, adminHeaders, 'SystemSetting', {
        key: 'wish_deadline_months',
      });
      [originalApprovalSetting] = await dbFilter<SystemSetting>(request, adminHeaders, 'SystemSetting', {
        key: 'wish_approval_rules',
      });

      if (!originalDeadlineSetting || !originalApprovalSetting) {
        throw new Error('Seeded wish settings were not found');
      }

      await dbUpdate(request, adminHeaders, 'SystemSetting', originalDeadlineSetting.id, { value: '' });
      const updatedApprovalRules = {
        ...JSON.parse(originalApprovalSetting.value || '{}'),
        service_requires_approval: true,
        auto_create_shift_on_approval: true,
      };
      await dbUpdate(request, adminHeaders, 'SystemSetting', originalApprovalSetting.id, {
        value: JSON.stringify(updatedApprovalRules),
      });

      for (const position of positions) {
        await deleteMatchingWishes(request, adminHeaders, doctorId, wishDateString, position);
        await deleteMatchingShifts(request, adminHeaders, doctorId, wishDateString, position);
      }

      userContext = await browser.newContext({ storageState: storageStatePaths.user });
      const userPage = await userContext.newPage();
      userPageErrors = capturePageErrors(userPage);
      const userWishListPage = new WishListPage(userPage);

      await userWishListPage.goto();
      await userWishListPage.setDisplayedYear(wishDate.getFullYear());
      await userWishListPage.openWishForDate(wishDateString);

      // The active service tab is pre-checked; select a second service.
      await userWishListPage.selectService('Dienst Hintergrund');
      await userWishListPage.submitWish('Playwright multi-service wish');

      // Both wishes must exist for the date.
      await expect
        .poll(async () => {
          const wishes = await dbFilter<WishRequest>(request, adminHeaders!, 'WishRequest', {
            doctor_id: doctorId,
            date: wishDateString,
          });
          const serviceWishes = wishes.filter((w) => positions.includes(w.position));
          return {
            count: serviceWishes.length,
            positions: serviceWishes.map((w) => w.position).sort(),
            allPending: serviceWishes.length > 0 && serviceWishes.every((w) => w.status === 'pending'),
          };
        })
        .toEqual({
          count: 2,
          positions: [...positions].sort(),
          allPending: true,
        });

      assertNoPageErrors(userPageErrors);
      assertNoPageErrors(adminPageErrors);
    } finally {
      if (adminHeaders) {
        for (const position of positions) {
          await deleteMatchingShifts(request, adminHeaders, doctorId, wishDateString, position);
          await deleteMatchingWishes(request, adminHeaders, doctorId, wishDateString, position);
        }

        if (originalDeadlineSetting) {
          await dbUpdate(request, adminHeaders, 'SystemSetting', originalDeadlineSetting.id, {
            value: originalDeadlineSetting.value,
          });
        }

        if (originalApprovalSetting) {
          await dbUpdate(request, adminHeaders, 'SystemSetting', originalApprovalSetting.id, {
            value: originalApprovalSetting.value,
          });
        }
      }

      await userContext?.close();
      await adminContext?.close();
    }
  });

  test('grouped admin tasks: bulk approve all wishes of one doctor', async ({ browser, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'This flow mutates shared seeded wishes and settings across browser projects.');

    const doctorId = 'doctor-clara';
    const positions = ['Dienst Vordergrund', 'Dienst Hintergrund'];
    // Two future dates (first two days of the month after the current month)
    // so the wishes always land in the "future wishes" section of the dashboard.
    const baseDate = startOfMonth(addMonths(new Date(), 1));
    const wishDates = [format(baseDate, 'yyyy-MM-dd'), format(addDays(baseDate, 1), 'yyyy-MM-dd')];

    let adminContext: BrowserContext | null = null;
    let adminHeaders: DbAuthHeaders | null = null;
    let originalDeadlineSetting: SystemSetting | null = null;
    let originalApprovalSetting: SystemSetting | null = null;
    let adminPageErrors: string[] = [];

    try {
      adminContext = await browser.newContext({ storageState: storageStatePaths.admin });
      const adminPage = await adminContext.newPage();
      adminPageErrors = capturePageErrors(adminPage);
      // Navigate to the app origin first — getAuthHeaders reads localStorage,
      // which is inaccessible on about:blank.
      const dashboard = new DashboardPage(adminPage);
      await dashboard.goto();
      adminHeaders = await getAuthHeaders(adminPage);

      [originalDeadlineSetting] = await dbFilter<SystemSetting>(request, adminHeaders, 'SystemSetting', {
        key: 'wish_deadline_months',
      });
      [originalApprovalSetting] = await dbFilter<SystemSetting>(request, adminHeaders, 'SystemSetting', {
        key: 'wish_approval_rules',
      });

      if (!originalDeadlineSetting || !originalApprovalSetting) {
        throw new Error('Seeded wish settings were not found');
      }

      await dbUpdate(request, adminHeaders, 'SystemSetting', originalDeadlineSetting.id, { value: '' });
      const updatedApprovalRules = {
        ...JSON.parse(originalApprovalSetting.value || '{}'),
        service_requires_approval: true,
        auto_create_shift_on_approval: true,
      };
      await dbUpdate(request, adminHeaders, 'SystemSetting', originalApprovalSetting.id, {
        value: JSON.stringify(updatedApprovalRules),
      });

      // Clean slate for this doctor on the test dates.
      for (const date of wishDates) {
        for (const position of positions) {
          await deleteMatchingWishes(request, adminHeaders, doctorId, date, position);
          await deleteMatchingShifts(request, adminHeaders, doctorId, date, position);
        }
      }

      // Insert two pending wishes for the same doctor (simulating two separate
      // submissions on different days/positions).
      for (let i = 0; i < wishDates.length; i += 1) {
        await dbRequest(request, adminHeaders, {
          action: 'create',
          table: 'WishRequest',
          data: {
            doctor_id: doctorId,
            date: wishDates[i],
            position: positions[i],
            type: 'service',
            status: 'pending',
            priority: 'medium',
            reason: 'Gruppentest',
          },
        });
      }

      // The dashboard must show ONE grouped card for the doctor. Reload after
      // the DB inserts so the pending-wishes query reflects them.
      await dashboard.goto();
      await expect(dashboard.groupCard(doctorId)).toBeVisible();
      await expect(dashboard.groupCard(doctorId)).toContainText('Clara Conrad');

      // Bulk approve all wishes of the group.
      await dashboard.groupApprove(doctorId).click();

      await expect
        .poll(async () => {
          const wishes = await dbFilter<WishRequest>(request, adminHeaders!, 'WishRequest', {
            doctor_id: doctorId,
            status: 'approved',
          });
          return wishes.filter((w) => wishDates.includes(w.date) && positions.includes(w.position)).length;
        })
        .toBe(2);

      // Auto-created shifts (one per approved service wish).
      await expect
        .poll(async () => {
          const shifts = await dbFilter<ShiftEntry>(request, adminHeaders!, 'ShiftEntry', {
            doctor_id: doctorId,
          });
          return shifts.filter((s) => wishDates.includes(s.date) && positions.includes(s.position)).length;
        })
        .toBe(2);

      assertNoPageErrors(adminPageErrors);
    } finally {
      if (adminHeaders) {
        for (const date of wishDates) {
          for (const position of positions) {
            await deleteMatchingShifts(request, adminHeaders, doctorId, date, position);
            await deleteMatchingWishes(request, adminHeaders, doctorId, date, position);
          }
        }

        if (originalDeadlineSetting) {
          await dbUpdate(request, adminHeaders, 'SystemSetting', originalDeadlineSetting.id, {
            value: originalDeadlineSetting.value,
          });
        }

        if (originalApprovalSetting) {
          await dbUpdate(request, adminHeaders, 'SystemSetting', originalApprovalSetting.id, {
            value: originalApprovalSetting.value,
          });
        }
      }

      await adminContext?.close();
    }
  });

  test('grouped admin tasks: collapsed group shows only the first three wishes and can be expanded', async ({ browser, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'This flow mutates shared seeded wishes across browser projects.');

    const doctorId = 'doctor-clara';
    const positions = ['Dienst Vordergrund', 'Dienst Hintergrund'];
    const baseDate = startOfMonth(addMonths(new Date(), 1));
    const wishDates = [
      format(baseDate, 'yyyy-MM-dd'),
      format(addDays(baseDate, 1), 'yyyy-MM-dd'),
    ];

    let adminContext: BrowserContext | null = null;
    let adminHeaders: DbAuthHeaders | null = null;
    let adminPageErrors: string[] = [];

    try {
      adminContext = await browser.newContext({ storageState: storageStatePaths.admin });
      const adminPage = await adminContext.newPage();
      adminPageErrors = capturePageErrors(adminPage);
      // Navigate to the app origin first — getAuthHeaders reads localStorage,
      // which is inaccessible on about:blank.
      const dashboard = new DashboardPage(adminPage);
      await dashboard.goto();
      adminHeaders = await getAuthHeaders(adminPage);

      // Clean slate for this doctor on the test dates.
      for (const date of wishDates) {
        for (const position of positions) {
          await deleteMatchingWishes(request, adminHeaders, doctorId, date, position);
          await deleteMatchingShifts(request, adminHeaders, doctorId, date, position);
        }
      }

      // Insert four pending wishes for the same doctor (2 dates × 2 positions)
      // so the group exceeds the collapse threshold of three.
      for (const date of wishDates) {
        for (const position of positions) {
          await dbRequest(request, adminHeaders, {
            action: 'create',
            table: 'WishRequest',
            data: {
              doctor_id: doctorId,
              date,
              position,
              type: 'service',
              status: 'pending',
              priority: 'medium',
            },
          });
        }
      }

      // Reload so the pending-wishes query reflects the inserts.
      await dashboard.goto();

      const groupCard = dashboard.groupCard(doctorId);
      await expect(groupCard).toBeVisible();

      // Same-day wishes are grouped into colored sub-containers: each date
      // renders its own box with the wishes of that day.
      const firstDateBox = dashboard.dateBox(wishDates[0]);
      const secondDateBox = dashboard.dateBox(wishDates[1]);
      await expect(firstDateBox).toBeVisible();
      await expect(secondDateBox).toBeVisible();
      await expect(firstDateBox.getByTestId(/^admin-task-row-/)).toHaveCount(2);

      // Only the first three wishes are rendered initially (the second date
      // box is sliced to its first wish while collapsed).
      await expect(groupCard.getByTestId(/^admin-task-row-/)).toHaveCount(3);
      await expect(secondDateBox.getByTestId(/^admin-task-row-/)).toHaveCount(1);

      // Expanding the group reveals all wishes, complete per date box.
      await dashboard.expandGroup(doctorId).click();
      await expect(groupCard.getByTestId(/^admin-task-row-/)).toHaveCount(4);
      await expect(firstDateBox.getByTestId(/^admin-task-row-/)).toHaveCount(2);
      await expect(secondDateBox.getByTestId(/^admin-task-row-/)).toHaveCount(2);

      assertNoPageErrors(adminPageErrors);
    } finally {
      if (adminHeaders) {
        for (const date of wishDates) {
          for (const position of positions) {
            await deleteMatchingWishes(request, adminHeaders, doctorId, date, position);
            await deleteMatchingShifts(request, adminHeaders, doctorId, date, position);
          }
        }
      }

      await adminContext?.close();
    }
  });
});
