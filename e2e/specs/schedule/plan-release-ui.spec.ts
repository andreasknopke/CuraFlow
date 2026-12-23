import type { Page } from '@playwright/test';

import { seededSchedule, storageStatePaths } from '../../support/config';
import { expect, test } from '../../fixtures/auth';

const changeDate = seededSchedule.focusDate;
const change = {
  id: 'change-day-view',
  plan_type: 'schedule',
  shift_id: seededSchedule.shiftIds.foreground,
  doctor_id: 'doctor-anna',
  doctor_name: 'Anna Adler',
  position: 'Dienst Vordergrund',
  date: changeDate,
  action: 'updated',
  actor_id: 'admin-1',
  created_date: `${changeDate}T10:00:00.000Z`,
};

async function mockReleaseChanges(page: Page) {
  await page.route('**/api/plan-release/**', async (route) => {
    await route.fulfill({
      json: {
        data: {
          releases: [],
          minimumStatus: 'released',
          changes: [change],
        },
      },
    });
  });
}

test.describe('plan release cell markers', () => {
  test.use({ storageState: storageStatePaths.admin });

  test('shows a visible change marker in the scheduler day view', async ({
    page,
    schedulePage,
  }) => {
    await mockReleaseChanges(page);
    await schedulePage.goto(changeDate, 'day');

    await expect(page.getByTestId(`plan-release-change-${changeDate}`).first()).toBeVisible();
  });

  test('keeps the change marker below the sticky scheduler header while scrolling', async ({
    page,
    schedulePage,
  }) => {
    await mockReleaseChanges(page);
    await schedulePage.goto(changeDate, 'day');
    const marker = page.getByTestId(`plan-release-change-${changeDate}`).first();
    await expect(marker).toBeVisible();

    await marker.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    const overlap = await page.evaluate((date) => {
      const markerElement = document.querySelector(`[data-testid="plan-release-change-${date}"]`);
      const headerElement = document.querySelector('[data-testid="schedule-page"] .sticky.top-0.z-30');
      if (!markerElement || !headerElement) return { headerContainsTopElement: false };
      const rect = markerElement.getBoundingClientRect();
      const topElement = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return { headerContainsTopElement: headerElement.contains(topElement) };
    }, changeDate);
    expect(overlap.headerContainsTopElement).toBe(true);

    await marker.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const hitTest = await marker.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const topElement = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return {
        markerContainsTopElement: topElement === element || element.contains(topElement),
        topElement: topElement?.outerHTML.slice(0, 300),
        rect: { top: rect.top, bottom: rect.bottom },
        viewportHeight: window.innerHeight,
      };
    });

    expect(hitTest.rect.top).toBeGreaterThanOrEqual(0);
    expect(hitTest.rect.bottom).toBeLessThanOrEqual(hitTest.viewportHeight);
    expect(hitTest.markerContainsTopElement).toBe(true);
  });
});
