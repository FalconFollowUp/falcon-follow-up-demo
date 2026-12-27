// Schedule page: the compact month and year dropdowns in the header move the calendar straight away
// (no day to pick), close after each choice, and every view (Day, Week, Month, Year) stays on the picked date.
import { test, expect } from '@playwright/test';
import { signIn, openView, api } from './helpers.js';

test('Schedule: month and year dropdowns move the calendar at once and keep every view in step', async ({ page }) => {
  await signIn(page, 'coach.demo@example.edu');
  // Picking a month keeps the day of the month, so the event goes on today's day number in March 2027
  // (March has 31 days, so that day always exists).
  const name = `Zqm March walkthrough ${Date.now()}`;
  const dd = await page.evaluate(() => String(new Date().getDate()).padStart(2, '0'));
  await api(page, '/api/events', { type: 'practice', title: name, start_at: `2027-03-${dd}T15:30`, duration_min: 60 });
  await openView(page, 'schedule');
  const head = page.locator('.schedule-title'), drop = head.locator('[data-dd]');
  const monthBtn = head.locator('[data-dd-open="month"]'), yearBtn = head.locator('[data-dd-open="year"]');
  await page.click('[data-view-mode="month"]');
  await expect(page.locator('.date-picker')).toHaveCount(0);

  // Month dropdown: 4 × 3, no mini calendar inside, the calendar changes on the click itself.
  await monthBtn.click();
  await expect(drop.locator('[data-dd-month]')).toHaveCount(12);
  expect(await drop.locator('[data-dd-month]').evaluateAll(bs => new Set(bs.map(b => Math.round(b.getBoundingClientRect().top))).size)).toBe(3);
  await expect(drop.locator('[data-d], .picker-days, [data-mini-day]')).toHaveCount(0);
  await drop.locator('[data-dd-month="3"]').click();
  await expect(drop).toBeHidden();
  await expect(monthBtn).toHaveText('March ▾');

  // Year dropdown: a scrolling list; picking a year moves the calendar and closes.
  await yearBtn.click();
  expect(await drop.evaluate(d => d.scrollHeight > d.clientHeight && getComputedStyle(d).overflowY === 'auto')).toBe(true);
  const year = Number(await drop.locator('.chosen').textContent());
  await drop.locator('[data-dd-year="2027"]').click();
  await expect(drop).toBeHidden();
  await expect(yearBtn).toHaveText('2027 ▾');
  await expect(monthBtn).toHaveText('March ▾');
  await expect(page.locator(`.mg-cell[data-cell="2027-03-${dd}"]`)).toBeVisible();   // Month view shows March 2027
  await expect(page.locator('.mg-cell:not(.out)').first()).toHaveAttribute('data-cell', '2027-03-01');

  // Every view stays on the picked date.
  await page.click('[data-view-mode="week"]');
  await expect(monthBtn).toHaveText('March ▾'); await expect(yearBtn).toHaveText('2027 ▾');
  await expect(page.locator('.time-grid')).toContainText(name);
  await page.click('[data-view-mode="day"]');
  await expect(monthBtn).toHaveText('March ▾'); await expect(yearBtn).toHaveText('2027 ▾');
  await expect(page.locator('.time-grid')).toContainText(name);
  await page.click('[data-view-mode="year"]');
  await expect(yearBtn).toHaveText('2027 ▾');
  await expect(page.locator('[data-title]')).toHaveText('season');

  // In Year view, picking a month opens that month.
  await monthBtn.click(); await drop.locator('[data-dd-month="5"]').click();
  await expect(drop).toBeHidden();
  await expect(page.locator('[data-view-mode="month"]')).toHaveAttribute('aria-selected', 'true');
  await expect(monthBtn).toHaveText('May ▾'); await expect(yearBtn).toHaveText('2027 ▾');

  // Arrows and Today still work and keep the dropdowns in step.
  await head.locator('[data-step="1"]').click();
  await expect(monthBtn).toHaveText('June ▾');
  await page.click('[data-jump="today"]');
  await expect(yearBtn).toHaveText(`${year} ▾`);

  // Escape and a click elsewhere close without changing anything.
  await monthBtn.click(); await page.keyboard.press('Escape');
  await expect(drop).toBeHidden(); await expect(monthBtn).toBeFocused();
  await yearBtn.click(); await page.mouse.click(5, 5);
  await expect(drop).toBeHidden();
  await expect(yearBtn).toHaveText(`${year} ▾`);
});
