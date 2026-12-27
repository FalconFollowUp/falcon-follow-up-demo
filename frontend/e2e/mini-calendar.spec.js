// Home's small calendar: two compact dropdowns in the header (month, year). They float over the calendar
// without growing the card, the year list scrolls, and each closes as soon as something is picked.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers.js';

test('Home calendar: compact month and year dropdowns in the header', async ({ page }) => {
  await signIn(page, 'coach.demo@example.edu');
  const card = page.locator('.mini-cal-card');
  await expect(card.locator('[data-mini-day]').first()).toBeVisible();
  const monthBtn = card.locator('[data-dd-open="month"]'), yearBtn = card.locator('[data-dd-open="year"]'), drop = card.locator('[data-dd]');
  const height = (await card.boundingBox()).height;
  const year = Number((await yearBtn.textContent()).slice(0, 4));

  await monthBtn.click();
  await expect(monthBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(drop.locator('[data-dd-month]')).toHaveCount(12);
  const tops = await drop.locator('[data-dd-month]').evaluateAll(bs => [...new Set(bs.map(b => Math.round(b.getBoundingClientRect().top)))]);
  expect(tops.length).toBe(3);                                            // 4 columns × 3 rows
  expect(Math.abs((await card.boundingBox()).height - height)).toBeLessThan(2);   // the card does not grow
  await expect(card.locator('[data-mini-grid]')).toBeVisible();
  await drop.locator('[data-dd-month="3"]').click();
  await expect(drop).toBeHidden();                                        // closes after picking
  await expect(monthBtn).toHaveText('March ▾');
  await expect(card.locator(`[data-mini-day="${year}-03-10"]`)).toBeVisible();

  await yearBtn.click();
  await expect(yearBtn).toHaveAttribute('aria-expanded', 'true');
  const scroll = await drop.evaluate(d => ({ sh: d.scrollHeight, ch: d.clientHeight, oy: getComputedStyle(d).overflowY }));
  expect(scroll.oy).toBe('auto'); expect(scroll.sh).toBeGreaterThan(scroll.ch);   // the year list scrolls
  await expect(drop.locator('.chosen')).toHaveText(String(year));
  await drop.locator(`[data-dd-year="${year + 1}"]`).click();
  await expect(drop).toBeHidden();
  await expect(yearBtn).toHaveText(`${year + 1} ▾`);
  await expect(monthBtn).toHaveText('March ▾');
  await expect(card.locator(`[data-mini-day="${year + 1}-03-10"]`)).toBeVisible();

  await monthBtn.click(); await page.keyboard.press('Escape');            // Escape closes without changing anything
  await expect(drop).toBeHidden(); await expect(monthBtn).toBeFocused();
  await yearBtn.click(); await page.mouse.click(5, 5);                    // so does a click elsewhere
  await expect(drop).toBeHidden();
  await expect(yearBtn).toHaveText(`${year + 1} ▾`);
});
