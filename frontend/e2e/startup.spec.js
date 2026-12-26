// Opening the coach page: each piece of data is asked for once, and the bell still shows its count.
import { test, expect } from '@playwright/test';
import { signIn, openView, COACH } from './helpers.js';

test('coach: the first page loads nothing twice, and Chat loads its people list when opened', async ({ page }) => {
  await signIn(page, COACH);
  await page.waitForLoadState('networkidle');   // the page before the reload has finished, so none of its requests are counted
  const asked = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.method() === 'GET') asked.push(u.pathname + u.search); });
  await page.reload();
  await expect(page.locator('#status-toast-text')).toContainText('Notebook ready');
  await page.waitForLoadState('networkidle');
  const data = asked.filter(u => !u.startsWith('/api/chat/ws'));
  expect(data.filter((u, i) => data.indexOf(u) !== i)).toEqual([]);
  expect(data).not.toContain('/api/chat/people');
  await expect(page.locator('.bell-count')).toBeVisible();
  await openView(page, 'chat');
  await expect.poll(() => asked.includes('/api/chat/people')).toBe(true);
});

test('a page file that will not load (the site was updated) reloads the page once, never in a loop', async ({ page }) => {
  await signIn(page, COACH);
  const fail = () => page.evaluate(() => { const e = new Event('vite:preloadError', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
  await page.evaluate(() => { window.stillHere = true; });
  await Promise.all([page.waitForEvent('load'), fail()]);              // first failure: the page reloads to get the new files
  expect(await page.evaluate(() => window.stillHere)).toBeUndefined();
  await page.locator('nav [data-view]').first().waitFor({ state: 'attached' });
  await page.evaluate(() => { window.stillHere = true; });
  expect(await fail()).toBe(false);                                     // a second failure soon after: no second reload
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.stillHere)).toBe(true);
});
