import { expect, type Locator, type Page } from '@playwright/test';

import { expectNoDatabaseProblemToast } from '../support/uiAssertions';

/** Month captions rendered by the `de` locale used by the transfer calendar. */
const GERMAN_MONTHS = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];

export class TrainingPage {
  readonly page: Page;
  readonly root: Locator;
  readonly yearCurrent: Locator;
  readonly yearNext: Locator;
  readonly yearPrev: Locator;
  readonly doctorSelectTrigger: Locator;
  readonly transferButton: Locator;
  readonly transferDialog: Locator;
  readonly transferDateTrigger: Locator;
  readonly transferPreviewButton: Locator;
  readonly transferConfirmButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('training-page');
    this.yearCurrent = page.getByTestId('training-year-current');
    this.yearNext = page.getByTestId('training-year-next');
    this.yearPrev = page.getByTestId('training-year-prev');
    this.doctorSelectTrigger = page.getByTestId('training-doctor-select-trigger');
    this.transferButton = page.getByTestId('training-transfer-button');
    this.transferDialog = page.getByTestId('training-transfer-dialog');
    this.transferDateTrigger = this.transferDialog.getByTestId('training-transfer-date-trigger');
    this.transferPreviewButton = page.getByTestId('training-transfer-preview');
    this.transferConfirmButton = page.getByTestId('training-transfer-confirm');
  }

  async goto() {
    await this.page.goto('/training');
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(this.page).toHaveURL(/\/training(?:\?|$)/);
    await expect(this.root).toBeVisible();
    await expectNoDatabaseProblemToast(this.page);
  }

  dayCell(date: string) {
    return this.page.getByTestId(`training-day-${date}`);
  }

  modalityButton(type: string) {
    return this.page.getByTestId(`training-modality-${type}`);
  }

  async setDisplayedYear(targetYear: number) {
    for (let guard = 0; guard < 6; guard += 1) {
      const currentYearText = (await this.yearCurrent.textContent())?.trim() ?? '';
      const currentYear = Number(currentYearText.slice(0, 4));
      if (currentYear === targetYear) {
        return;
      }

      if (currentYear < targetYear) {
        await this.yearNext.click();
      } else {
        await this.yearPrev.click();
      }
    }

    throw new Error(`Unable to navigate training page to year ${targetYear}`);
  }

  async selectDoctor(doctorId: string) {
    await this.doctorSelectTrigger.click();
    await this.page.getByTestId(`training-doctor-option-${doctorId}`).click();
  }

  async selectModality(modality: 'sono-rotation' | 'mrt-rotation' | 'delete') {
    await this.modalityButton(modality).click();
  }

  async createRotationRange(startDate: string, endDate: string) {
    await this.dayCell(startDate).click();
    await this.dayCell(endDate).click();
  }

  async openTransferDialog() {
    await this.transferButton.click();
    await expect(this.transferDialog).toBeVisible();
  }

  async chooseTransferMode(mode: 'day' | 'week' | 'from-date') {
    const testId = mode === 'from-date' ? 'training-transfer-mode-from-date' : `training-transfer-mode-${mode}`;
    await this.page.getByTestId(testId).click();
  }

  /**
   * Selects a concrete start date in the "Alles ab Datum" calendar.
   * The calendar is rendered in a popover that is portaled outside the dialog,
   * so it is addressed by role. Target dates are never in the past, therefore
   * paging only has to move forward.
   */
  async setTransferDate(date: string) {
    const [year, month, dayOfMonth] = date.split('-');
    const targetCaption = `${GERMAN_MONTHS[Number(month) - 1]} ${year}`;
    const grid = this.page.getByRole('grid');
    const nextMonth = this.page.getByRole('button', { name: /next month|nächster monat/i });
    // shadcn overrides the react-day-picker day classes, so outside days are
    // detected by their `day-outside` class instead of an `rdp-*` one.
    const dayButton = grid.locator(`button:not(.day-outside):not([disabled])`, {
      hasText: new RegExp(`^${Number(dayOfMonth)}$`),
    });

    await this.transferDateTrigger.click();
    await expect(nextMonth).toBeVisible();

    for (let guard = 0; guard < 24; guard += 1) {
      if ((await grid.ariaSnapshot()).includes(targetCaption)) break;
      await nextMonth.click();
    }

    await expect(grid).toHaveAccessibleName(targetCaption, { timeout: 2_000 });
    await dayButton.click();
    // Selecting a day closes the popover; if it stayed open nothing was picked.
    await expect(this.page.getByRole('grid')).toHaveCount(0);
  }

  async showTransferPreview() {
    await this.transferPreviewButton.click();
  }

  async confirmTransfer() {
    await this.transferConfirmButton.click();
    await expect(this.transferDialog).toHaveCount(0);
  }
}
