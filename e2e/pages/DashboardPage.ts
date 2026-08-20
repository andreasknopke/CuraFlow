import { expect, type Locator, type Page } from '@playwright/test';

import { expectNoDatabaseProblemToast } from '../support/uiAssertions';

export class DashboardPage {
  readonly page: Page;
  readonly root: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('mydashboard-page');
  }

  async goto() {
    await this.page.goto('/mydashboard');
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(this.root).toBeVisible();
    await expectNoDatabaseProblemToast(this.page);
  }

  groupCard(doctorId: string) {
    return this.page.getByTestId(`admin-task-group-${doctorId}`);
  }

  /** Colored sub-container for all wishes of one doctor on one date. */
  dateBox(date: string) {
    return this.page.getByTestId(`admin-task-datebox-${date}`);
  }

  groupApprove(doctorId: string) {
    return this.page.getByTestId(`admin-task-group-approve-${doctorId}`);
  }

  groupReject(doctorId: string) {
    return this.page.getByTestId(`admin-task-group-reject-${doctorId}`);
  }

  expandGroup(doctorId: string) {
    return this.page.getByTestId(`admin-task-group-toggle-${doctorId}`);
  }
}
