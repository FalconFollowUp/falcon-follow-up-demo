// What stays in the browser on a shared computer.
import { test, expect } from '@playwright/test';
import { signIn, openView, COACH } from './helpers.js';

const stored = (page) => page.evaluate(() => JSON.stringify({ ...localStorage }));
async function writeDraft(page, words) {
  await openView(page, 'desk');
  await page.fill('#ne-body', words);
  await expect.poll(() => stored(page), { timeout: 9000 }).toContain(words);   // the safety copy, every 5 seconds
}
const signOut = async (page) => { await page.click('#profile-button'); await page.click('[data-pp="signout"]'); };

test('signing out asks about an unsaved note, then leaves none of it in the browser', async ({ page }) => {
  await signIn(page, COACH);
  await writeDraft(page, 'Zqxdraft words nobody else should read');
  page.once('dialog', d => d.dismiss());
  await signOut(page);
  await expect(page.locator('#ne-body')).toHaveValue(/Zqxdraft/);   // "Cancel" keeps the note and stays signed in
  page.once('dialog', d => d.accept());
  await signOut(page);
  await page.waitForURL('**/login');
  expect(await stored(page)).not.toContain('Zqxdraft');
});

test('a draft comes back to the person who wrote it and to nobody else', async ({ page }) => {
  await signIn(page, COACH);
  await writeDraft(page, 'Zqxmine to finish later');
  await page.reload();
  await expect(page.locator('#ne-body')).toHaveValue(/Zqxmine/);
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('falcon.noteDraft.v1')); localStorage.setItem('falcon.noteDraft.v1', JSON.stringify({ ...d, user_id: 987654 })); });
  await page.reload();
  await expect(page.locator('#ne-body')).toHaveValue('');
});
