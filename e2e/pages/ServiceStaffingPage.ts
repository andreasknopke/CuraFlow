import { expect, type Locator, type Page } from '@playwright/test';

import { expectNoDatabaseProblemToast } from '../support/uiAssertions';

/**
 * Page object for the service staffing module ("Dienstbesetzung").
 *
 * The page is a month grid: one row per day, one column per service/workplace.
 * Each cell is either a single-assignment select (default) or, when the
 * workplace allows Mehrfachbesetzung, a set of removable chips plus an empty
 * select used to add more people.
 */
export class ServiceStaffingPage {
  readonly page: Page;
  readonly root: Locator;
  readonly periodLabel: Locator;
  readonly previousPeriodButton: Locator;
  readonly nextPeriodButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('servicestaffing-page');
    this.periodLabel = page.getByTestId('service-staffing-period');
    this.previousPeriodButton = page.getByTestId('service-staffing-nav-prev');
    this.nextPeriodButton = page.getByTestId('service-staffing-nav-next');
  }

  async goto() {
    await this.page.goto('/servicestaffing');
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(this.root).toBeVisible();
    await expect(this.periodLabel).toBeVisible();
    await expectNoDatabaseProblemToast(this.page);
  }

  /** Navigate to the given target month (e.g. "Mai 2026") by stepping the pager. */
  async goToMonth(targetLabel: string) {
    await this.expectLoaded();
    const current = (await this.periodLabel.textContent())?.trim() ?? '';
    if (current === targetLabel) return;

    // Determine direction from the first step, then keep clicking until reached.
    const step = async (forward: boolean) =>
      (forward ? this.nextPeriodButton : this.previousPeriodButton).click();

    const forward = await this.isLaterThan(targetLabel);
    for (let i = 0; i < 36; i += 1) {
      await step(forward);
      const label = (await this.periodLabel.textContent())?.trim() ?? '';
      if (label === targetLabel) return;
    }
    throw new Error(`Could not navigate to month "${targetLabel}" (stuck at "${current}")`);
  }

  /** Heuristic: is the currently shown month after the target month? */
  private async isLaterThan(targetLabel: string): Promise<boolean> {
    const current = (await this.periodLabel.textContent())?.trim() ?? '';
    // German month names, ordered.
    const months = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    const parse = (label: string) => {
      const match = label.match(/([AÄaä][a-zä]+)\s+(\d{4})/);
      if (!match) return null;
      const monthIndex = months.findIndex((m) => m.toLowerCase() === match[1].toLowerCase());
      return monthIndex < 0 ? null : Number(match[2]) * 12 + monthIndex;
    };
    const cur = parse(current);
    const target = parse(targetLabel);
    if (cur === null || target === null) return true;
    return cur > target;
  }

  cell(date: string, serviceName: string): Locator {
    return this.page.getByTestId(`service-staffing-cell-${date}-${serviceName.replace(/\s+/g, '_')}`);
  }

  select(date: string, serviceName: string): Locator {
    return this.page.getByTestId(`service-staffing-select-${date}-${serviceName.replace(/\s+/g, '_')}`);
  }

  option(doctorId: string): Locator {
    return this.page.getByTestId(`service-staffing-option-${doctorId}`);
  }

  removeChip(shiftId: string): Locator {
    return this.page.getByTestId(`service-staffing-remove-${shiftId}`);
  }

  /**
   * Open the cell's select (if not already open) and toggle a doctor by id.
   * In multi-occupancy cells the popover stays open after a toggle, so several
   * people can be picked without reopening it.
   */
  async toggle(date: string, serviceName: string, doctorId: string) {
    const option = this.option(doctorId);
    if (!(await option.isVisible().catch(() => false))) {
      await this.select(date, serviceName).click();
    }
    await expect(option).toBeVisible();
    await option.click();
    await this.page.waitForTimeout(300);
  }

  /** Open the cell's select and pick a doctor by id (single-assignment cells). */
  async assign(date: string, serviceName: string, doctorId: string) {
    await this.select(date, serviceName).click();
    await expect(this.option(doctorId)).toBeVisible();
    await this.option(doctorId).click();
    await this.page.waitForTimeout(300);
  }

  /** Number of removable chips currently rendered in a cell. */
  async chipCount(date: string, serviceName: string): Promise<number> {
    return this.cell(date, serviceName).locator('button[title="Entfernen"]').count();
  }
}
