// Player portal: private notes, and what a player account can never open (checked in the page and on the server).
import { test, expect } from '@playwright/test';
import { signIn, api, COACH, PASSWORD, PLAYER } from './helpers.js';

test('player: writes a private note, sees it, and deletes it', async ({ page }) => {
  await signIn(page, PLAYER, 'player');
  await page.click('nav [data-page="notes"]');
  const text = `Ask coach about the trail technique ${Date.now()}`;
  await page.fill('#pa-note', text);
  await page.click('[data-note-form] button[type=submit]');
  await expect(page.locator('.pa-notes')).toContainText(text);
  page.once('dialog', d => d.accept());
  await page.locator('.pa-notes li', { hasText: text }).locator('[data-delete-note]').click();
  await expect(page.locator('.pa-notes')).not.toContainText(text);
});

test('player: every coach area is refused by the server, and only their own data comes back', async ({ page }) => {
  await signIn(page, PLAYER, 'player');
  for (const url of ['/api/players', '/api/meetings', '/api/notes', '/api/films', '/api/events', '/api/settings', '/api/team/accounts', '/api/strategy/boards']) {
    const r = await api(page, url, undefined, 'GET');
    expect([401, 403, 404], url).toContain(r.status);
  }
  // The admin site sends a player to its own sign-in page (players can never use it).
  expect(await page.evaluate(() => fetch('/admin/').then(r => new URL(r.url).pathname))).toBe('/admin/login/');
  expect((await api(page, '/api/extract', { title: 'x', date: '2026-12-01', meeting_type: 'individual', attendees: ['p02'], note: 'x', mode: 'demo' })).status).toBe(403);
  const me = await api(page, '/api/me', undefined, 'GET');
  expect(me.data.player.id).toBe('p02');
  const homework = (await api(page, '/api/me/homework', undefined, 'GET')).data;
  expect(homework.every(h => typeof h.text === 'string')).toBe(true);
  await expect(page.locator('nav [data-view="players"]')).toHaveCount(0);   // no coach navigation in the player portal
});

test('player: My homework shows every item, and quick page changes never mix pages', async ({ page }) => {
  const problems = []; page.on('pageerror', e => problems.push(String(e)));
  await signIn(page, PLAYER, 'player');
  const homework = (await api(page, '/api/me/homework', undefined, 'GET')).data;
  expect(homework.length).toBeGreaterThan(0);
  await page.click('nav [data-page="homework"]');
  await expect(page.locator('.pa-list .hw')).toHaveCount(homework.length);
  await expect(page.locator('.pa-list')).toContainText(homework[0].text);
  await page.evaluate(() => ['calendar', 'homework', 'settings', 'homework', 'notes'].forEach(id => document.querySelector(`nav [data-page="${id}"]`).click()));
  await expect(page.locator('#pa-note')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-content] .hw')).toHaveCount(0);
  await page.click('nav [data-page="homework"]');
  await expect(page.locator('.pa-list .hw')).toHaveCount(homework.length);
  expect(problems).toEqual([]);
});

test('player: Home greets the player, links to homework and calendar, and starts at the top of the screen', async ({ page }) => {
  await signIn(page, PLAYER, 'player');
  await expect(page.locator('.pa-hello h2')).toContainText('Hi Jordan');
  await page.click('.pa-card [data-page="homework"]');
  await expect(page.locator('[data-title]')).toHaveText('My homework');
  expect((await page.locator('[data-title]').boundingBox()).y).toBeLessThan(80);
  await page.click('nav [data-page="home"]');
  await page.click('.pa-card [data-page="calendar"]');
  await expect(page.locator('[data-title]')).toHaveText('Calendar');
  await expect(page.locator('[data-content] .pa-help')).toContainText('next 6 weeks');
});

