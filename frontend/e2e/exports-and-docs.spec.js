// The schedule downloads as an .ics file that Google, Apple and Outlook calendars can import.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { signIn, openView, api, COACH } from './helpers.js';

test('Export / Print downloads the schedule as a calendar file, without private to-dos', async ({ page }) => {
  await signIn(page, COACH);
  // Wednesday of the browser's current week, so the event is always inside the default "This week" export,
  // whatever day and time zone the test runs in (two days ahead fell into next week from Saturday on).
  const day = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await api(page, '/api/events', { type: 'practice', title: 'Zqx walkthrough, red zone', start_at: `${day}T15:30`, duration_min: 90, location: 'Field 2' });
  await api(page, '/api/events', { type: 'other', title: 'Zqx private to-do', start_at: `${day}T07:00`, todo: true });
  await openView(page, 'schedule');
  await page.click('[data-export-menu]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-export-form] button[type="submit"]')]);
  expect(download.suggestedFilename()).toMatch(/^falcon-schedule-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.ics$/);
  const ics = (await readFile(await download.path(), 'utf8')).replace(/\r\n /g, '');
  expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  expect(ics).toContain('SUMMARY:Zqx walkthrough\\, red zone');
  expect(ics).toContain('LOCATION:Field 2');
  expect(ics).not.toContain('Zqx private to-do');
});

test('Settings links to the API documentation, made from the code', async ({ page }) => {
  await signIn(page, COACH);
  await page.click('#profile-button'); await page.click('[data-pp="settings"]');
  const link = page.locator('a[href="/api/docs"]');
  await expect(link).toBeVisible();
  const [docs] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(docs.locator('h1')).toHaveText('Falcon Follow-up API');
  await expect(docs.locator('code', { hasText: '/api/events/export.ics' })).toBeVisible();
});

test('Settings downloads all team data as one ZIP', async ({ page }) => {
  await signIn(page, COACH);
  await page.click('#profile-button'); await page.click('[data-pp="settings"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-team-export] button[type="submit"]')]);
  expect(download.suggestedFilename()).toMatch(/^falcon-team-data-\d{4}-\d{2}-\d{2}\.zip$/);
  const zip = await readFile(await download.path());
  expect(zip.subarray(0, 2).toString()).toBe('PK');               // a ZIP file
  expect(zip.includes('README.txt')).toBe(true);
  expect(zip.includes('data/notes.json')).toBe(true);
});