test('player: every page has its own address, with Back, Forward, reload and a link that survives signing in', async ({ page }) => {
  const title = page.locator('[data-title]');
  await signIn(page, PLAYER, 'player');
  await expect(page).toHaveURL(/\/player\/home$/);
  for (const [id, label] of [['homework', 'My homework'], ['calendar', 'Calendar'], ['chat', 'Chat']]) {
    await page.click(`nav [data-page="${id}"]`);
    await expect(page).toHaveURL(new RegExp(`/player/${id}$`)); await expect(title).toHaveText(label);
  }
  await page.goBack(); await expect(title).toHaveText('Calendar'); await expect(page.locator('[data-content]')).toBeVisible();
  await page.goBack(); await expect(title).toHaveText('My homework'); await expect(page.locator('.pa-list .hw').first()).toBeVisible();
  await page.goForward(); await expect(title).toHaveText('Calendar');
  await page.reload(); await expect(title).toHaveText('Calendar'); await expect(page).toHaveURL(/\/player\/calendar$/);
  await page.goto('/player/nothing'); await expect(page).toHaveURL(/\/player\/home$/);
  await page.click('[data-signout]'); await page.waitForURL(/\/login$/);
  await page.goto('/player/film'); await page.waitForURL(/\/login\?next=/);
  await page.fill('#login-email', PLAYER); await page.fill('#login-password', PASSWORD); await page.click('button:has-text("Sign in")');
  await expect(title).toHaveText('Film'); await expect(page).toHaveURL(/\/player\/film$/);
});

test('a coach who opens a player address gets the coach workspace', async ({ page }) => {
  await signIn(page, COACH);
  await page.goto('/player/homework');
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.locator('nav [data-view]').first()).toBeAttached();
});

test('player: voice typing in My notes adds the words to the box, keeps typed edits, and stops with the page', async ({ page }) => {
  // A stand-in for the browser's speech recognition: the test says what was "heard".
  await page.addInitScript(() => {
    window.heard = { active: 0 };
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { window.heard.active++; window.heard.now = this; }
      stop() { window.heard.active--; setTimeout(() => this.onend?.(), 0); }
    };
    window.say = (text, isFinal) => window.heard.now.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] });
    window.micError = (error) => window.heard.now.onerror({ error });
  });
  await signIn(page, PLAYER, 'player');
  await page.click('nav [data-page="notes"]');
  const box = page.locator('#pa-note'), voice = page.locator('[data-input="voice"]'), live = page.locator('[data-pa-voice-live]');
  const active = () => page.evaluate(() => window.heard.active);
  const stamp = `Typed first ${Date.now()}`;
  await box.fill(stamp);
  await voice.click();
  await expect(voice).toHaveAttribute('aria-pressed', 'true'); await expect(live).toContainText('Listening'); expect(await active()).toBe(1);
  await page.evaluate(() => window.say('ask about', false)); await expect(live).toHaveText('Hearing: ask about');
  await page.evaluate(() => window.say('ask about the slant', true)); await expect(box).toHaveValue(`${stamp}\nask about the slant`);
  await box.press('End'); await box.pressSequentially(' route');
  await page.evaluate(() => window.say('on Friday', true)); await expect(box).toHaveValue(`${stamp}\nask about the slant route on Friday`);
  await page.keyboard.press('Alt+2');
  await expect(voice).not.toHaveAttribute('aria-pressed', 'true'); await expect(live).toContainText('Read it over'); expect(await active()).toBe(0);
  await page.click('[data-note-form] button[type=submit]');
  await expect(box).toHaveValue(''); await expect(page.locator('.pa-notes')).toContainText('ask about the slant route on Friday');
  await expect(page.locator('.pa-input-switch .im-label')).toHaveText(['Type', 'Voice']);   // only what works for players
  await voice.click(); await page.evaluate(() => window.micError('not-allowed'));
  await expect(page.locator('.pa-toast')).toContainText('The microphone is blocked'); expect(await active()).toBe(0);
  await voice.click(); expect(await active()).toBe(1);
  await page.click('nav [data-page="home"]'); await expect(page.locator('.pa-hello')).toBeVisible(); expect(await active()).toBe(0);   // leaving turns the microphone off
  await page.click('nav [data-page="notes"]');
  page.once('dialog', d => d.accept());
  await page.locator('.pa-notes li', { hasText: stamp }).locator('[data-delete-note]').click();
  await expect(page.locator('.pa-notes')).not.toContainText(stamp);
});

test('player: signing out goes to the plain sign-in page, even when another request is refused meanwhile', async ({ page }) => {
  await signIn(page, PLAYER, 'player');
  await page.route('**/api/auth/logout', async route => {
    const done = await route.fetch();   // signed out on the server, but the page doesn't know yet
    const refused = page.waitForResponse(r => r.status() === 401);
    await page.evaluate(() => document.querySelector('nav [data-page="calendar"]').click());
    await refused; await page.waitForTimeout(300);
    await route.fulfill({ response: done }).catch(() => {});
  });
  await page.click('[data-signout]');
  await page.waitForURL(/\/login/); await page.waitForTimeout(500);
  expect(new URL(page.url()).search).toBe('');
});
